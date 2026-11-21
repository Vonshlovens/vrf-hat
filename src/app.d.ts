import type { User, Session } from "better-auth";

declare global {
  interface Window {
    /** Injected by MetaMask and other browser wallets. */
    ethereum?: import("viem").EIP1193Provider;
  }

  namespace App {
    interface Locals {
      user?: User;
      session?: Session;
      /** Signed in, but the approver hasn't approved the account yet. */
      pendingUser?: User;
    }
    interface Platform {
      /** The Worker's bindings (wrangler.jsonc); absent in `vp dev`. */
      env?: Env;
    }
  }
}

export {};
