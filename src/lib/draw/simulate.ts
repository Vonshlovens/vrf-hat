// What's in a simulation's hat. A simulation is a copy of a raffle's hat at
// one moment; its own rounds pull from that copy only. Pure, so the server
// and the tests agree.
import { removesPicked, type Hat, type RoundRules } from "./rounds.ts";

export type SimEntry = {
  /** Arrival order in the raffle when the simulation started. */
  position: number;
  label: string;
  ticket: string;
  count: number;
  /** Tickets the real rounds had pulled from it before the branch. */
  pickedBefore: number;
};

export type SimRoundSlots = {
  /** For each sealed slot, the entry position holding it. */
  slots: number[];
  /** Slot indexes pulled, in pull order; null while the round waits on VRF. */
  pulled: number[] | null;
};

/** Tickets each entry has had pulled by the simulation's own rounds. */
export function pulledByEntry(rounds: readonly SimRoundSlots[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const r of rounds) {
    for (const slot of r.pulled ?? []) {
      const position = r.slots[slot];
      out.set(position, (out.get(position) ?? 0) + 1);
    }
  }
  return out;
}

export function simTicketsLeft(
  rules: Pick<RoundRules, "mode" | "returnPicked">,
  e: SimEntry,
  pulledHere: number,
): number {
  return removesPicked(rules) ? Math.max(0, e.count - e.pickedBefore - pulledHere) : e.count;
}

/** The next round's sealed list: one slot per ticket left, entries in arrival order. */
export function sealSlots(
  rules: Pick<RoundRules, "mode" | "returnPicked">,
  entries: readonly SimEntry[],
  taken: Map<number, number>,
): number[] {
  return [...entries]
    .sort((a, b) => a.position - b.position)
    .flatMap((e) =>
      Array<number>(simTicketsLeft(rules, e, taken.get(e.position) ?? 0)).fill(e.position),
    );
}

export function simHat(
  rules: Pick<RoundRules, "mode" | "returnPicked">,
  entries: readonly SimEntry[],
  taken: Map<number, number>,
): Hat {
  const left = entries.map((e) => simTicketsLeft(rules, e, taken.get(e.position) ?? 0));
  return { tickets: left.reduce((s, n) => s + n, 0), names: left.filter((n) => n > 0).length };
}
