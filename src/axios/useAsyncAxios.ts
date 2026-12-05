import { getAxiosInstance } from "./instance";

import type { RawAxiosRequestConfig } from "axios";

/**
 * The axios request config the composables take. `url` is left out: it is the first
 * argument, and axios would ignore one in the config anyway.
 */
export type RequestConfig = Omit<RawAxiosRequestConfig, "url">;

/**
 * Sends a request and resolves with the response body. Rejects with axios's error. To
 * cancel it, pass an `AbortController`'s `signal` in the config.
 *
 * Uses the instance the app provided when called where `inject()` works, such as in
 * `setup` or `onServerPrefetch` before any `await`; otherwise the global one.
 *
 * @typeParam T - The response body.
 *
 * @example
 * ```ts
 * try {
 *   const user = await useAsyncAxios<User>('/users', { method: 'POST', data: { name } })
 * } catch (e) {
 *   const { status, data } = readErrorResponse(e) // 422, { errors: { name: [...] } }
 * }
 * ```
 */
export async function useAsyncAxios<T = unknown>(
    url: string,
    config: RequestConfig = {}
): Promise<T> {
    const res = await getAxiosInstance()<T>(url, config);
    return res.data;
}
