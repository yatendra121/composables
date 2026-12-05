import { useAsyncAxios } from "./useAsyncAxios";
import { objectToQueryString } from "../form";

import type { RawAxiosRequestConfig } from "axios";

/** The axios request config, plus the paging options. */
export interface UseAsyncAxiosGeneratorOptions<T> extends RawAxiosRequestConfig {
    /**
     * Query params added to every page request, next to `page` and `page_size`. Encoded
     * like `objectToQueryString` (`filter[status]=1`, `ids[0]=3`). Not mutated.
     */
    params?: Record<string, unknown>;
    /**
     * Records per page, a positive number. Defaults to 10. Sent as the `page_size` query
     * param; override that through `params`.
     */
    pageSize?: number;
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
    const separator = url.includes("?") ? "&" : "?";

    while (!dataFinished) {
        const query = { page_size: pageSize, ...params, page };

        let response: T;
        try {
            response = await useAsyncAxios<T>(
                `${url}${separator}${objectToQueryString(query)}`,
                config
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

        if (!dataFinished && delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));

        page = nextPage ?? page + 1;
    }
}
