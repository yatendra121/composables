import { shallowRef } from "vue";
import type { ShallowRef } from "vue";
import { isApiErrorResponse } from "@qnx/client";
import type { AxiosError } from "axios";

const isPromise = (value: unknown): value is Promise<unknown> =>
    !!value && typeof (value as Promise<unknown>).then === "function";

// A failing handler must not replace the request's own outcome, or reject unobserved.
const executeFunction = (fun: () => void | Promise<void>) => {
    try {
        const result = fun();
        if (isPromise(result)) result.catch(console.error);
    } catch (e: unknown) {
        console.error(e);
    }
};

let unauthenticationError: () => void | Promise<void> = () =>
    console.warn("[@qnx/composables] 401 received; register a handler with setHandleUnauthenticated");

export const setHandleUnauthenticated = (fun: () => void | Promise<void>) => {
    unauthenticationError = fun;
};

interface ErrorResponseResult<T> {
    status: ShallowRef<number | undefined>;
    statusText: ShallowRef<string | undefined>;
    eResponse: ShallowRef<T | undefined>;
}

export default function useErrorResponse() {
    // A typed AxiosError infers the body type. Anything else, such as the `unknown` of a
    // `catch (e)`, is accepted too: an interceptor or adapter can reject with any value.
    async function getErrorResponse<T>(response: AxiosError<T>): Promise<ErrorResponseResult<T>>;
    async function getErrorResponse<T = unknown>(response: unknown): Promise<ErrorResponseResult<T>>;
    async function getErrorResponse<T>(response: unknown): Promise<ErrorResponseResult<T>> {
        const status = shallowRef<number | undefined>();
        const statusText = shallowRef<string | undefined>();
        const errorResponse = shallowRef<T>();

        const r = (response as AxiosError<T> | null | undefined)?.response;
        const message = (response as AxiosError<T> | null | undefined)?.message ?? String(response);

        if (r) {
            status.value = r.status;
            statusText.value = r.statusText;

            if (r.status === 401) {
                executeFunction(unauthenticationError);
            } else if ([400, 422].includes(r.status) || isApiErrorResponse(r.data)) {
                // A @qnx/response error body (it always has an `errorCode`) carries a message
                // and field errors at any status, such as a 409 or 404. 400 and 422 keep
                // their body whatever its shape, for APIs that don't send an `errorCode`.
                errorResponse.value = r.data;
            } else {
                throw new Error(message, { cause: response });
            }
        } else {
            console.error("API Error (No response):", message);
            throw new Error(message, { cause: response });
        }

        return { status, statusText, eResponse: errorResponse };
    }

    return { getErrorResponse };
}
