import { describe, test, expect, vi, beforeEach } from "vitest";
import axios from "axios";
import type { AxiosInstance, InternalAxiosRequestConfig } from "axios";
import { setAxiosInstance, onUnauthenticated, useAsyncAxiosGenerator } from "../";
import { quietConsole, recordingInstance, rejectingInstance } from "./helpers";
import type { RecordedCall } from "./helpers";

/** The URL a call would request: its url, plus its params as a query string. */
const sent = ({ url, config }: RecordedCall) =>
    `${url}?${new URLSearchParams(config.params as Record<string, string>)}`;

quietConsole();

describe("useAsyncAxiosGenerator", () => {
    // total = 25 records, page_size 10 => exactly 3 pages (10 + 10 + 5).
    beforeEach(() => {
        const { instance } = recordingInstance({ data: { total: 25 } });
        setAxiosInstance(instance);
        // Make sure 401s never escape via the shared handler.
        onUnauthenticated(() => {});
    });

    test("stops once the cumulative count reaches the total (no off-by-one)", async () => {
        const gen = useAsyncAxiosGenerator<{ data: { total: number } }>(
            "/users",
            { method: "GET", pageSize: 10, params: {} }
        );

        let pages = 0;
        for await (const _page of gen) pages++;

        expect(pages).toBe(3);
    });

    test("requests sequential pages and embeds the page in the query string", async () => {
        const { instance, calls } = recordingInstance({ data: { total: 25 } });
        setAxiosInstance(instance);

        const gen = useAsyncAxiosGenerator(
            "/users",
            { method: "GET", pageSize: 10, params: { search: "abc" } }
        );
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        for await (const _page of gen) {
            /* drain */
        }

        expect(calls.map(sent)).toEqual([
            "/users?page_size=10&search=abc&page=1",
            "/users?page_size=10&search=abc&page=2",
            "/users?page_size=10&search=abc&page=3"
        ]);
    });

    test("lets params override the page_size it sends", async () => {
        const { instance, calls } = recordingInstance({ data: { total: 1 } });
        setAxiosInstance(instance);

        const gen = useAsyncAxiosGenerator(
            "/users",
            { method: "GET", pageSize: 10, params: { page_size: 50 } }
        );
        await gen.next();

        expect(sent(calls[0])).toBe("/users?page_size=50&page=1");
    });

    test("sends params through axios, so they are encoded as in useAxios and useAsyncAxios", async () => {
        const { instance, calls } = recordingInstance({ data: { total: 1 } });
        setAxiosInstance(instance);

        await useAsyncAxiosGenerator("/users?active=1", { params: { filter: { status: 1 } } }).next();

        expect(calls[0].url).toBe("/users?active=1");
        expect(calls[0].config.params).toEqual({ page_size: 10, filter: { status: 1 }, page: 1 });
    });

    test("does not wait out the delay after the last page", async () => {
        const gen = useAsyncAxiosGenerator(
            "/users",
            { method: "GET", pageSize: 100, delay: 60_000 }
        );
        await gen.next();

        await expect(gen.next()).resolves.toEqual({ value: undefined, done: true });
    });

    test("does not mutate the caller's params object", async () => {
        const params = { search: "abc" };
        const gen = useAsyncAxiosGenerator(
            "/users",
            { method: "GET", pageSize: 10, params }
        );

        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        for await (const _page of gen) {
            /* drain */
        }

        expect(params).toEqual({ search: "abc" });
    });

    test("works without params (no crash)", async () => {
        const gen = useAsyncAxiosGenerator("/users", { method: "GET", pageSize: 10 });

        let pages = 0;
        for await (const _page of gen) pages++;

        expect(pages).toBe(3);
    });

    test("honours an explicit starting page", async () => {
        const { instance, calls } = recordingInstance({ data: { total: 25 } });
        setAxiosInstance(instance);

        const gen = useAsyncAxiosGenerator(
            "/users",
            { method: "GET", pageSize: 10, page: 3 }
        );
        // page 3 already satisfies 10 * 3 >= 25, so a single page is fetched.
        const first = await gen.next();
        const second = await gen.next();

        expect(first.done).toBe(false);
        expect(second.done).toBe(true);
        expect(calls).toHaveLength(1);
        expect(sent(calls[0])).toBe("/users?page_size=10&page=3");
    });

    test("lets the consumer drive the next page via .next(page)", async () => {
        const { instance, calls } = recordingInstance({ data: { total: 25 } });
        setAxiosInstance(instance);

        const gen = useAsyncAxiosGenerator(
            "/users",
            { method: "GET", pageSize: 10, params: {} }
        );

        await gen.next(); // fetch page 1
        await gen.next(5); // consumer jumps to page 5

        expect(sent(calls[0])).toBe("/users?page_size=10&page=1");
        expect(sent(calls[1])).toBe("/users?page_size=10&page=5");
    });

    test("reads a top-level total, as @qnx/response 1.0 sends it", async () => {
        const { instance, calls } = recordingInstance({ data: [{ id: 1 }], total: 25 });
        setAxiosInstance(instance);

        let pages = 0;
        for await (const _page of useAsyncAxiosGenerator("/users", { pageSize: 10 })) pages++;

        expect(pages).toBe(3);
        expect(calls).toHaveLength(3);
    });

    test("reads a numeric-string total", async () => {
        const { instance, calls } = recordingInstance({ data: [1], total: "25" });
        setAxiosInstance(instance);

        for await (const _page of useAsyncAxiosGenerator("/users")) {
            /* drain */
        }

        expect(calls).toHaveLength(3);
    });

    test("a total that isn't a number is no total: it stops at the first empty page", async () => {
        const calls = pagedInstance([
            { data: [1], total: { value: 1 } },
            { data: [], total: { value: 1 } }
        ]);

        for await (const _page of useAsyncAxiosGenerator("/users", { pageSize: 1 })) {
            /* drain */
        }

        expect(calls).toHaveLength(2);
    });

    /** Answers page N with `pages[N - 1]`, and an empty list after the last one. */
    function pagedInstance(pages: unknown[]) {
        const calls: string[] = [];
        const fn = vi.fn((url: string, config: RecordedCall["config"]) => {
            calls.push(sent({ url, config }));
            const page = Number((config.params as { page: number }).page);
            return Promise.resolve({ data: pages[page - 1] ?? { data: [] } });
        });
        setAxiosInstance(fn as unknown as AxiosInstance);
        return calls;
    }

    test.each([
        ["data", (items: number[]) => ({ data: items })],
        ["data.data", (items: number[]) => ({ data: { data: items } })]
    ])("without a total, stops after the first empty page (%s)", async (_shape, page) => {
        const calls = pagedInstance([page([1, 2]), page([3]), page([])]);

        const yielded: unknown[] = [];
        for await (const body of useAsyncAxiosGenerator("/users", { pageSize: 2 })) {
            yielded.push(body);
        }

        expect(calls).toHaveLength(3);
        expect(yielded.at(-1)).toEqual(page([]));
    });

    test("an empty first page is yielded, then it stops", async () => {
        const calls = pagedInstance([{ data: [], total: 0 }]);

        const pages: unknown[] = [];
        for await (const body of useAsyncAxiosGenerator("/users")) pages.push(body);

        expect(pages).toEqual([{ data: [], total: 0 }]);
        expect(calls).toHaveLength(1);
    });

    test("a response shape it doesn't know never counts as empty", async () => {
        let n = 0;
        setAxiosInstance(vi.fn(() => Promise.resolve({ data: { items: [] } })) as unknown as AxiosInstance);

        for await (const _body of useAsyncAxiosGenerator("/users")) if (++n === 3) break;

        expect(n).toBe(3);
    });

    test("pageSize sets the page size it sends", async () => {
        const calls = pagedInstance([{ data: [1] }]);

        await useAsyncAxiosGenerator("/users", { pageSize: 25 }).next();

        expect(calls[0]).toBe("/users?page_size=25&page=1");
    });


    test("the page size defaults to 10, with or without options", async () => {
        const calls = pagedInstance([{ data: [1] }]);

        await useAsyncAxiosGenerator("/users").next();
        await useAsyncAxiosGenerator("/users", { params: { q: "a" } }).next();

        expect(calls).toEqual(["/users?page_size=10&page=1", "/users?page_size=10&q=a&page=1"]);
    });

    test.each([0, -1, NaN])("rejects pageSize %s with a RangeError", async (size) => {
        await expect(useAsyncAxiosGenerator("/users", { pageSize: size }).next()).rejects.toThrow(
            RangeError
        );
    });

    test("supports a custom getTotalCount extractor", async () => {
        const { instance } = recordingInstance({ count: 30, items: [] });
        setAxiosInstance(instance);

        const gen = useAsyncAxiosGenerator<{ count: number }>(
            "/users",
            { method: "GET", pageSize: 10, params: {}, getTotalCount: (res) => res.count }
        );

        let pages = 0;
        for await (const _page of gen) pages++;

        expect(pages).toBe(3);
    });

    test("still completes when a delay between pages is configured", async () => {
        const gen = useAsyncAxiosGenerator(
            "/users",
            { method: "GET", pageSize: 10, params: {}, delay: 1 }
        );

        let pages = 0;
        for await (const _page of gen) pages++;

        expect(pages).toBe(3);
    });

    test("rethrows an Error from a failing request unchanged", async () => {
        setAxiosInstance(rejectingInstance(new Error("boom")));

        const gen = useAsyncAxiosGenerator("/users", { method: "GET", pageSize: 10 });

        await expect(gen.next()).rejects.toThrow("boom");
    });

    test("wraps a non-Error rejection in an Error", async () => {
        setAxiosInstance(rejectingInstance({ code: "ECONN" }));

        const gen = useAsyncAxiosGenerator("/users", { method: "GET", pageSize: 10 });

        await expect(gen.next()).rejects.toThrow("[object Object]");
    });

    test("keeps a non-Error rejection as the cause of the wrapping Error", async () => {
        const failure = { code: "ECONN" };
        setAxiosInstance(rejectingInstance(failure));

        const gen = useAsyncAxiosGenerator("/users", { method: "GET", pageSize: 10 });

        await expect(gen.next()).rejects.toMatchObject({ cause: failure });
    });

    test.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY])(
        "rejects pageSize %s instead of requesting pages forever",
        async (pageSize) => {
            const { instance, calls } = recordingInstance({ data: { total: 25 } });
            setAxiosInstance(instance);

            const gen = useAsyncAxiosGenerator("/users", { pageSize });

            await expect(gen.next()).rejects.toThrow(RangeError);
            expect(calls).toHaveLength(0);
        }
    );

    test("sends the axios config with params, but keeps the paging options out of it", async () => {
        const { instance, calls } = recordingInstance({ data: { total: 1 } });
        setAxiosInstance(instance);

        await useAsyncAxiosGenerator("/users", {
            headers: { a: "1" },
            params: { q: "a" },
            pageSize: 5,
            page: 2,
            delay: 1,
            getTotalCount: () => 1
        }).next();

        expect(calls[0].config).toEqual({
            headers: { a: "1" },
            params: { page_size: 5, q: "a", page: 2 }
        });
    });

    test("the request config is optional", async () => {
        const { calls, instance } = recordingInstance({ data: { total: 5 } });
        setAxiosInstance(instance);

        const pages = [];
        for await (const page of useAsyncAxiosGenerator("/users")) pages.push(page);

        expect(pages).toHaveLength(1);
        expect(sent(calls[0])).toBe("/users?page_size=10&page=1");
    });

    describe("lifecycle", () => {
        test("an abort during the delay ends it at once, and axios rejects the next page", async () => {
            vi.useFakeTimers();
            try {
                const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => ({
                    data: { data: [1], total: 100 },
                    status: 200,
                    statusText: "OK",
                    headers: {},
                    config
                }));
                setAxiosInstance(axios.create({ adapter }));
                const controller = new AbortController();
                const gen = useAsyncAxiosGenerator("/users", { delay: 60_000, signal: controller.signal });

                await gen.next();
                const second = gen.next();
                controller.abort();
                const outcome = await second.catch((e: unknown) => e);

                expect(axios.isCancel(outcome)).toBe(true);
                expect(adapter).toHaveBeenCalledTimes(1);
                expect(vi.getTimerCount()).toBe(0);
            } finally {
                vi.useRealTimers();
            }
        });

        test("removes its abort listener after every delay, so a long-lived signal doesn't collect them", async () => {
            const controller = new AbortController();
            const add = vi.spyOn(controller.signal, "addEventListener");
            const remove = vi.spyOn(controller.signal, "removeEventListener");

            for await (const _page of useAsyncAxiosGenerator("/users", { delay: 1, signal: controller.signal })) {
                /* 3 pages, 2 delays */
            }

            expect(add).toHaveBeenCalledTimes(2);
            expect(remove).toHaveBeenCalledTimes(2);
            expect(remove.mock.calls.map((c) => c[1])).toEqual(add.mock.calls.map((c) => c[1]));
        });

        test("breaking out of the loop sends no more requests and leaves no timer", async () => {
            vi.useFakeTimers();
            try {
                const { instance, calls } = recordingInstance({ data: { total: 100 } });
                setAxiosInstance(instance);

                for await (const _page of useAsyncAxiosGenerator("/users", { delay: 60_000 })) break;

                expect(calls).toHaveLength(1);
                expect(vi.getTimerCount()).toBe(0);
            } finally {
                vi.useRealTimers();
            }
        });
    });

    describe("consumer-visible timing and state", () => {
        test("creating it sends nothing; the first request goes out on the first next()", async () => {
            const { instance, calls } = recordingInstance({ data: { total: 25 } });
            setAxiosInstance(instance);

            const gen = useAsyncAxiosGenerator("/users");
            await Promise.resolve();
            expect(calls).toHaveLength(0);

            await gen.next();
            expect(calls).toHaveLength(1);
        });

        test("delay holds back each next page until it has passed", async () => {
            vi.useFakeTimers();
            try {
                const { instance, calls } = recordingInstance({ data: { total: 25 } });
                setAxiosInstance(instance);
                const gen = useAsyncAxiosGenerator("/users", { delay: 1000 });

                await gen.next();
                const second = gen.next();
                await vi.advanceTimersByTimeAsync(999);
                expect(calls).toHaveLength(1);

                await vi.advanceTimersByTimeAsync(1);
                await second;
                expect(calls).toHaveLength(2);
            } finally {
                vi.useRealTimers();
            }
        });

        test("a page that fails ends it: the next next() is done and sends nothing", async () => {
            let call = 0;
            const fn = vi.fn(() =>
                ++call === 2 ? Promise.reject(new Error("boom")) : Promise.resolve({ data: { data: { total: 100 } } })
            );
            setAxiosInstance(fn as unknown as AxiosInstance);
            const gen = useAsyncAxiosGenerator("/users");

            await gen.next();
            await expect(gen.next()).rejects.toThrow("boom");

            await expect(gen.next()).resolves.toEqual({ done: true, value: undefined });
            expect(fn).toHaveBeenCalledTimes(2);
        });

        test("return() stops it early: done, and no further requests", async () => {
            const { instance, calls } = recordingInstance({ data: { total: 100 } });
            setAxiosInstance(instance);
            const gen = useAsyncAxiosGenerator("/users");

            await gen.next();
            await expect(gen.return()).resolves.toEqual({ done: true, value: undefined });
            await expect(gen.next()).resolves.toEqual({ done: true, value: undefined });

            expect(calls).toHaveLength(1);
        });

        test("starting past the total yields that one page and stops", async () => {
            const { instance, calls } = recordingInstance({ data: [1], total: 25 });
            setAxiosInstance(instance);

            const pages = [];
            for await (const page of useAsyncAxiosGenerator("/users", { page: 5 })) pages.push(page);

            expect(pages).toHaveLength(1);
            expect((calls[0].config.params as { page: number }).page).toBe(5);
        });
    });

    describe("page validation", () => {
        test.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
            "rejects a starting page of %s before sending anything",
            async (page) => {
                const { instance, calls } = recordingInstance({ data: { total: 25 } });
                setAxiosInstance(instance);

                await expect(useAsyncAxiosGenerator("/users", { page }).next()).rejects.toThrow(RangeError);
                expect(calls).toHaveLength(0);
            }
        );

        test.each([0, -2, 2.5, Number.NaN])("rejects .next(%s)", async (page) => {
            const { instance, calls } = recordingInstance({ data: { total: 100 } });
            setAxiosInstance(instance);
            const gen = useAsyncAxiosGenerator("/users");
            await gen.next();

            await expect(gen.next(page)).rejects.toThrow(RangeError);
            expect(calls).toHaveLength(1);
        });

        test("with page 1 and a total of 3 at one per page, requests exactly 3 pages", async () => {
            const { instance, calls } = recordingInstance({ data: [1], total: 3 });
            setAxiosInstance(instance);

            for await (const _page of useAsyncAxiosGenerator("/users", { pageSize: 1 })) {
                /* drain */
            }

            expect(calls.map((c) => (c.config.params as { page: number }).page)).toEqual([1, 2, 3]);
        });
    });
});
