import { captureAxiosInstance } from "./instance";

import { isRecord } from "../isRecord";

import type { AxiosInstance, GenericAbortSignal } from "axios";
import type { RequestConfig } from "./useAsyncAxios";

/**
 * The axios request config, plus the paging options.
 *
 * @typeParam T - A page's response body, which `getTotalCount` reads.
 */
export interface UseAsyncAxiosGeneratorOptions<T = unknown> extends RequestConfig {
    /**
     * Query params sent with every page, next to `page` and `page_size`. Not mutated.
     * Typed `object`, so a value typed with an `interface` fits.
     */
    params?: object;
    /**
     * Records per page, a positive number. Defaults to 10. Sent as the `page_size` query
     * param; override that through `params`.
     */
    pageSize?: number;
    /** 1-based page to start from, a whole number from 1. Defaults to 1. */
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

/** Reads `body.total`, then `body.data.total`. A numeric string counts; anything else is no total. */
const defaultGetTotalCount = (body: unknown): number | undefined => {
    if (!isRecord(body)) return undefined;
    const total = body.total ?? (isRecord(body.data) ? body.data.total : undefined);
    const count = typeof total === "string" && total.trim() !== "" ? Number(total) : total;
    return typeof count === "number" && !Number.isNaN(count) ? count : undefined;
};

/**
 * Whether a page has no records: its `data` (`@qnx/response` 1.0) or `data.data` is an
 * empty array. Any other shape is never counted as empty.
 */
const isEmptyPage = (response: unknown): boolean => {
    const data = isRecord(response) ? response.data : undefined;
    const items = Array.isArray(data) ? data : isRecord(data) ? data.data : undefined;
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
 * Pages are 1-based: the stop condition, `pageSize * page >= total`, counts the records up
 * to the end of `page`. Page 0, or a fraction or NaN, would never meet it on time.
 */
const checkPage = (page: number): number => {
    if (!Number.isInteger(page) || page < 1) {
        throw new RangeError(`page must be a whole number from 1, got ${String(page)}`);
    }
    return page;
};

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
 * Uses the instance the app provided when called where `inject()` works, such as in
 * `setup`, even if the pages are read later; otherwise the global one.
 *
 * @typeParam T - Shape of a single page response body.
 *
 * @example
 * ```ts
 * // Every page of { data: User[], total: number }, 50 at a time
 * for await (const page of useAsyncAxiosGenerator<UserPage>('/users', { pageSize: 50 })) {
 *   users.push(...page.data)
 * }
 *
 * // Or one page per click
 * const pages = useAsyncAxiosGenerator<UserPage>('/users')
 * const { value: page } = await pages.next()
 * ```
 */
export function useAsyncAxiosGenerator<T = unknown>(
    url: string,
    options: UseAsyncAxiosGeneratorOptions<T> = {}
): AsyncGenerator<T, void, number | undefined> {
    // Captured now: a generator's body only runs at the first .next(), usually after an
    // await, where inject() no longer works.
    return pages(url, options, captureAxiosInstance());
}

async function* pages<T>(
    url: string,
    options: UseAsyncAxiosGeneratorOptions<T>,
    axiosInstance: () => AxiosInstance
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
    let page = checkPage(firstPage);
    let dataFinished = false;

    while (!dataFinished) {
        let response: T;
        try {
            const res = await axiosInstance()<T>(url, {
                ...config,
                params: { page_size: pageSize, ...params, page }
            });
            response = res.data;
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

        page = nextPage === undefined ? page + 1 : checkPage(nextPage);
    }
}
