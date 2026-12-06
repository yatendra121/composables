import { isApiErrorResponse } from "@qnx/client";
import type { ApiErrorResponseValue } from "@qnx/client";
import { isRecord } from "../isRecord";
import type { AxiosError } from "axios";

/**
 * A failed request's status and error body.
 *
 * @typeParam T - The error body. Defaults to the `@qnx/response` error body.
 */
export interface ErrorResponse<T = ApiErrorResponseValue> {
    status: number;
    statusText: string;
    /** The error body. */
    data: T;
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
 * - a `@qnx/response` error body (it has a string `errorCode`), at any status: `data` is
 *   the body, so 401, 403, 404, 409 and 429 messages and field errors are readable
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
 *   if (status === 422) fieldErrors.value = data.errors ?? {}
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

    if (![400, 422].includes(status) && !isApiErrorResponse(response.data)) {
        throw new Error(message, { cause: e });
    }

    const statusText = typeof response.statusText === "string" ? response.statusText : "";
    // The one cast: the body's shape is what the caller declares T to be; nothing at
    // runtime can check it.
    return { status, statusText, data: response.data as T };
}
