// `wrangler types --include-runtime=false` emits only the Env bindings, so the
// workerd runtime globals they reference must be declared here. Pulling in the
// full runtime types conflicts with the DOM lib that SvelteKit already loads.
interface Fetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}
interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}
declare module "cloudflare:workers" {
  /** The Worker's bindings; adapter-cloudflare stubs it with local ones under `vp dev`. */
  export const env: Env;
}
