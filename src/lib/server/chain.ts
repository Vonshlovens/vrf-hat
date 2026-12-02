// Server-side chain access: the only place that holds the drawer keys.
import {
  BaseError,
  createPublicClient,
  createWalletClient,
  http,
  isAddressEqual,
  parseAbi,
  parseEventLogs,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  DRAWER_PRIVATE_KEY,
  RPC_URL,
  SIM_DRAWER_PRIVATE_KEY,
  SIM_RAFFLE_CONTRACT,
} from "$app/env/private";
import { PUBLIC_CHAIN_ID, PUBLIC_RAFFLE_CONTRACT } from "$app/env/public";
import { chainInfo } from "#lib/chain/chains.ts";
import { raffleDrawAbi } from "#lib/chain/raffle-draw-abi.ts";

const mockCoordinatorAbi = parseAbi([
  "function fulfillRandomWords(uint256 _requestId, address _consumer)",
]);

/**
 * A RaffleDraw deployment and the key that draws on it. Real draws use the
 * live one. Simulations use their own deployment, drawer key and VRF
 * subscription, so they never share a nonce, a balance or contract state
 * with a real draw.
 */
export type Target = { address: Address; key: Hex };

/**
 * Why a chain call failed, in one line: viem's summary plus the node's own
 * reason (an RPC error, a rate limit, a revert). Workers logs keep only an
 * Error's stack, which leaves both out.
 */
export function chainErrorText(err: unknown): string {
  if (!(err instanceof BaseError)) return err instanceof Error ? err.message : String(err);
  const root = err.walk();
  const reason = root instanceof BaseError ? root.details || root.shortMessage : root?.message;
  return [err.shortMessage.split("\n")[0].replace(/\.$/, ""), reason].filter(Boolean).join(": ");
}

export function drawsEnabled(): boolean {
  return Boolean(DRAWER_PRIVATE_KEY && PUBLIC_RAFFLE_CONTRACT);
}

function liveTarget(): Target {
  if (!DRAWER_PRIVATE_KEY || !PUBLIC_RAFFLE_CONTRACT) {
    throw new Error("Draws are disabled: set DRAWER_PRIVATE_KEY and PUBLIC_RAFFLE_CONTRACT");
  }
  return { address: PUBLIC_RAFFLE_CONTRACT, key: DRAWER_PRIVATE_KEY };
}

/**
 * The simulation deployment, or null when it isn't configured or would share
 * anything with live draws: the same contract, or the same drawer key.
 */
export function simTarget(): Target | null {
  if (!SIM_DRAWER_PRIVATE_KEY || !SIM_RAFFLE_CONTRACT || !drawsEnabled()) return null;
  const live = liveTarget();
  if (isAddressEqual(SIM_RAFFLE_CONTRACT, live.address)) return null;
  if (
    isAddressEqual(
      privateKeyToAccount(SIM_DRAWER_PRIVATE_KEY).address,
      privateKeyToAccount(live.key).address,
    )
  ) {
    return null;
  }
  return { address: SIM_RAFFLE_CONTRACT, key: SIM_DRAWER_PRIVATE_KEY };
}

function clients(target: Target = liveTarget()) {
  const { chain } = chainInfo(PUBLIC_CHAIN_ID);
  const transport = http(RPC_URL);
  return {
    address: target.address,
    publicClient: createPublicClient({ chain, transport }),
    walletClient: createWalletClient({
      chain,
      transport,
      account: privateKeyToAccount(target.key),
    }),
  };
}

/**
 * Checks on-chain that the simulation deployment is separate from the live
 * one: its own drawer and its own VRF subscription, so simulated requests
 * can't spend the balance real draws need. Returns the problem, if any.
 */
export async function simIsolationProblem(sim: Target): Promise<string | null> {
  const { publicClient } = clients(sim);
  const live = liveTarget().address;
  const read = (address: Address, functionName: "drawer" | "subscriptionId") =>
    publicClient.readContract({ address, abi: raffleDrawAbi, functionName });
  const [simDrawer, liveDrawer, simSub, liveSub] = await Promise.all([
    read(sim.address, "drawer"),
    read(live, "drawer"),
    read(sim.address, "subscriptionId"),
    read(live, "subscriptionId"),
  ]);
  if (isAddressEqual(simDrawer as Address, liveDrawer as Address)) {
    return "The simulation contract has the same drawer as the live one.";
  }
  if (simSub === liveSub) {
    return "The simulation contract pays from the live draws' VRF subscription.";
  }
  return null;
}

/** Sends requestDraw. Calls `onSent` with the tx hash before waiting, so a timeout can be recovered. */
export async function sendDrawRequest(
  args: { raffleKey: Hex; root: Hex; entrantCount: number; winnerCount: number },
  onSent: (txHash: Hex) => Promise<void>,
  target?: Target,
) {
  const { address, publicClient, walletClient } = clients(target);
  const { request } = await publicClient.simulateContract({
    address,
    abi: raffleDrawAbi,
    functionName: "requestDraw",
    args: [args.raffleKey, args.root, args.entrantCount, args.winnerCount],
    account: walletClient.account,
  });
  const txHash = await walletClient.writeContract(request);
  await onSent(txHash);
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  if (receipt.status !== "success") throw new Error(`requestDraw reverted in ${txHash}`);
  const [ev] = parseEventLogs({
    abi: raffleDrawAbi,
    logs: receipt.logs,
    eventName: "DrawRequested",
  });
  return { txHash, requestId: ev.args.requestId };
}

export async function readDraw(raffleKey: Hex, target?: Target) {
  const { address, publicClient } = clients(target);
  return publicClient.readContract({
    address,
    abi: raffleDrawAbi,
    functionName: "getDraw",
    args: [raffleKey],
  });
}

/**
 * Local chain only: plays Chainlink's part by asking the mock coordinator to
 * answer. On a real network the coordinator does this by itself.
 */
export async function fulfillWithMock(requestId: bigint, target?: Target) {
  if (!chainInfo(PUBLIC_CHAIN_ID).mockCoordinator) throw new Error("not a mock chain");
  const { address, publicClient, walletClient } = clients(target);
  const coordinator = await publicClient.readContract({
    address,
    abi: raffleDrawAbi,
    functionName: "s_vrfCoordinator",
  });
  const hash = await walletClient.writeContract({
    address: coordinator,
    abi: mockCoordinatorAbi,
    functionName: "fulfillRandomWords",
    args: [requestId, address],
  });
  await publicClient.waitForTransactionReceipt({ hash });
}
