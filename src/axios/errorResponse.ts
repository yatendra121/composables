import { getCurrentScope, onScopeDispose } from "vue";
import { isApiErrorResponse } from "@qnx/client";
import type { ApiErrorResponseValue } from "@qnx/client";
import { isRecord } from "../isRecord";
import { isServerRendering } from "./ssr";
import type { AxiosError } from "axios";

/**
 * What runs on a 401. Its return value is ignored, so `() => router.push("/login")`, which
 * returns a promise of a navigation result, fits. A promise it returns is awaited only to
 * log a rejection.
 */
type Handler = () => unknown;

const defaultHandler: Handler = () =>
    console.warn("[@qnx/composables] 401 received; register a handler with onUnauthenticated()");

// The app-wide handler: one slot, so calling onUnauthenticated() again replaces it.
let appHandler: Handler | undefined;
// Handlers set in components or effect scopes, latest last, each removed when its scope ends.
const scopedHandlers: Handler[] = [];

/**
 * Sets what runs when a request gets a 401, such as a redirect to the login page. Returns
 * a function that removes it.
 * - Outside a component (such as in `main.ts`) it sets the app-wide handler; a later call
 *   replaces it.
 * - In a component (or effect scope) it applies while that is mounted, over the app-wide
 *   one, and is removed when it unmounts, so it never outlives the router or store it
 *   uses. With several, the latest still mounted runs.
 * - In a component rendered on the server it does nothing: the server never unmounts it.
 *
 * @example
 * ```ts
 * // main.ts
 * onUnauthenticated(() => router.push('/login'))
 * ```
 */
export const onUnauthenticated = (handler: () => unknown): (() => void) => {
    // A wrapper, so the same function registered twice is two entries, each removed once.
    const entry: Handler = () => handler();

    if (!getCurrentScope()) {
        appHandler = entry;
        return () => {
            if (appHandler === entry) appHandler = undefined;
        };
    }

    // A server render never unmounts its components, so a handler registered there would
    // never be removed, and every page rendered would add one.
    if (isServerRendering()) return () => {};

    scopedHandlers.push(entry);
    const remove = () => {
        const index = scopedHandlers.indexOf(entry);
        if (index !== -1) scopedHandlers.splice(index, 1);
    };
    onScopeDispose(remove);
    return remove;
};

// Set while a handler runs, and until its promise settles.
let running = false;

/**
 * Runs the 401 handler. A failing handler must not replace the request's own outcome, or
 * reject unobserved. While a handler's promise is pending, later 401s don't run it again:
 * several requests failing at once when a session expires redirect once, and a handler
 * whose own request (a logout call) gets a 401 doesn't run itself in a loop.
 */
const runHandler = (handler: Handler) => {
    if (running) return;
    // Set before the call, so a 401 the handler itself causes before it returns (or before
    // its first await) is ignored too.
    running = true;
    let result: unknown;
    try {
        result = handler();
    } catch (e: unknown) {
        console.error(e);
    }
    if (!isThenable(result)) {
        running = false;
        return;
    }
    Promise.resolve(result)
        .catch(console.error)
        .finally(() => {
            running = false;
        });
};

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
    isRecord(value) && typeof value.then === "function";

/**
 * A failed request's status and error body.
 *
 * @typeParam T - The error body. Defaults to the `@qnx/response` error body.
 */
export interface ErrorResponse<T = ApiErrorResponseValue> {
    status: number;
    statusText: string;
    /** The error body. Undefined for a 401. */
    data: T | undefined;
}

/**
 * `T`, or the `@qnx/response` error body when `T` says nothing: `any`, as
 * `axios.isAxiosError(e)` narrows to, or `unknown`, as a bare `AxiosError` has.
 */
type KnownOr<T> = 0 extends 1 & T
    ? ApiErrorResponseValue
    : unknown extends T
      ? ApiErrorResponseValue
      : T;

/**
 * Reads a failed request's status and error body:
 * - 401: runs the handler set by `onUnauthenticated`; `data` is undefined
 * - a `@qnx/response` error body (it has a string `errorCode`), at any other status:
 *   `data` is the body, so 403, 404, 409 and 429 messages and field errors are readable
 * - 400 or 422 with any other body: `data` is the body, for APIs without an `errorCode`
 * - anything else, or no response: throws an `Error` with the original error as `cause`
 *
 * A typed `AxiosError<Body>` infers the body type; an untyped one, such as what
 * `axios.isAxiosError(e)` narrows to, gets the `@qnx/response` error body. Anything else, such as the `unknown` of
 * a `catch (e)`, is accepted too: an interceptor or adapter can reject with any value.
 *
 * @example
 * ```ts
 * try {
 *   await useAsyncAxios('/users', { method: 'POST', data: form })
 * } catch (e) {
 *   const { status, data } = readErrorResponse(e)
 *   if (status === 422) fieldErrors.value = data?.errors ?? {}
 * }
 * ```
 */
export function readErrorResponse<T>(error: AxiosError<T>): ErrorResponse<KnownOr<T>>;
export function readErrorResponse<T = ApiErrorResponseValue>(error: unknown): ErrorResponse<T>;
export function readErrorResponse<T>(e: unknown): ErrorResponse<T> {
    const message = isRecord(e) && typeof e.message === "string" ? e.message : String(e);
    const response = isRecord(e) && isRecord(e.response) ? e.response : undefined;
    const status = response?.status;

    // Thrown, not logged: the caller gets it, and useAxios keeps it in `error`.
    if (!response || typeof status !== "number") {
        throw new Error(message, { cause: e });
    }

    const statusText = typeof response.statusText === "string" ? response.statusText : "";
    let data: T | undefined;
    if (status === 401) {
        runHandler(scopedHandlers.at(-1) ?? appHandler ?? defaultHandler);
    } else if ([400, 422].includes(status) || isApiErrorResponse(response.data)) {
        // The one cast: the body's shape is what the caller declares T to be; nothing at
        // runtime can check it.
        data = response.data as T;
    } else {
        throw new Error(message, { cause: e });
    }

    return { status, statusText, data };
}
