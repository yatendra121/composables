import axios from "axios";
import { AxiosPlugin } from "./plugin";

import type {
    AxiosInstance,
    Cancel,
    CancelToken,
    CancelTokenSource,
    RawAxiosRequestConfig
} from "axios";

/**
 * Cancels `target` when `from` is cancelled, so a `cancelToken` the caller passes keeps
 * working next to the library's own. Returns a function that removes the link, so a
 * long-lived caller token doesn't keep a listener for every finished request.
 */
const followCancelToken = (target: CancelTokenSource, from?: CancelToken): (() => void) => {
    if (!from) return () => {};
    const listener = (reason: Cancel) => target.cancel(reason?.message);
    from.subscribe(listener);
    return () => from.unsubscribe(listener);
};

export interface UseAsyncAxiosOptions {
    /**
     * Cancels the request.
     * @deprecated axios deprecated `CancelToken`. Pass an `AbortController`'s `signal` in
     * the request config instead: `useAsyncAxios(url, { signal: controller.signal })`.
     */
    cancelToken?: CancelTokenSource;
}

export async function useAsyncAxios<T = unknown>(
    url: string,
    args: RawAxiosRequestConfig = {},
    option: UseAsyncAxiosOptions = {}
): Promise<T> {
    const instance: AxiosInstance = AxiosPlugin.getInstance();

    // The config, `signal` and `cancelToken` included, reaches axios as is. Only when it
    // has a `cancelToken` and `option.cancelToken` too are the two linked into one.
    const callerToken = args.cancelToken;
    const optionToken = option.cancelToken?.token;
    let cancelToken = optionToken ?? callerToken;
    let unlink: Array<() => void> = [];
    if (callerToken && optionToken) {
        const request = axios.CancelToken.source();
        unlink = [followCancelToken(request, callerToken), followCancelToken(request, optionToken)];
        cancelToken = request.token;
    }

    try {
        const res = await instance<T>(url, cancelToken ? { ...args, cancelToken } : args);
        return res.data;
    } finally {
        unlink.forEach((remove) => remove());
    }
}
