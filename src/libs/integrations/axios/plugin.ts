import axios from "axios";
import type { AxiosInstance } from "axios";

/**
 * axios's `CancelToken`, re-exported.
 * @deprecated axios deprecated `CancelToken`. Use an `AbortController` and pass its
 * `signal` in the request config.
 */
const cancelToken = axios.CancelToken;

class AxiosPlugin {
    private constructor() {}

    private static instance: AxiosInstance = axios.create({});

    static getInstance(): AxiosInstance {
        return AxiosPlugin.instance;
    }

    static setInstance(instance: AxiosInstance): void {
        // Not `this`: a detached call (`const { setInstance } = AxiosPlugin`) has no `this`.
        AxiosPlugin.instance = instance;
    }
}

const setAxiosInstance = (instance: AxiosInstance) => {
    AxiosPlugin.setInstance(instance);
};

export { AxiosPlugin, cancelToken, setAxiosInstance };
