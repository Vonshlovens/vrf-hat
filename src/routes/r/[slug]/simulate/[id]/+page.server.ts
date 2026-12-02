import { error, fail, redirect } from "@sveltejs/kit";
import { PUBLIC_CHAIN_ID } from "$app/env/public";
import { explorerLink } from "#lib/chain/chains.ts";
import { chainErrorText } from "#lib/server/chain.ts";
import { formatWhen } from "#lib/draw/schedule.ts";
import { simTicketsLeft } from "#lib/draw/simulate.ts";
import { visibleRaffle } from "#lib/server/orgs.ts";
import { RaffleError } from "#lib/server/raffles.ts";
import {
  deleteSimulation,
  drawSimulationRound,
  getSimulation,
  simState,
  syncSimulation,
} from "#lib/server/simulations.ts";
import type { Actions, PageServerLoad } from "./$types";

const pad = (n: number) => String(n).padStart(4, "0");

/** Simulations belong to the host; anyone else gets the same 404 as a missing one. */
async function hostSimulation(slug: string, id: string, userId: string | undefined) {
  const raffle = await visibleRaffle(slug, userId, { next: `/r/${slug}` });
  if (!userId || raffle.hostId !== userId) error(404, "Not found");
  const sim = await getSimulation(raffle.id, id);
  if (!sim) error(404, "This simulation was deleted.");
  return { raffle, sim };
}

export const load: PageServerLoad = async ({ params, locals }) => {
  const found = await hostSimulation(params.slug, params.id, locals.user?.id);
  const { raffle } = found;
  const sim = await syncSimulation(found.sim).catch((err) => {
    console.error("syncSimulation failed", err);
    return found.sim;
  });
  const { entries, rounds, taken, hat, nextPicks } = await simState(sim);
  const tz = raffle.timezone ?? "UTC";
  const byPosition = new Map(entries.map((e) => [e.position, e]));
  return {
    raffle: {
      slug: raffle.slug,
      title: raffle.title,
      mode: raffle.mode,
      recurring: raffle.recurring,
    },
    sim: {
      status: sim.status,
      when: formatWhen(sim.createdAt, tz),
      roundsBefore: sim.roundsBefore,
      keepCount: sim.rules.keepCount,
    },
    hat,
    nextPicks,
    entries: entries.map((e) => {
      const here = taken.get(e.position) ?? 0;
      return {
        position: e.position,
        label: e.label,
        count: e.count,
        left: simTicketsLeft(sim.rules, e, here),
        pickedHere: here,
      };
    }),
    rounds: rounds.map((r) => ({
      round: r.round,
      realRound: sim.roundsBefore + r.round,
      done: Boolean(r.pulled),
      when: r.drawnAt ? formatWhen(r.drawnAt, tz) : null,
      tickets: r.slots.length,
      tx: r.requestTx ? (explorerLink(PUBLIC_CHAIN_ID, "tx", r.requestTx) ?? null) : null,
      requestTx: r.requestTx,
      pulled: (r.pulled ?? []).map((slot) => ({
        label: byPosition.get(r.slots[slot])!.label,
        number: pad(slot + 1),
      })),
    })),
  };
};

export const actions: Actions = {
  draw: async ({ params, locals }) => {
    const { sim } = await hostSimulation(params.slug, params.id, locals.user?.id);
    try {
      await drawSimulationRound(sim);
    } catch (err) {
      if (err instanceof RaffleError) return fail(400, { error: err.message });
      const reason = chainErrorText(err);
      console.error(`drawSimulationRound failed: ${reason}`, err);
      return fail(502, {
        error: `The simulated round didn't reach the blockchain (${reason}). Nothing was recorded; try again.`,
      });
    }
  },

  delete: async ({ params, locals }) => {
    const { sim } = await hostSimulation(params.slug, params.id, locals.user?.id);
    await deleteSimulation(sim);
    redirect(303, `/r/${params.slug}`);
  },
};
