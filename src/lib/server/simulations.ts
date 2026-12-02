// Simulations: a host's throwaway branch off a raffle as it stands right now.
//
// A simulation copies the hat and the round rules into its own tables, then
// runs rounds the same way startDraw/syncDraw do: seal the list, commit its
// Merkle root on-chain in the same transaction that asks Chainlink VRF for a
// word, and pick with the same pickWinners. What keeps it from touching the
// real raffle:
//   - It only reads `raffle`, `entry` and `draw`, once, when it starts. Every
//     write goes to `simulation*` rows.
//   - Its requests go to a separate RaffleDraw deployment (SIM_RAFFLE_CONTRACT)
//     signed by a separate drawer key, paid by a separate VRF subscription
//     (checked before each request), so it can't share a nonce, a balance or
//     a contract slot with a real draw.
//   - Its keys start "vrf-hat:sim:", so they can't collide with a real key.
//   - The cron, result emails and the raffle's status never look at it.
import { and, asc, count, desc, eq, isNotNull, isNull } from "drizzle-orm";
import type { Hex } from "viem";
import { commitmentRoot, simulationKey, type CommittedEntrant } from "#lib/draw/commitment.ts";
import { isFinished, picksFor, type PlanContext, type RoundRules } from "#lib/draw/rounds.ts";
import { pulledByEntry, sealSlots, simHat, type SimEntry } from "#lib/draw/simulate.ts";
import { pickWinners } from "#lib/draw/winners.ts";
import { chainInfo } from "#lib/chain/chains.ts";
import { PUBLIC_CHAIN_ID } from "$app/env/public";
import { db } from "./db/index.ts";
import {
  draw,
  simulation,
  simulationEntry,
  simulationRound,
  type Raffle,
  type Simulation,
  type SimulationRound,
} from "./db/schema.ts";
import {
  fulfillWithMock,
  readDraw,
  sendDrawRequest,
  simIsolationProblem,
  simTarget,
} from "./chain.ts";
import {
  ABANDONED_AFTER_MS,
  CannotDraw,
  MAX_TICKETS,
  RaffleError,
  cantDrawReason,
  listEntries,
  planContext,
} from "./raffles.ts";

/** Simulations a raffle can hold at once; each round costs the simulation subscription. */
export const MAX_SIMULATIONS = 5;

export function simulationsEnabled() {
  return simTarget() !== null;
}

function rulesOf(r: Raffle): RoundRules {
  return {
    mode: r.mode,
    winnerCount: r.winnerCount,
    recurring: r.recurring,
    keepCount: r.keepCount,
    returnPicked: r.returnPicked,
    maxDraws: r.maxDraws,
    pickPlan: r.pickPlan,
    pickTotal: r.pickTotal,
  };
}

/** Branches off the raffle as it is now. Only reads the real raffle. */
export async function startSimulation(r: Raffle, userId: string): Promise<Simulation> {
  if (!simulationsEnabled()) throw new RaffleError("Simulations aren't configured on this server.");
  const [[{ n }], entries, draws, ctx] = await Promise.all([
    db.select({ n: count() }).from(simulation).where(eq(simulation.raffleId, r.id)),
    listEntries(r.id),
    db
      .select({ n: count() })
      .from(draw)
      .where(and(eq(draw.raffleId, r.id), isNotNull(draw.randomWord))),
    planContext(r),
  ]);
  if (n >= MAX_SIMULATIONS) {
    throw new RaffleError(`Delete a simulation first; a raffle keeps at most ${MAX_SIMULATIONS}.`);
  }
  const [sim] = await db
    .insert(simulation)
    .values({
      raffleId: r.id,
      createdBy: userId,
      rules: rulesOf(r),
      roundsBefore: draws[0].n,
      pulledBefore: ctx.pulled,
      plannedDraws: ctx.draws,
    })
    .returning();
  for (let i = 0; i < entries.length; i += 1000) {
    await db.insert(simulationEntry).values(
      entries.slice(i, i + 1000).map((e, j) => ({
        simulationId: sim.id,
        position: i + j,
        label: e.label,
        ticket: e.ticket,
        count: e.count,
        pickedBefore: e.picked,
      })),
    );
  }
  return sim;
}

