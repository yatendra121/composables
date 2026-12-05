import { shallowRef } from "vue";
import type { ShallowRef } from "vue";
import { isApiErrorResponse } from "@qnx/client";
import type { AxiosError } from "axios";

type Handler = () => void | Promise<void>;

let onUnauthenticated: Handler = () =>
    console.warn("[@qnx/composables] 401 received; register a handler with setHandleUnauthenticated");

/** Sets what runs when a request gets a 401, such as a redirect to the login page. */
export const setHandleUnauthenticated = (handler: Handler) => {
    onUnauthenticated = handler;
};

// A failing handler must not replace the request's own outcome, or reject unobserved.
const runHandler = (handler: Handler) => {
    try {
        Promise.resolve(handler()).catch(console.error);
    } catch (e: unknown) {
        console.error(e);
    }
};

/**
 * Reads a failed request's status and error body. Throws, with the original error as
 * `cause`, when there is no body to keep: no response, or a status other than 401, 400 or
 * 422 whose body isn't a `@qnx/response` error. A 401 runs the unauthenticated handler.
 */
export function readErrorResponse<T>(e: unknown) {
    const error = e as AxiosError<T> | null | undefined;
    const response = error?.response;
    const message = error?.message ?? String(e);

    if (!response) {
        console.error("API Error (No response):", message);
        throw new Error(message, { cause: e });
    }

    let data: T | undefined;
    if (response.status === 401) {
        runHandler(onUnauthenticated);
    } else if ([400, 422].includes(response.status) || isApiErrorResponse(response.data)) {
        // A @qnx/response error body (it always has an `errorCode`) carries a message and
        // field errors at any status, such as a 409 or 404. 400 and 422 keep their body
        // whatever its shape, for APIs that don't send an `errorCode`.
        data = response.data;
    } else {
        throw new Error(message, { cause: e });
    }

    return { status: response.status, statusText: response.statusText, data };
}

interface ErrorResponseResult<T> {
    status: ShallowRef<number | undefined>;
    statusText: ShallowRef<string | undefined>;
    eResponse: ShallowRef<T | undefined>;
}

export function useErrorResponse() {
    // A typed AxiosError infers the body type. Anything else, such as the `unknown` of a
    // `catch (e)`, is accepted too: an interceptor or adapter can reject with any value.
    async function getErrorResponse<T>(response: AxiosError<T>): Promise<ErrorResponseResult<T>>;
    async function getErrorResponse<T = unknown>(response: unknown): Promise<ErrorResponseResult<T>>;
    async function getErrorResponse<T>(response: unknown): Promise<ErrorResponseResult<T>> {
        const { status, statusText, data } = readErrorResponse<T>(response);
        return {
            status: shallowRef(status),
            statusText: shallowRef(statusText),
            eResponse: shallowRef(data)
        };
    }

    return { getErrorResponse };
}
