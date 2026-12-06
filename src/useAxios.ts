import { getCurrentScope, onScopeDispose, ref, shallowRef, toValue, watch } from "vue";
import axios from "axios";
import { getAxiosInstance } from "./instance";
import { readErrorResponse } from "./readErrorResponse";
import type { MaybeRefOrGetter, Ref, ShallowRef } from "vue";
import type { AxiosRequestConfig } from "axios";
import type { ApiErrorResponseValue } from "@qnx/client";

/** The axios request config, without `url` (the first argument) and `signal` (use `abort()`). */
export type UseAxiosConfig = Omit<AxiosRequestConfig, "url" | "signal">;

export interface UseAxiosOptions extends UseAxiosConfig {
    /**
     * Send the request right away and, when the URL is a ref or getter, again whenever it
     * changes. Defaults to `true`. With `false`, nothing is sent until `execute()`.
     */
    immediate?: boolean;
}

export interface UseAxiosReturn<T, E> {
    /** The body of the latest successful response. Replaced, not mutated, by a new one. */
    data: ShallowRef<T | undefined>;
    /** The error body of a 400, a 422 or a `@qnx/response` error (see `readErrorResponse`). */
    errorData: ShallowRef<E | undefined>;
    /** Any other failure, such as a 500 page or a network error. */
    error: ShallowRef<Error | undefined>;
    /** True while a request is in flight. */
    isLoading: Readonly<Ref<boolean>>;
    /**
     * Sends the request, with `config` merged over the options, and resolves with the body,
     * or `undefined` if it failed or was aborted. Never rejects. A request still in flight
     * is aborted first.
     */
    execute: (config?: UseAxiosConfig) => Promise<T | undefined>;
    /** Aborts the request in flight. Unmounting the component does this too. */
    abort: () => void;
}

/**
 * Sends a request and keeps its body, errors and loading state in refs. In a component,
 * the request in flight is aborted when it unmounts.
 *
 * @param url - The URL, or a ref or getter returning it, such as `` () => `/users/${props.id}` ``.
 * @typeParam T - The response body.
 * @typeParam E - The error body in `errorData`. Defaults to the `@qnx/response` error body.
 *
 * @example
 * ```ts
 * // Loads now, and again whenever props.id changes
 * const { data: user, isLoading } = useAxios<User>(() => `/users/${props.id}`)
 *
 * // Sent on submit; field errors from a 422 land in errorData
 * const { execute, errorData } = useAxios<User>('/users', { method: 'POST', immediate: false })
 * const save = () => execute({ data: form })
 * ```
 */
export function useAxios<T = unknown, E = ApiErrorResponseValue>(
    url: MaybeRefOrGetter<string>,
    options: UseAxiosOptions = {}
): UseAxiosReturn<T, E> {
    const { immediate = true, ...config } = options;

    const data = shallowRef<T>();
    const errorData = shallowRef<E>();
    const error = shallowRef<Error>();
    const isLoading = ref(false);

    // The controller of the request in flight; only that request may write the refs.
    let controller: AbortController | undefined;

    const abort = () => {
        controller?.abort();
        controller = undefined;
        isLoading.value = false;
    };

    const execute = async (overrides: UseAxiosConfig = {}): Promise<T | undefined> => {
        abort();
        const current = new AbortController();
        controller = current;
        isLoading.value = true;
        errorData.value = undefined;
        error.value = undefined;

        try {
            const response = await getAxiosInstance()<T>(toValue(url), {
                ...config,
                ...overrides,
                signal: current.signal
            });
            if (controller !== current) return undefined;
            data.value = response.data;
            return response.data;
        } catch (e: unknown) {
            if (controller !== current || axios.isCancel(e)) return undefined;
            try {
                errorData.value = readErrorResponse<E>(e).data;
            } catch {
                error.value = e instanceof Error ? e : new Error(String(e), { cause: e });
            }
            return undefined;
        } finally {
            if (controller === current) {
                controller = undefined;
                isLoading.value = false;
            }
        }
    };

    if (immediate) void execute();

    // Outside a component or effect scope there is nothing to unmount, and a watcher
    // would never be stopped.
    if (getCurrentScope()) {
        onScopeDispose(abort);
        if (immediate && typeof url !== "string") watch(() => toValue(url), () => void execute());
    }

    return { data, errorData, error, isLoading, execute, abort };
}
