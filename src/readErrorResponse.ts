import axios from "axios";
import { isApiErrorResponse } from "@qnx/client";
import type { ApiResponseValue } from "@qnx/client";

/**
 * A failed request's status and error body.
 *
 * @typeParam T - The error body. Defaults to a `@qnx/response` body, with every field optional:
 *   a 400 or 422 from something else may have no `errorCode`.
 */
export interface ErrorResponse<T = ApiResponseValue> {
    status: number;
    statusText: string;
    data: T;
}

/**
 * Reads the status and body of a request that failed with an error the user can act on:
 * a 400 or 422 with a body, or any status whose body is a `@qnx/response` error (it has a
 * string `errorCode`). Anything else, such as a 500 page, a 422 with an empty body or a
 * network failure, is thrown again as is, so it isn't mistaken for a validation error.
 *
 * @typeParam T - The error body. Defaults to a `@qnx/response` body, with every field optional:
 *   a 400 or 422 from something else may have no `errorCode`.
 *
 * @example
 * ```ts
 * try {
 *   await useAsyncAxios('/users', { method: 'POST', data: form })
 * } catch (e) {
 *   const { data } = readErrorResponse(e)
 *   if (data.errors) fieldErrors.value = data.errors
 *   else message.value = data.error
 * }
 * ```
 */
export function readErrorResponse<T = ApiResponseValue>(error: unknown): ErrorResponse<T> {
    // The body's shape is what the caller says it is; nothing at runtime can check it.
    const response = axios.isAxiosError<T>(error) ? error.response : undefined;
    const isInvalid = response?.status === 400 || response?.status === 422;
    // An empty body has nothing to read; returned as is, it would look like no error at all.
    const hasBody = response?.data != null && response.data !== "";
    if (response && ((isInvalid && hasBody) || isApiErrorResponse(response.data))) {
        return { status: response.status, statusText: response.statusText, data: response.data };
    }
    throw error;
}
