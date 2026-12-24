import { getAxiosInstance } from "./instance.js";
import type { AxiosRequestConfig } from "axios";

/**
 * Sends a request through the instance set by `setAxiosInstance` and resolves with the
 * response body. Rejects with axios's error; pass it to `readErrorResponse` to read
 * its body, such as field errors. To cancel, pass an `AbortController`'s `signal`.
 *
 * @typeParam T - The response body.
 *
 * @example
 * ```ts
 * const user = await useAsyncAxios<User>('/users', { method: 'POST', data: form })
 * ```
 */
export async function useAsyncAxios<T = unknown>(url: string, config?: AxiosRequestConfig): Promise<T> {
    const response = await getAxiosInstance()<T>(url, config);
    return response.data;
}
