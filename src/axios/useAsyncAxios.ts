import { getAxiosInstance } from "./instance";

import type { RawAxiosRequestConfig } from "axios";

/**
 * Sends a request and resolves with the response body. Rejects with axios's error. To
 * cancel it, pass an `AbortController`'s `signal` in the config.
 *
 * @typeParam T - The response body.
 */
export async function useAsyncAxios<T = unknown>(
    url: string,
    config: RawAxiosRequestConfig = {}
): Promise<T> {
    const res = await getAxiosInstance()<T>(url, config);
    return res.data;
}
