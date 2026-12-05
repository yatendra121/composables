import { getCurrentScope, onScopeDispose, ref, shallowRef } from "vue";
import axios from "axios";
import { AxiosPlugin } from "./plugin";
import useErrorResponse from "./useErrorResponse";
import { objectToQueryString } from "../../core/form";

import type { Ref } from "vue";
import type { ApiErrorResponseValue } from "@qnx/client";
import type {
    AxiosInstance,
    Cancel,
    CancelToken,
    CancelTokenSource,
    GenericAbortSignal,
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
}

export interface UseAxiosOptions {
    /**
     * Abort the request when the component (or effect scope) that called `useAxios`
     * unmounts before it finishes. Defaults to `true`. Called outside a component, such
     * as in an event handler, there is nothing to unmount and this has no effect.
     */
    abortOnUnmount?: boolean;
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
    const isLoading = ref(true);
    const aborted = ref(false);
    const errorResponse = shallowRef<E>();
    const error = shallowRef<Error>();

    // `abort()` goes through this controller's signal. A `signal` in the config aborts it
    // too; a `cancelToken` in the config is passed on as is, and axios honours both.
    const controller = new AbortController();
    const unlinkCallerSignal = followSignal(controller, args.signal);
    const abort = (message?: string) => {
        if (isFinished.value || !isLoading.value) return;

        controller.abort(message);
        aborted.value = true;
        isLoading.value = false;
        isFinished.value = true;
    };

    // A request whose component is gone has no one to show its result to. abort() does
    // nothing once the request has finished.
    if (options.abortOnUnmount !== false && getCurrentScope()) {
        onScopeDispose(() => abort());
    }

    // Once aborted the state is final: a request that settles anyway (an async
    // interceptor, or an adapter that ignores the signal) must not overwrite it.
    instance<T>(url, { ...args, signal: controller.signal })
        .then((res) => {
            if (aborted.value) return;
            response.value = res.data;
        })
        .catch(async (e: unknown) => {
            if (aborted.value || axios.isCancel(e)) return;
            const { getErrorResponse } = useErrorResponse();
            try {
                const { eResponse } = await getErrorResponse<E>(e);
                errorResponse.value = eResponse.value;
            } catch (unhandled: unknown) {
                // getErrorResponse throws when there is no response or no error body to
                // keep. Nothing awaits this chain, so rethrowing would be an unhandled rejection.
                error.value = unhandled as Error;
            }
        })
        .finally(() => {
            unlinkCallerSignal();
            isLoading.value = false;
            isFinished.value = true;
        });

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
        abort
    };
}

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

export interface AsyncAxiosGeneratorOptions<T> {
    /** Extra query params merged into every request. Not mutated. */
    queryParams?: Record<string, unknown>;
    /**
     * Records per page, a positive number. Defaults to 10. Sent as the `page_size` query
     * param; override that through `queryParams`.
     */
    pageSize?: number;
    /** The same as `pageSize`, named after the query param. `pageSize` wins if both are set. */
    page_size?: number;
    /** 1-based page to start from. Defaults to 1. */
    page?: number;
    /** Delay in milliseconds between page requests. */
    delay?: number;
    /**
     * Extracts the total record count from a page response so the generator
     * knows when to stop. Defaults to reading `response.total` (a field the server
     * added with `setAdditional`, as in `@qnx/response` 1.0), then `response.data.total`.
     */
    getTotalCount?: (response: T) => number | undefined;
}

const defaultGetTotalCount = <T>(response: T): number | undefined => {
    const body = response as { total?: number; data?: { total?: number } } | null | undefined;
    return body?.total ?? body?.data?.total;
};

/**
 * Whether a page has no records: its `data` (`@qnx/response` 1.0) or `data.data` is an
 * empty array. Any other shape is never counted as empty.
 */
const isEmptyPage = (response: unknown): boolean => {
    const data = (response as { data?: unknown } | null | undefined)?.data;
    const items = Array.isArray(data) ? data : (data as { data?: unknown } | null | undefined)?.data;
    return Array.isArray(items) && items.length === 0;
};

/**
 * Async generator that walks a paginated endpoint page by page. Yields each
 * page response and accepts the next page number via `.next(page)`. Stops after a
 * page once the cumulative fetched count reaches the reported total, or the page
 * has no records.
 *
 * @typeParam T - Shape of a single page response body.
 */
export async function* useAsyncAxiosGenerator<T = unknown>(
    url: string,
    args: RawAxiosRequestConfig = {},
    option: AsyncAxiosGeneratorOptions<T> = {}
): AsyncGenerator<T, void, number | undefined> {
    const requestedSize = option.pageSize ?? option.page_size ?? 10;
    // With no positive page size the stop condition can never hold, so the
    // generator would request pages forever.
    const pageSize = Number(requestedSize);
    if (!Number.isFinite(pageSize) || pageSize <= 0) {
        throw new RangeError(`pageSize must be a positive number, got ${String(requestedSize)}`);
    }
    const getTotalCount = option.getTotalCount ?? defaultGetTotalCount;
    let page = option.page ?? 1;
    let dataFinished = false;
    const separator = url.includes("?") ? "&" : "?";

    while (!dataFinished) {
        const queryParams = { page_size: requestedSize, ...(option.queryParams ?? {}), page };

        let response: T;
        try {
            response = await useAsyncAxios<T>(
                `${url}${separator}${objectToQueryString(queryParams, "")}`,
                args
            );
        } catch (e: unknown) {
            throw e instanceof Error ? e : new Error(String(e), { cause: e });
        }

        const total = getTotalCount(response);
        // An empty page also ends it, so a list without a total doesn't page forever.
        if ((total !== undefined && pageSize * page >= total) || isEmptyPage(response)) {
            dataFinished = true;
        }

        const nextPage = yield response;

        if (!dataFinished && option.delay && option.delay > 0)
            await new Promise((resolve) => setTimeout(resolve, option.delay));

        page = nextPage ?? page + 1;
    }
}