export async function listSimulations(raffleId: string) {
  return db
    .select()
    .from(simulation)
    .where(eq(simulation.raffleId, raffleId))
    .orderBy(desc(simulation.createdAt));
}

export async function getSimulation(raffleId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db
    .select()
    .from(simulation)
    .where(and(eq(simulation.id, id), eq(simulation.raffleId, raffleId)));
  return row ?? null;
}

export async function simEntries(simulationId: string): Promise<SimEntry[]> {
  return db
    .select({
      position: simulationEntry.position,
      label: simulationEntry.label,
      ticket: simulationEntry.ticket,
      count: simulationEntry.count,
      pickedBefore: simulationEntry.pickedBefore,
    })
    .from(simulationEntry)
    .where(eq(simulationEntry.simulationId, simulationId))
    .orderBy(asc(simulationEntry.position));
}

export async function simRounds(simulationId: string) {
  return db
    .select()
    .from(simulationRound)
    .where(eq(simulationRound.simulationId, simulationId))
    .orderBy(asc(simulationRound.round));
}

/**
 * Where the branch stands against the calendar it copied. Each simulated
 * round stands in for the next planned date, as a scheduled draw would.
 */
export function simContext(sim: Simulation, rounds: readonly SimulationRound[]): PlanContext {
  const done = rounds.filter((r) => r.pulled);
  return {
    draws: sim.plannedDraws === null ? null : Math.max(0, sim.plannedDraws - done.length),
    pulled: sim.pulledBefore + done.reduce((s, r) => s + r.pulled!.length, 0),
    byHand: true,
  };
}

/** What the branch's hat holds and what its next round would pull. */
export async function simState(sim: Simulation) {
  const [entries, rounds] = await Promise.all([simEntries(sim.id), simRounds(sim.id)]);
  const taken = pulledByEntry(rounds);
  const hat = simHat(sim.rules, entries, taken);
  const ctx = simContext(sim, rounds);
  return { entries, rounds, taken, hat, ctx, nextPicks: picksFor(sim.rules, hat, ctx) };
}

/** Seals the branch's hat and requests a word on the simulation contract. */
export async function drawSimulationRound(sim: Simulation): Promise<Simulation> {
  const target = simTarget();
  if (!target) throw new RaffleError("Simulations aren't configured on this server.");
  if (sim.status === "drawn") throw new RaffleError("This simulation has finished.");
  const problem = await simIsolationProblem(target);
  if (problem) throw new RaffleError(`Simulations are switched off: ${problem}`);

  const { entries, rounds, taken, hat, ctx, nextPicks } = await simState(sim);
  if (nextPicks === 0) throw new CannotDraw(cantDrawReason(sim.rules, hat, ctx));
  if (hat.tickets > MAX_TICKETS) {
    throw new CannotDraw(`A draw can hold at most ${MAX_TICKETS.toLocaleString("en")} tickets.`);
  }

  const [locked] = await db
    .update(simulation)
    .set({ status: "requested" })
    .where(and(eq(simulation.id, sim.id), eq(simulation.status, "open")))
    .returning();
  if (!locked) throw new RaffleError("A simulated round is already under way.");

  let roundId: string | undefined;
  try {
    const round = rounds.length + 1;
    const key = simulationKey(sim.id, round, sim.rules.mode);
    const slots = sealSlots(sim.rules, entries, taken);
    const byPosition = new Map(entries.map((e) => [e.position, e]));
    const committed: CommittedEntrant[] = slots.map((p, index) => ({
      index,
      ticket: byPosition.get(p)!.ticket as Hex,
      label: byPosition.get(p)!.label,
    }));
    const root = commitmentRoot(committed);
    const [row] = await db
      .insert(simulationRound)
      .values({ simulationId: sim.id, round, raffleKey: key, pickCount: nextPicks, slots })
      .returning();
    roundId = row.id;

    const { txHash, requestId } = await sendDrawRequest(
      { raffleKey: key, root, entrantCount: slots.length, winnerCount: nextPicks },
      async (hash) => {
        await db
          .update(simulationRound)
          .set({ requestTx: hash, entrantsRoot: root, requestedAt: new Date() })
          .where(eq(simulationRound.id, row.id));
      },
      target,
    );
    await db
      .update(simulationRound)
      .set({ requestTx: txHash, requestId: requestId.toString() })
      .where(eq(simulationRound.id, row.id));
  } catch (err) {
    const [current] = roundId
      ? await db.select().from(simulationRound).where(eq(simulationRound.id, roundId))
      : [];
    if (!current?.requestTx) await abandonSimRound(sim.id, roundId);
    throw err;
  }
  return syncSimulation(locked);
}

