import axios from "axios";
import { isApiErrorResponse } from "@qnx/client";
import type { ApiErrorResponseValue } from "@qnx/client";

/**
 * A failed request's status and error body.
 *
 * @typeParam T - The error body. Defaults to the `@qnx/response` error body.
 */
export interface ErrorResponse<T = ApiErrorResponseValue> {
    status: number;
    statusText: string;
    data: T;
}

/**
 * Reads the status and body of a request that failed with an error the user can act on:
 * a 400 or 422, or any status whose body is a `@qnx/response` error (it has a string
 * `errorCode`). Anything else, such as a 500 page or a network failure, is thrown again
 * as is, so it isn't mistaken for a validation error.
 *
 * @typeParam T - The error body. Defaults to the `@qnx/response` error body.
 *
 * @example
 * ```ts
 * try {
 *   await useAsyncAxios('/users', { method: 'POST', data: form })
 * } catch (e) {
 *   const { status, data } = readErrorResponse(e)
 *   if (status === 422) fieldErrors.value = data.errors ?? {}
 * }
 * ```
 */
export function readErrorResponse<T = ApiErrorResponseValue>(error: unknown): ErrorResponse<T> {
    const response = axios.isAxiosError(error) ? error.response : undefined;
    if (response && (response.status === 400 || response.status === 422 || isApiErrorResponse(response.data))) {
        // The body's shape is what the caller says it is; nothing at runtime can check it.
        return { status: response.status, statusText: response.statusText, data: response.data as T };
    }
    throw error;
}
