import { getCurrentScope, onScopeDispose, ref, shallowRef } from "vue";
import axios from "axios";
import { AxiosPlugin } from "./plugin";
import useErrorResponse from "./useErrorResponse";

import type { Ref } from "vue";
import type { ApiErrorResponseValue } from "@qnx/client";
import type { AxiosInstance, GenericAbortSignal, RawAxiosRequestConfig } from "axios";

/**
 * Aborts `target` when `from` aborts, so a `signal` the caller passes keeps working next
 * to the library's own. Returns a function that removes the listener, so a long-lived
 * caller signal doesn't keep one for every finished request. (`AbortSignal.any` would do
 * this, but needs Node 20.3.)
 */
const followSignal = (target: AbortController, from?: GenericAbortSignal): (() => void) => {
    if (!from) return () => {};
    const reason = () => (from as Partial<AbortSignal>).reason;
    if (from.aborted) {
        target.abort(reason());
        return () => {};
    }
    const listener = () => target.abort(reason());
    from.addEventListener?.("abort", listener, { once: true });
    return () => from.removeEventListener?.("abort", listener);
};

export interface UseAxiosReturn<T, E> {
    response: Ref<T | undefined>;
    errorResponse: Ref<E | undefined>;
    /** Set when the request failed in a way `errorResponse` can't carry: no response, or a non-API body. */
    error: Ref<Error | undefined>;
    finished: Ref<boolean>;
    loading: Ref<boolean>;
    isFinished: Ref<boolean>;
    isLoading: Ref<boolean>;
    cancel: (message?: string) => void;
    canceled: Ref<boolean>;
    aborted: Ref<boolean>;
    abort: (message?: string) => void;
    /**
     * Sends the request (again). `config` is shallow-merged over the config `useAxios`
     * got. A request still in flight is cancelled first, `error` and `errorResponse` are
     * cleared, and `response` keeps its value until the new one arrives. Resolves once the
     * request settles; never rejects, as failures land in `error` / `errorResponse`.
     */
    execute: (config?: RawAxiosRequestConfig) => Promise<void>;
}

export interface UseAxiosOptions {
    /**
     * Abort the request when the component (or effect scope) that called `useAxios`
     * unmounts before it finishes. Defaults to `true`. Called outside a component, such
     * as in an event handler, there is nothing to unmount and this has no effect.
     */
    abortOnUnmount?: boolean;
    /**
     * Send the request as soon as `useAxios` is called. Defaults to `true`. With `false`,
     * nothing is sent until `execute()` is called.
     */
    immediate?: boolean;
}

/**
 * @typeParam T - The response body.
 * @typeParam E - The error body in `errorResponse`. Defaults to the `@qnx/response` error
 * body; pass your own for an API that sends something else.
 */
export function useAxios<T = any, E = ApiErrorResponseValue>(
    url: string,
    args: RawAxiosRequestConfig = {},
    options: UseAxiosOptions = {}
): UseAxiosReturn<T, E> {
    const instance: AxiosInstance = AxiosPlugin.getInstance();

    const response = ref<T>();
    const isFinished = ref(false);
    const isLoading = ref(false);
    const aborted = ref(false);
    const errorResponse = shallowRef<E>();
    const error = shallowRef<Error>();

    // The controller of the latest request. `abort()` goes through its signal. A `signal`
    // in the config aborts it too; a `cancelToken` in the config is passed on as is, and
    // axios honours both.
    let current: AbortController | undefined;

    const abort = (message?: string) => {
        if (!current || isFinished.value || !isLoading.value) return;

        current.abort(message);
        aborted.value = true;
        isLoading.value = false;
        isFinished.value = true;
    };

    const execute = (config: RawAxiosRequestConfig = {}): Promise<void> => {
        // A newer request replaces one still in flight, without marking it aborted.
        if (isLoading.value) current?.abort();

        const controller = new AbortController();
        current = controller;
        const merged = { ...args, ...config };
        const unlinkCallerSignal = followSignal(controller, merged.signal);

        aborted.value = false;
        isLoading.value = true;
        isFinished.value = false;
        errorResponse.value = undefined;
        error.value = undefined;

        // Only the latest request, while not aborted, may write state: one that settles
        // anyway (an async interceptor, or an adapter that ignores the signal) or that a
        // newer request replaced must not overwrite it.
        const isCurrent = () => current === controller && !controller.signal.aborted;

        return instance<T>(url, { ...merged, signal: controller.signal })
            .then((res) => {
                if (isCurrent()) response.value = res.data;
            })
            .catch(async (e: unknown) => {
                if (!isCurrent() || axios.isCancel(e)) return;
                const { getErrorResponse } = useErrorResponse();
                try {
                    const { eResponse } = await getErrorResponse<E>(e);
                    if (isCurrent()) errorResponse.value = eResponse.value;
                } catch (unhandled: unknown) {
                    // getErrorResponse throws when there is no response or no error body to
                    // keep. Nothing awaits this chain, so rethrowing would be an unhandled
                    // rejection.
                    if (isCurrent()) error.value = unhandled as Error;
                }
            })
            .finally(() => {
                unlinkCallerSignal();
                if (current !== controller) return;
                isLoading.value = false;
                isFinished.value = true;
            });
    };

    // A request whose component is gone has no one to show its result to. abort() does
    // nothing once the request has finished.
    if (options.abortOnUnmount !== false && getCurrentScope()) {
        onScopeDispose(() => abort());
    }

    if (options.immediate !== false) void execute();

    return {
        response,
        errorResponse,
        error,
        finished: isFinished,
        loading: isLoading,
        isFinished,
        isLoading,
        cancel: abort,
        canceled: aborted,
        aborted,
        abort,
        execute
    };
}