async function abandonSimRound(simulationId: string, roundId: string | undefined) {
  if (roundId) await db.delete(simulationRound).where(eq(simulationRound.id, roundId));
  await db
    .update(simulation)
    .set({ status: "open" })
    .where(and(eq(simulation.id, simulationId), eq(simulation.status, "requested")));
}

/** Collects a pending simulated round's word. Safe to call repeatedly. */
export async function syncSimulation(sim: Simulation): Promise<Simulation> {
  if (sim.status !== "requested") return sim;
  const target = simTarget();
  if (!target) return sim;
  const [round] = await db
    .select()
    .from(simulationRound)
    .where(eq(simulationRound.simulationId, sim.id))
    .orderBy(desc(simulationRound.round))
    .limit(1);
  if (!round || round.pulled) return sim;

  const key = round.raffleKey as Hex;
  let onChain = await readDraw(key, target);
  if (onChain.requestId === 0n) {
    if (!round.requestTx && Date.now() - round.createdAt.getTime() > ABANDONED_AFTER_MS) {
      await abandonSimRound(sim.id, round.id);
      return (await getSimulation(sim.raffleId, sim.id))!;
    }
    return sim;
  }
  if (onChain.fulfilledBlock === 0n && chainInfo(PUBLIC_CHAIN_ID).mockCoordinator) {
    await fulfillWithMock(onChain.requestId, target);
    onChain = await readDraw(key, target);
  }
  if (onChain.fulfilledBlock === 0n) {
    if (round.requestId !== onChain.requestId.toString()) {
      await db
        .update(simulationRound)
        .set({ requestId: onChain.requestId.toString() })
        .where(eq(simulationRound.id, round.id));
    }
    return sim;
  }

  const pulled = pickWinners(onChain.randomWord, onChain.entrantCount, onChain.winnerCount);
  await db
    .update(simulationRound)
    .set({
      requestId: onChain.requestId.toString(),
      randomWord: onChain.randomWord.toString(),
      pulled,
      drawnAt: new Date(),
    })
    .where(and(eq(simulationRound.id, round.id), isNull(simulationRound.pulled)));

  const { rounds, hat, ctx } = await simState(sim);
  const done = rounds.filter((r) => r.pulled).length;
  const finished = isFinished(sim.rules, hat, sim.roundsBefore + done, ctx);
  const [updated] = await db
    .update(simulation)
    .set({ status: finished ? "drawn" : "open" })
    .where(and(eq(simulation.id, sim.id), eq(simulation.status, "requested")))
    .returning();
  return updated ?? (await getSimulation(sim.raffleId, sim.id))!;
}

/**
 * Deletes the branch's rows. A request still waiting on VRF is answered on
 * the simulation contract and ignored.
 */
export async function deleteSimulation(sim: Simulation) {
  await db.delete(simulation).where(eq(simulation.id, sim.id));
}
