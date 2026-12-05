import { useAsyncAxios } from "./useAsyncAxios";

import type { GenericAbortSignal, RawAxiosRequestConfig } from "axios";

/** The axios request config, plus the paging options. */
export interface UseAsyncAxiosGeneratorOptions<T> extends RawAxiosRequestConfig {
    /** Query params sent with every page, next to `page` and `page_size`. Not mutated. */
    params?: Record<string, unknown>;
    /**
     * Records per page, a positive number. Defaults to 10. Sent as the `page_size` query
     * param; override that through `params`.
     */
    pageSize?: number;
    /** 1-based page to start from. Defaults to 1. */
    page?: number;
    /** Delay in milliseconds between page requests. Cut short when `signal` aborts. */
    delay?: number;
    /**
     * Extracts the total record count from a page response so the generator
     * knows when to stop. Defaults to reading `response.total` (a field the server
     * added with `setAdditional`, as in `@qnx/response` 1.0), then `response.data.total`.
     */
    getTotalCount?: (body: T) => number | undefined;
}

const defaultGetTotalCount = <T>(body: T): number | undefined => {
    const page = body as { total?: number; data?: { total?: number } } | null | undefined;
    return page?.total ?? page?.data?.total;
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
 * Waits `ms`, or less if `signal` aborts first. Either way the timer and the listener are
 * removed, so a long-lived signal doesn't collect one listener per page.
 */
const sleep = (ms: number, signal?: GenericAbortSignal | null): Promise<void> =>
    new Promise((resolve) => {
        if (signal?.aborted) return resolve();
        const done = () => {
            clearTimeout(timer);
            signal?.removeEventListener?.("abort", done);
            resolve();
        };
        const timer = setTimeout(done, ms);
        signal?.addEventListener?.("abort", done, { once: true });
    });

/**
 * Async generator that walks a paginated endpoint page by page. Yields each
 * page response and accepts the next page number via `.next(page)`. Stops after a
 * page once the cumulative fetched count reaches the reported total, or the page
 * has no records.
 *
 * It isn't tied to a component: to stop it when one unmounts, pass a `signal` and abort it
 * in `onUnmounted`. The request in flight, or the next one after `delay`, then rejects
 * with axios's `CanceledError`.
 *
 * @typeParam T - Shape of a single page response body.
 */
export async function* useAsyncAxiosGenerator<T = unknown>(
    url: string,
    options: UseAsyncAxiosGeneratorOptions<T> = {}
): AsyncGenerator<T, void, number | undefined> {
    const {
        params,
        pageSize = 10,
        page: firstPage = 1,
        delay = 0,
        getTotalCount = defaultGetTotalCount,
        ...config
    } = options;
    // With no positive page size the stop condition can never hold, so the
    // generator would request pages forever.
    if (!(pageSize > 0) || !Number.isFinite(pageSize)) {
        throw new RangeError(`pageSize must be a positive number, got ${String(pageSize)}`);
    }
    let page = firstPage;
    let dataFinished = false;

    while (!dataFinished) {
        let response: T;
        try {
            response = await useAsyncAxios<T>(url, {
                ...config,
                params: { page_size: pageSize, ...params, page }
            });
        } catch (e: unknown) {
            throw e instanceof Error ? e : new Error(String(e), { cause: e });
        }

        const total = getTotalCount(response);
        // An empty page also ends it, so a list without a total doesn't page forever.
        if ((total !== undefined && pageSize * page >= total) || isEmptyPage(response)) {
            dataFinished = true;
        }

        const nextPage = yield response;

        // An aborted signal cuts the delay short; axios then rejects the next request.
        if (!dataFinished && delay > 0) await sleep(delay, config.signal);

        page = nextPage ?? page + 1;
    }
}
