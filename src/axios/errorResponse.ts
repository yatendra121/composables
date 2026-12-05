import { getCurrentScope, onScopeDispose } from "vue";
import { isApiErrorResponse } from "@qnx/client";
import type { ApiErrorResponseValue } from "@qnx/client";
import type { AxiosError } from "axios";

type Handler = () => void | Promise<void>;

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
 */
export const onUnauthenticated = (handler: () => void | Promise<void>): (() => void) => {
    // A wrapper, so the same function registered twice is two entries, each removed once.
    const entry: Handler = () => handler();

    if (!getCurrentScope()) {
        appHandler = entry;
        return () => {
            if (appHandler === entry) appHandler = undefined;
        };
    }

    scopedHandlers.push(entry);
    const remove = () => {
        const index = scopedHandlers.indexOf(entry);
        if (index !== -1) scopedHandlers.splice(index, 1);
    };
    onScopeDispose(remove);
    return remove;
};

// A failing handler must not replace the request's own outcome, or reject unobserved.
const runHandler = (handler: Handler) => {
    try {
        Promise.resolve(handler()).catch(console.error);
    } catch (e: unknown) {
        console.error(e);
    }
};

/** A failed request's status and error body. */
export interface ErrorResponse<T> {
    status: number;
    statusText: string;
    /** The error body. Undefined for a 401. */
    data: T | undefined;
}

/**
 * Reads a failed request's status and error body:
 * - 401: runs the handler set by `onUnauthenticated`; `data` is undefined
 * - a `@qnx/response` error body (it has a string `errorCode`), at any other status:
 *   `data` is the body, so 403, 404, 409 and 429 messages and field errors are readable
 * - 400 or 422 with any other body: `data` is the body, for APIs without an `errorCode`
 * - anything else, or no response: throws an `Error` with the original error as `cause`
 *
 * A typed `AxiosError<Body>` infers the body type. Anything else, such as the `unknown` of
 * a `catch (e)`, is accepted too: an interceptor or adapter can reject with any value.
 */
export function readErrorResponse<T>(error: AxiosError<T>): ErrorResponse<T>;
export function readErrorResponse<T = ApiErrorResponseValue>(error: unknown): ErrorResponse<T>;
export function readErrorResponse<T>(e: unknown): ErrorResponse<T> {
    const error = e as AxiosError<T> | null | undefined;
    const response = error?.response;
    const message = error?.message ?? String(e);

    if (!response) {
        console.error("API Error (No response):", message);
        throw new Error(message, { cause: e });
    }

    let data: T | undefined;
    if (response.status === 401) {
        runHandler(scopedHandlers.at(-1) ?? appHandler ?? defaultHandler);
    } else if ([400, 422].includes(response.status) || isApiErrorResponse(response.data)) {
        data = response.data;
    } else {
        throw new Error(message, { cause: e });
    }

    return { status: response.status, statusText: response.statusText, data };
}
