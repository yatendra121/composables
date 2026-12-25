import { getCurrentScope, onScopeDispose, ref, shallowRef, toValue, watch } from "vue";
import axios from "axios";
import { getAxiosInstance } from "./instance.js";
import { readErrorResponse } from "./readErrorResponse.js";
import type { MaybeRefOrGetter, Ref, ShallowRef } from "vue";
import type { AxiosRequestConfig, AxiosResponse } from "axios";
import type { ApiResponseValue } from "@qnx/client";

/** The axios request config, without `url` (the first argument) and `signal` (use `abort()`). */
export type UseAxiosConfig = Omit<AxiosRequestConfig, "url" | "signal">;

export interface UseAxiosOptions extends UseAxiosConfig {
    /**
     * Send the request right away and, when the URL is a ref or getter, again whenever it
     * changes. Defaults to `true`, for loading data. Set it to `false` for a request the user
     * starts, such as a save: nothing is sent until `execute()`.
     */
    immediate?: boolean;
}

export interface UseAxiosReturn<T = unknown, E = ApiResponseValue> {
    /**
     * The body of the latest successful response. Replaced, not mutated, by a new one, and
     * cleared while the URL is empty.
     */
    data: ShallowRef<T | undefined>;
    /**
     * The failed request's error, whatever the reason. If the server answered, it has the
     * `response`, as in `error.value?.response?.status === 404`. Cleared when the next request
     * is sent. An abort isn't a failure. It can hold the request's token and body, so don't log
     * it whole.
     */
    error: ShallowRef<(Error & { response?: AxiosResponse<unknown> }) | undefined>;
    /**
     * Set with `error` when there is a body to show the user, such as a 422's field errors: the
     * body of a 400, a 422 or a `@qnx/response` error (see `readErrorResponse`).
     */
    errorData: ShallowRef<E | undefined>;
    /** True while a request is in flight. */
    isLoading: Readonly<Ref<boolean>>;
    /**
     * Sends the request, with `config` merged over the options, and resolves with the body,
     * or `undefined` if it failed, was aborted, has no URL, or its component unmounted meanwhile
     * (an empty body is `""`). Never rejects. A request still in flight is aborted first.
     */
    execute: (config?: UseAxiosConfig) => Promise<T | undefined>;
    /** Aborts the request in flight. Unmounting the component does this too, unless it's a save. */
    abort: () => void;
}

/**
 * Sends a request and keeps its body, errors and loading state in refs. When its component
 * unmounts, a GET in flight is aborted. Any other request, such as a save, goes on to the
 * server, but `execute()` resolves with `undefined`, so a redirect after it doesn't run.
 *
 * @param url - The URL, or a ref or getter returning it, such as `` () => `/users/${props.id}` ``.
 *   While it's empty (`undefined`, `null`, `false`, `0` or `""`), nothing is sent, so
 *   `` () => props.id && `/users/${props.id}` `` waits for the id.
 * @typeParam T - The response body.
 * @typeParam E - The error body in `errorData`. Defaults to a `@qnx/response` body, with every
 *   field optional: a 400 or 422 from something else may have no `errorCode`.
 *
 * @example
 * ```ts
 * // Loads now, and again whenever props.id changes
 * const { data: user, isLoading } = useAxios<User>(() => `/users/${props.id}`)
 *
 * // Sent on submit; field errors from a 422 land in errorData
 * const form = reactive({ name: '' })
 * const { execute, errorData } = useAxios<User>('/users', { method: 'POST', immediate: false })
 * const save = () => execute({ data: form })
 * ```
 */
export function useAxios<T = unknown, E = ApiResponseValue>(
    url: MaybeRefOrGetter<string | false | 0 | null | undefined>,
    options: UseAxiosOptions = {}
): UseAxiosReturn<T, E> {
    const { immediate = true, ...config } = options;

    const data = shallowRef<T>();
    const errorData = shallowRef<E>();
    const error: UseAxiosReturn["error"] = shallowRef();
    const isLoading = ref(false);

    // The controller of the request in flight, if any. An aborted request never writes the refs.
    let controller: AbortController | undefined;
    // Whether that request is a save (anything but a GET), which unmounting must not abort.
    let isSave = false;
    // The signal of a save that was in flight when the component unmounted.
    let orphan: AbortSignal | undefined;

    const abort = () => {
        controller?.abort();
        isLoading.value = false;
    };

    const execute = async (overrides: UseAxiosConfig = {}): Promise<T | undefined> => {
        // Not abort(), which would turn isLoading off and on again between the two requests.
        controller?.abort();
        controller = new AbortController();
        const { signal } = controller;
        errorData.value = undefined;
        error.value = undefined;

        try {
            const currentUrl = toValue(url);
            isLoading.value = !!currentUrl;
            if (!currentUrl) {
                // What was loaded belongs to the old URL, such as a record no longer selected.
                data.value = undefined;
                return undefined;
            }
            const request = { ...config, ...overrides, signal };
            isSave = (request.method || "get").toLowerCase() !== "get";
            const response = await getAxiosInstance()<T>(currentUrl, request);
            // An orphan is saved, but the user has left the page: what the caller does with the
            // body, such as a redirect, mustn't happen any more.
            if (signal.aborted || signal === orphan) return undefined;
            data.value = response.data;
            return response.data;
        } catch (e) {
            if (signal.aborted || axios.isCancel(e)) return undefined;
            // An interceptor can reject with anything. String(e) could throw, and execute() never rejects.
            error.value =
                e instanceof Error ? e : new Error(typeof e === "string" ? e : "Request failed", { cause: e });
            try {
                errorData.value = readErrorResponse<E>(e).data;
            } catch {
                // No body to read, such as a 500 page or a network failure; `error` says so.
            }
            return undefined;
        } finally {
            if (!signal.aborted) {
                controller = undefined;
                isLoading.value = false;
            }
        }
    };

    // A getter that throws, such as one reading a user that hasn't loaded, reads as no URL here:
    // execute() puts the error in `error`. Thrown from the watcher, it would fail setup.
    const watchedUrl = () => {
        try {
            return toValue(url);
        } catch {
            return undefined;
        }
    };

    if (immediate) void execute();

    // Outside a component or effect scope there is nothing to unmount, and a watcher
    // would never be stopped.
    if (getCurrentScope()) {
        onScopeDispose(() => {
            if (isSave) orphan = controller?.signal;
            else abort();
        });
        if (immediate && typeof url !== "string") watch(watchedUrl, () => void execute());
    }

    return { data, error, errorData, isLoading, execute, abort };
}
