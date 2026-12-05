import { ref, shallowRef } from "vue";
import axios from "axios";
import { AxiosPlugin } from "./plugin";
import useErrorResponse from "./useErrorResponse";
import { objectToQueryString } from "../../core/form";

import type { Ref } from "vue";
import type {
    AxiosError,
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

export function useAxios<T = any, E = any>(
    url: string,
    args: RawAxiosRequestConfig = {}
): UseAxiosReturn<T, E> {
    const instance: AxiosInstance = AxiosPlugin.getInstance();

    const response = ref<T>();
    const isFinished = ref(false);
    const isLoading = ref(true);
    const aborted = ref(false);
    const errorResponse = shallowRef<E>();
    const error = shallowRef<Error>();

    const cancelToken: CancelTokenSource = axios.CancelToken.source();
    const unlinkCallerToken = followCancelToken(cancelToken, args.cancelToken);
    const abort = (message?: string) => {
        if (isFinished.value || !isLoading.value) return;

        cancelToken.cancel(message);
        aborted.value = true;
        isLoading.value = false;
        isFinished.value = true;
    };

    // Once aborted the state is final: a request that settles anyway (an async
    // interceptor, or an adapter that ignores the cancel token) must not overwrite it.
    instance<T>(url, { ...args, cancelToken: cancelToken.token })
        .then((res) => {
            if (aborted.value) return;
            response.value = res.data;
        })
        .catch(async (e: unknown) => {
            if (aborted.value || axios.isCancel(e)) return;
            const { getErrorResponse } = useErrorResponse();
            try {
                const { eResponse } = await getErrorResponse<E>(e as AxiosError<E>);
                errorResponse.value = eResponse.value;
            } catch (unhandled: unknown) {
                // getErrorResponse throws for anything but 400/401/422. Nothing awaits
                // this chain, so rethrowing would be an unhandled rejection.
                error.value = unhandled as Error;
            }
        })
        .finally(() => {
            unlinkCallerToken();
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

export async function useAsyncAxios<T = unknown>(
    url: string,
    args: RawAxiosRequestConfig = {},
    option: { cancelToken?: CancelTokenSource } = {}
): Promise<T> {
    const instance: AxiosInstance = AxiosPlugin.getInstance();

    // A `cancelToken` in the config and `option.cancelToken` both cancel the request.
    // A single token is passed through as is; two are linked to one for the request.
    const callerToken = args.cancelToken;
    const optionToken = option.cancelToken?.token;
    let cancelToken = optionToken ?? callerToken ?? axios.CancelToken.source().token;
    let unlink: Array<() => void> = [];
    if (callerToken && optionToken) {
        const request = axios.CancelToken.source();
        unlink = [followCancelToken(request, callerToken), followCancelToken(request, optionToken)];
        cancelToken = request.token;
    }

    try {
        const res = await instance<T>(url, { ...args, cancelToken });
        return res.data;
    } finally {
        unlink.forEach((remove) => remove());
    }
}

export interface AsyncAxiosGeneratorOptions<T> {
    /** Extra query params merged into every request. Not mutated. */
    queryParams?: Record<string, unknown>;
    /** Records per page, a positive number. Sent as `page_size`; override via `queryParams`. */
    page_size: number;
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
 * Async generator that walks a paginated endpoint page by page. Yields each
 * page response and accepts the next page number via `.next(page)`. Stops once
 * the cumulative fetched count reaches the reported total.
 *
 * @typeParam T - Shape of a single page response body.
 */
export async function* useAsyncAxiosGenerator<T = unknown>(
    url: string,
    args: RawAxiosRequestConfig = {},
    option: AsyncAxiosGeneratorOptions<T> = { page_size: 10 }
): AsyncGenerator<T, void, number | undefined> {
    // With no positive page size the stop condition can never hold, so the
    // generator would request pages forever.
    const pageSize = Number(option.page_size);
    if (!Number.isFinite(pageSize) || pageSize <= 0) {
        throw new RangeError(`page_size must be a positive number, got ${String(option.page_size)}`);
    }
    const getTotalCount = option.getTotalCount ?? defaultGetTotalCount;
    let page = option.page ?? 1;
    let dataFinished = false;
    const separator = url.includes("?") ? "&" : "?";

    while (!dataFinished) {
        const queryParams = { page_size: option.page_size, ...(option.queryParams ?? {}), page };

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
        if (total !== undefined && pageSize * page >= total) {
            dataFinished = true;
        }

        const nextPage = yield response;

        if (!dataFinished && option.delay && option.delay > 0)
            await new Promise((resolve) => setTimeout(resolve, option.delay));

        page = nextPage ?? page + 1;
    }
}
