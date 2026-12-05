import { getCurrentScope, isRef, onScopeDispose, ref, shallowRef, toValue, watch } from "vue";
import axios from "axios";
import { captureAxiosInstance } from "./instance";
import { readErrorResponse } from "./errorResponse";
import { isServerRendering } from "./ssr";

import type { MaybeRefOrGetter, Ref, ShallowRef } from "vue";
import type { ApiErrorResponseValue } from "@qnx/client";
import type { GenericAbortSignal } from "axios";
import type { RequestConfig } from "./useAsyncAxios";

/**
 * Aborts `target` when `from` aborts, so a `signal` the caller passes keeps working next
 * to the library's own. Returns a function that removes the listener, so a long-lived
 * caller signal doesn't keep one for every finished request. (`AbortSignal.any` would do
 * this, but only takes a real `AbortSignal`, and Safari has it only from 17.4.)
 */
const followSignal = (target: AbortController, from?: GenericAbortSignal): (() => void) => {
    if (!from) return () => {};
    // GenericAbortSignal doesn't declare `reason`; a real AbortSignal has it.
    const reason = () => ("reason" in from ? from.reason : undefined);
    if (from.aborted) {
        target.abort(reason());
        return () => {};
    }
    const listener = () => target.abort(reason());
    from.addEventListener?.("abort", listener, { once: true });
    return () => from.removeEventListener?.("abort", listener);
};

/** `e` if it is an Error, else an Error carrying it as `message` and `cause`. */
const toError = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e), { cause: e }));

/**
 * @typeParam T - The response body.
 * @typeParam E - The error body in `errorData`. Defaults to the `@qnx/response` error body.
 */
export interface UseAxiosReturn<T = unknown, E = ApiErrorResponseValue> {
    /**
     * The response body of the latest successful request. A shallow ref: a new response
     * replaces the body, but changing a field inside it doesn't trigger updates. Assign
     * a new object (`data.value = { ...data.value, name }`) to change it.
     */
    data: ShallowRef<T | undefined>;
    /** The error body of a failed request; see `readErrorResponse` for which failures land here. */
    errorData: ShallowRef<E | undefined>;
    /** Set when the request failed in a way `errorData` can't carry: no response, or a non-API body. */
    error: ShallowRef<Error | undefined>;
    /** True while a request is in flight. Read-only: `useAxios` keeps it in step. */
    isLoading: Readonly<Ref<boolean>>;
    /** True once the latest request has settled or was aborted. Read-only. */
    isFinished: Readonly<Ref<boolean>>;
    /** True when `abort()` (or unmounting) stopped the latest request. Read-only. */
    isAborted: Readonly<Ref<boolean>>;
    /** Aborts the request in flight. Does nothing once it has finished. */
    abort: (message?: string) => void;
    /**
     * Sends the request (again) and resolves with the response body, or `undefined` if it
     * failed or was aborted. `config` is shallow-merged over the config `useAxios` got. A
     * request still in flight is cancelled first, `error` and `errorData` are cleared,
     * and `data` keeps its value until the new one arrives. Never rejects: failures land
     * in `error` / `errorData`.
     */
    execute: (config?: RequestConfig) => Promise<T | undefined>;
}

/** The axios request config, plus two options of `useAxios`'s own. */
export interface UseAxiosOptions extends RequestConfig {
    /**
     * Send the request as soon as `useAxios` is called and, when the URL is a ref or
     * getter and `useAxios` runs in a component (or effect scope), again whenever it
     * changes, until the component unmounts. Defaults to `true`. While Vue renders on the
     * server, nothing is sent and `isLoading` is `true`, matching the client's first
     * render; the client sends the request. With `false`, nothing is
     * sent until `execute()` is called, which reads the URL's current value.
     */
    immediate?: boolean;
    /**
     * Abort the request when the component (or effect scope) that called `useAxios`
     * unmounts before it finishes. Defaults to `true`. Called outside a component, such
     * as in an event handler, there is nothing to unmount and this has no effect.
     */
    abortOnUnmount?: boolean;
}

/**
 * Sends a request and keeps its state in refs.
 *
 * @param url - The URL, or a ref or getter returning it, such as
 * `` () => `/users/${id.value}` ``. Each request reads its current value.
 * @typeParam T - The response body.
 * @typeParam E - The error body in `errorData`. Defaults to the `@qnx/response` error
 * body; pass your own for an API that sends something else.
 *
 * @example
 * ```ts
 * // Loads now, and again whenever props.id changes
 * const { data: user, isLoading, error } = useAxios<User>(() => `/users/${props.id}`)
 *
 * // Sent when you call execute(); field errors from a 422 land in errorData
 * const { execute, errorData } = useAxios<User>('/users', { method: 'POST', immediate: false })
 * const user = await execute({ data: form }) // the body, or undefined if it failed
 * ```
 */
