import { RouterContextProvider } from 'react-router';

export interface BoltCloudflare {
  env: Env;
  ctx?: ExecutionContext;
}

/*
 * React Router 8 removed `AppLoadContext`; a loader's `context` is now a
 * `RouterContextProvider` and the request handler rejects anything that is not
 * an instance of it.
 *
 * Existing routes read `context.cloudflare?.env`, so we subclass the provider
 * and expose environment bindings uniformly across Node.js, Electron, and Workers.
 */
export class BoltRouterContext extends RouterContextProvider {
  readonly cloudflare?: BoltCloudflare;
  readonly clientAddress?: string;

  constructor(cloudflare?: BoltCloudflare, clientAddress?: string) {
    super();
    this.cloudflare = cloudflare;
    this.clientAddress = clientAddress;
  }
}
