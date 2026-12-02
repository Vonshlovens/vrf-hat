import { describe, expect, it } from "vite-plus/test";
import { raffleKey, raffleKeyPreimage, simulationKey } from "./commitment.ts";
import { pulledByEntry, sealSlots, simHat, type SimEntry } from "./simulate.ts";

const entries: SimEntry[] = [
  // Deliberately out of order: slots follow arrival position, not array order.
  { position: 1, label: "Bo", ticket: "0x02", count: 3, pickedBefore: 1 },
  { position: 0, label: "Al", ticket: "0x01", count: 2, pickedBefore: 0 },
  { position: 2, label: "Cy", ticket: "0x03", count: 1, pickedBefore: 1 },
];
const eliminate = { mode: "eliminate" as const, returnPicked: false };
const returning = { mode: "win" as const, returnPicked: true };

describe("simulation hat", () => {
  it("starts from the real hat: tickets the real rounds pulled stay out", () => {
    const none = new Map<number, number>();
    expect(sealSlots(eliminate, entries, none)).toEqual([0, 0, 1, 1]);
    expect(simHat(eliminate, entries, none)).toEqual({ tickets: 4, names: 2 });
  });

  it("takes out what the simulation's own rounds pulled, mapped through each round's slots", () => {
    // Round 1 sealed [0,0,1,1] and pulled slots 3 then 0: one of Bo's, one of Al's.
    const taken = pulledByEntry([{ slots: [0, 0, 1, 1], pulled: [3, 0] }]);
    expect([...taken].sort((a, b) => a[0] - b[0])).toEqual([
      [0, 1],
      [1, 1],
    ]);
    expect(sealSlots(eliminate, entries, taken)).toEqual([0, 1]);
    // A round still waiting on VRF has pulled nothing yet.
    expect(pulledByEntry([{ slots: [0, 1], pulled: null }]).size).toBe(0);
  });

  it("keeps every ticket in when winners go back in the hat", () => {
    const taken = pulledByEntry([{ slots: [0, 0, 1, 1, 1, 2], pulled: [5] }]);
    expect(sealSlots(returning, entries, taken)).toEqual([0, 0, 1, 1, 1, 2]);
    expect(simHat(returning, entries, taken)).toEqual({ tickets: 6, names: 3 });
  });
});

describe("simulationKey", () => {
  it("can never equal a real round's key", () => {
    const id = "6f1c2a7e-0000-4000-8000-000000000001";
    const real = [1, 2, 3].flatMap((n) => [raffleKey(id, n, "win"), raffleKey(id, n, "eliminate")]);
    for (const n of [1, 2, 3]) {
      expect(real).not.toContain(simulationKey(id, n, "win"));
      expect(real).not.toContain(simulationKey(id, n, "eliminate"));
    }
    expect(raffleKeyPreimage(id, 2, "win").startsWith("vrf-hat:raffle:")).toBe(true);
    expect(simulationKey(id, 1, "win")).not.toBe(simulationKey(id, 2, "win"));
  });
});
