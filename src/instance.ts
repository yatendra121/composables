import axios from "axios";
import type { AxiosInstance } from "axios";

let instance: AxiosInstance = axios;

/**
 * Sets the axios instance the composables send requests through, with your `baseURL`,
 * headers and interceptors. Until you call it, they use axios itself.
 *
 * @example
 * ```ts
 * const api = axios.create({ baseURL: '/api' })
 * setAxiosInstance(api)
 * ```
 */
export const setAxiosInstance = (axiosInstance: AxiosInstance): void => {
    instance = axiosInstance;
};

/** The instance set by `setAxiosInstance`. Read on every request, so a later call applies. */
export const getAxiosInstance = (): AxiosInstance => instance;