export function useAxios<T = unknown, E = ApiErrorResponseValue>(
    url: MaybeRefOrGetter<string>,
    options: UseAxiosOptions = {}
): UseAxiosReturn<T, E> {
    const { immediate = true, abortOnUnmount = true, ...config } = options;
    // The app's own instance, if it provided one: execute() often runs later, from an
    // event handler or a watcher, where inject() no longer works.
    const axiosInstance = captureAxiosInstance();

    // Shallow: a response body is replaced, not edited, and a deep ref would wrap every
    // object in it in a proxy, so `data.value` would no longer be the body `execute()`
    // resolves with.
    const data = shallowRef<T>();
    const isFinished = ref(false);
    const isLoading = ref(false);
    const isAborted = ref(false);
    const errorData = shallowRef<E>();
    const error = shallowRef<Error>();

    // The controller of the latest request. `abort()` goes through its signal. A `signal`
    // in the config aborts it too; a `cancelToken` in the config is passed on as is, and
    // axios honours both.
    let current: AbortController | undefined;

    const abort = (message?: string) => {
        if (!current || isFinished.value || !isLoading.value) return;

        current.abort(message);
        isAborted.value = true;
        isLoading.value = false;
        isFinished.value = true;
    };

    const execute = (overrides: RequestConfig = {}): Promise<T | undefined> => {
        // A newer request replaces one still in flight, without marking it aborted.
        if (isLoading.value) current?.abort();

        const controller = new AbortController();
        current = controller;
        const merged = { ...config, ...overrides };
        const unlinkCallerSignal = followSignal(controller, merged.signal);

        isAborted.value = false;
        isLoading.value = true;
        isFinished.value = false;
        errorData.value = undefined;
        error.value = undefined;

        // Only the latest request, while not aborted, may write state: one that settles
        // anyway (an async interceptor, or an adapter that ignores the signal) or that a
        // newer request replaced must not overwrite it.
        const isCurrent = () => current === controller && !controller.signal.aborted;

        // Read when sent, so a later setAxiosInstance() and the URL's current value apply.
        // Either can throw synchronously, such as a getter reading data that hasn't loaded
        // (`` () => `/users/${user.value.id}` ``); that becomes a failed request, so it
        // lands in `error` like any other instead of escaping `execute()` and `useAxios`.
        let request: Promise<{ data: T }>;
        let sent = true;
        try {
            request = axiosInstance()<T>(toValue(url), { ...merged, signal: controller.signal });
        } catch (e: unknown) {
            sent = false;
            request = Promise.reject(e);
        }

        return request
            .then((res) => {
                if (!isCurrent()) return undefined;
                data.value = res.data;
                return res.data;
            })
            .catch((e: unknown) => {
                if (current !== controller) return undefined;
                // Cancelled through the caller's `signal` or `cancelToken`, not abort():
                // still an abort.
                if (axios.isCancel(e)) {
                    isAborted.value = true;
                    return undefined;
                }
                if (controller.signal.aborted) return undefined;
                // Nothing was sent, so there is no response to read: keep the error as is.
                if (!sent) {
                    error.value = toError(e);
                    return undefined;
                }
                try {
                    errorData.value = readErrorResponse<E>(e).data;
                } catch (unhandled: unknown) {
                    // Thrown when there is no response or no error body to keep. Nothing awaits
                    // this chain, so rethrowing would be an unhandled rejection.
                    error.value = toError(unhandled);
                }
                return undefined;
            })
            .finally(() => {
                unlinkCallerSignal();
                if (current !== controller) return;
                // Covers a caller's `signal` aborting a request whose adapter settled anyway.
                if (controller.signal.aborted) isAborted.value = true;
                isLoading.value = false;
                isFinished.value = true;
            });
    };

    // A request whose component is gone has no one to show its result to. abort() does
    // nothing once the request has finished.
    if (abortOnUnmount && getCurrentScope()) {
        onScopeDispose(() => abort());
    }

    if (immediate && isServerRendering()) {
        // A server render doesn't wait for this request, so its body would be thrown away,
        // and a relative URL fails on the server. Render the loading state instead: it is
        // what the client renders first, so hydration matches, and the client sends it.
        isLoading.value = true;
    } else if (immediate) {
        void execute();
        // A ref or getter URL refetches when its value changes; the newer request
        // cancels the one in flight. A plain string can't change, so it needs no watcher.
        // Outside a component or effect scope nothing would ever stop the watcher, and
        // useAxios called from an event handler would add one per click, so there the
        // URL is only read when a request is sent.
        if ((isRef(url) || typeof url === "function") && getCurrentScope()) {
            // A getter that throws (data not loaded yet) reads as `undefined` here, so Vue
            // doesn't report it as a watcher error; execute() already put it in `error`.
            // It still tracks what it read, so it refetches once that data arrives.
            const currentUrl = () => {
                try {
                    return toValue(url);
                } catch {
                    return undefined;
                }
            };
            watch(currentUrl, () => void execute());
        }
    }

    return {
        data,
        errorData,
        error,
        isLoading,
        isFinished,
        isAborted,
        abort,
        execute
    };
}
