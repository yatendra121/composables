import axios from "axios";
import type { AxiosInstance } from "axios";

/** The instance every composable sends its requests through. */
let instance: AxiosInstance = axios.create();

/** The axios instance the composables use. */
export const getAxiosInstance = (): AxiosInstance => instance;

/** Sets the axios instance the composables use, such as one with your `baseURL` and interceptors. */
export const setAxiosInstance = (value: AxiosInstance): void => {
    instance = value;
};

/** `getAxiosInstance` and `setAxiosInstance` as one object, as earlier versions had it. */
export const AxiosPlugin = {
    getInstance: getAxiosInstance,
    setInstance: setAxiosInstance
};

/**
 * axios's `CancelToken`, re-exported.
 * @deprecated axios deprecated `CancelToken`. Use an `AbortController` and pass its
 * `signal` in the request config.
 */
export const cancelToken = axios.CancelToken;
