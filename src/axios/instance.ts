import axios from "axios";
import type { AxiosInstance, CreateAxiosDefaults } from "axios";

/** The instance every composable sends its requests through. */
let instance: AxiosInstance = axios.create();

/** The axios instance the composables use. */
export const getAxiosInstance = (): AxiosInstance => instance;

/**
 * Sets the axios instance the composables use. Pass a config, such as `{ baseURL: "/api" }`,
 * to have one created for you, or your own instance when you need interceptors.
 */
export const setAxiosInstance = (instanceOrConfig: AxiosInstance | CreateAxiosDefaults): AxiosInstance => {
    // An axios instance is a function; a config is a plain object.
    instance =
        typeof instanceOrConfig === "function" ? instanceOrConfig : axios.create(instanceOrConfig);
    return instance;
};
