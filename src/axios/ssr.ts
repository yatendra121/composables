import { hasInjectionContext, inject, ssrContextKey } from "vue";

/**
 * Whether this runs while Vue renders on the server (`renderToString` or a stream), in a
 * component's setup or in something set up during it, such as a Pinia store.
 *
 * Checks for the context Vue's server renderer provides, not for `window`: a Node script
 * or test that uses the composables outside a server render still counts as a client.
 */
export const isServerRendering = (): boolean =>
    hasInjectionContext() && inject(ssrContextKey, null) != null;
