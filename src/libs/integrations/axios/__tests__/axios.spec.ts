import { describe, test, expect, expectTypeOf, vi, beforeEach, afterEach } from "vitest";
import axios from "axios";
import { createApp, effectScope, h } from "vue";
import type { ApiErrorResponseValue } from "@qnx/client";
import type { AxiosInstance } from "axios";
import {
    setAxiosInstance,
    useAxios,
    useAsyncAxios,
    useAsyncAxiosGenerator,
    setHandleUnauthenticated
} from "../";

/** Flush pending microtasks/timers so promise chains settle. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

interface RecordedCall {
    url: string;
    config: { cancelToken?: unknown; signal?: AbortSignal; [key: string]: unknown };
}

/**
 * Fake axios instance that resolves every request with `{ data: body }` and
 * records the url/config it was called with.
 */
function recordingInstance(body: unknown) {
    const calls: RecordedCall[] = [];
    const fn = vi.fn((url: string, config: RecordedCall["config"]) => {
        calls.push({ url, config });
        return Promise.resolve({ data: body });
    });
    return { instance: fn as unknown as AxiosInstance, calls };
}

/** Fake axios instance that rejects every request with `err`. */
function rejectingInstance(err: unknown) {
    const fn = vi.fn(() => Promise.reject(err));
    return fn as unknown as AxiosInstance;
}

beforeEach(() => {
    // useErrorResponse logs through console; keep test output clean.
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("useAxios", () => {
    test("starts loading, then populates response and finishes on success", async () => {
        const { instance } = recordingInstance({ id: 1 });
        setAxiosInstance(instance);

        const { response, isLoading, isFinished } = useAxios<{ id: number }>("/x", {
            method: "GET"
        });

        expect(isLoading.value).toBe(true);
        expect(isFinished.value).toBe(false);
        expect(response.value).toBeUndefined();

        await flush();

        expect(response.value).toEqual({ id: 1 });
        expect(isLoading.value).toBe(false);
        expect(isFinished.value).toBe(true);
    });

    test("merges the request config and injects an abort signal", async () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);

        useAxios("/users", { method: "POST", data: { a: 1 } });
        await flush();

        expect(calls).toHaveLength(1);
        expect(calls[0].url).toBe("/users");
        expect(calls[0].config.method).toBe("POST");
        expect(calls[0].config.data).toEqual({ a: 1 });
        expect(calls[0].config.signal).toBeInstanceOf(AbortSignal);
        expect(calls[0].config.cancelToken).toBeUndefined();
    });

    test("abort() aborts the request's signal with the message as reason", () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);

        const { abort } = useAxios("/x");
        abort("leaving");

        expect(calls[0].config.signal?.aborted).toBe(true);
        expect(calls[0].config.signal?.reason).toBe("leaving");
    });

    test("abort() marks the request aborted AND finished", () => {
        // Never-resolving request so abort() is what completes the lifecycle.
        const fn = vi.fn(() => new Promise(() => {}));
        setAxiosInstance(fn as unknown as AxiosInstance);

        const { aborted, isLoading, isFinished, abort } = useAxios("/x", { method: "GET" });

        abort();

        expect(aborted.value).toBe(true);
        expect(isLoading.value).toBe(false);
        // Regression guard: abort previously left isFinished=false.
        expect(isFinished.value).toBe(true);
    });

    test("abort() is a no-op once the request has finished", async () => {
        const { instance } = recordingInstance({ id: 1 });
        setAxiosInstance(instance);

        const { aborted, isFinished, abort } = useAxios("/x", { method: "GET" });
        await flush();
        expect(isFinished.value).toBe(true);

        abort();

        expect(aborted.value).toBe(false);
        expect(isFinished.value).toBe(true);
    });

    test("exposes the parsed error body via the `errorResponse` ref", async () => {
        const axiosError = {
            isAxiosError: true,
            message: "Unprocessable",
            response: { status: 422, statusText: "Unprocessable", data: { error: "bad" } }
        };
        setAxiosInstance(rejectingInstance(axiosError));

        const { response, errorResponse, isFinished } = useAxios<unknown, { error: string }>(
            "/x",
            { method: "GET" }
        );

        await flush();
        await flush();

        expect(errorResponse.value).toEqual({ error: "bad" });
        expect(response.value).toBeUndefined();
        expect(isFinished.value).toBe(true);
    });

    test("exposes a @qnx/response error body of any status via `errorResponse`", async () => {
        const body = { errorCode: "conflict", error: "Email is taken.", errors: { email: ["Email is taken."] } };
        setAxiosInstance(
            rejectingInstance({ message: "Conflict", response: { status: 409, data: body } })
        );

        const { error, errorResponse } = useAxios("/x");
        await flush();
        await flush();

        expect(errorResponse.value).toEqual(body);
        expect(error.value).toBeUndefined();
    });

    test("types errorResponse as a @qnx/response error body by default", () => {
        setAxiosInstance(rejectingInstance({ message: "x" }));

        const { errorResponse } = useAxios("/x");
        const custom = useAxios<unknown, { detail: string }>("/x");

        expectTypeOf(errorResponse.value).toEqualTypeOf<ApiErrorResponseValue | undefined>();
        expectTypeOf(custom.errorResponse.value).toEqualTypeOf<{ detail: string } | undefined>();
    });

    test.each([
        ["a 500", { message: "boom", response: { status: 500 } }],
        ["a network failure", { message: "boom" }]
    ])("exposes %s via `error` without an unhandled rejection", async (_label, failure) => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const unhandled = vi.fn();
        process.on("unhandledRejection", unhandled);
        setAxiosInstance(vi.fn(() => Promise.reject(failure)) as unknown as AxiosInstance);

        const { error, errorResponse, isFinished } = useAxios("/users", { method: "GET" });
        await flush();
        await flush();
        process.off("unhandledRejection", unhandled);

        expect(unhandled).not.toHaveBeenCalled();
        expect(error.value?.message).toBe("boom");
        expect(error.value?.cause).toBe(failure);
        expect(errorResponse.value).toBeUndefined();
        expect(isFinished.value).toBe(true);
    });

    test("a response that settles after abort() does not overwrite the aborted state", async () => {
        let settle!: (value: { data: unknown }) => void;
        setAxiosInstance(
            vi.fn(() => new Promise((resolve) => (settle = resolve))) as unknown as AxiosInstance
        );

        const { response, aborted, abort } = useAxios("/x", { method: "GET" });
        // The response is already on its way when abort() runs.
        settle({ data: { id: 1 } });
        abort();
        await flush();

        expect(aborted.value).toBe(true);
        expect(response.value).toBeUndefined();
    });

    test("a failure that settles after abort() leaves error and errorResponse empty", async () => {
        let fail!: (reason: unknown) => void;
        setAxiosInstance(
            vi.fn(() => new Promise((_resolve, reject) => (fail = reject))) as unknown as AxiosInstance
        );

        const { error, errorResponse, abort } = useAxios("/x", { method: "GET" });
        fail({ message: "boom", response: { status: 500 } });
        abort();
        await flush();
        await flush();

        expect(error.value).toBeUndefined();
        expect(errorResponse.value).toBeUndefined();
    });

    test("captures a non-AxiosError rejection in `error`", async () => {
        setAxiosInstance(rejectingInstance("interceptor said no"));

        const { error, isFinished } = useAxios("/x", { method: "GET" });
        await flush();
        await flush();

        expect(error.value?.message).toBe("interceptor said no");
        expect(error.value?.cause).toBe("interceptor said no");
        expect(isFinished.value).toBe(true);
    });

    test("the request config is optional", async () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);

        const { response } = useAxios("/x");
        await flush();

        expect(response.value).toEqual({ ok: true });
        expect(calls[0].config.signal).toBeInstanceOf(AbortSignal);
    });

    test("ignores cancellation errors (leaves errorResponse empty)", async () => {
        // axios.isCancel() keys off __CANCEL__.
        setAxiosInstance(rejectingInstance({ __CANCEL__: true, message: "canceled" }));

        const { errorResponse, isFinished } = useAxios("/x", { method: "GET" });

        await flush();

        expect(errorResponse.value).toBeUndefined();
        expect(isFinished.value).toBe(true);
    });

    test("passes a cancelToken in the config on as is, next to its own signal", () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);
        const caller = axios.CancelToken.source();

        const { abort } = useAxios("/x", { cancelToken: caller.token });
        abort("mine");

        expect(calls[0].config.cancelToken).toBe(caller.token);
        expect(calls[0].config.signal?.aborted).toBe(true);
        expect(caller.token.reason).toBeUndefined();
    });

    test("a signal in the config aborts the request's signal", () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);
        const caller = new AbortController();

        useAxios("/x", { signal: caller.signal });
        caller.abort("stop");

        expect(calls[0].config.signal).not.toBe(caller.signal);
        expect(calls[0].config.signal?.aborted).toBe(true);
        expect(calls[0].config.signal?.reason).toBe("stop");
    });

    test("an already aborted signal in the config aborts the request at once", () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);
        const caller = new AbortController();
        caller.abort("early");

        useAxios("/x", { signal: caller.signal });

        expect(calls[0].config.signal?.reason).toBe("early");
    });

    test("abort() leaves the caller's signal alone", () => {
        const { instance } = recordingInstance({ ok: true });
        setAxiosInstance(instance);
        const caller = new AbortController();

        const { abort } = useAxios("/x", { signal: caller.signal });
        abort();

        expect(caller.signal.aborted).toBe(false);
    });

    test("stops listening to the caller's signal once the request settles", async () => {
        const { instance } = recordingInstance({ ok: true });
        setAxiosInstance(instance);
        const caller = new AbortController();
        const remove = vi.spyOn(caller.signal, "removeEventListener");

        useAxios("/x", { signal: caller.signal });
        await flush();

        expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
    });

    test("a request aborted through the signal ends without error", async () => {
        // Rejects the way axios does once the signal aborts.
        setAxiosInstance(
            vi.fn(
                (_url: string, config: { signal: AbortSignal }) =>
                    new Promise((_resolve, reject) =>
                        config.signal.addEventListener("abort", () =>
                            reject(new axios.CanceledError())
                        )
                    )
            ) as unknown as AxiosInstance
        );

        const { abort, error, errorResponse, isFinished } = useAxios("/x");
        abort();
        await flush();

        expect(error.value).toBeUndefined();
        expect(errorResponse.value).toBeUndefined();
        expect(isFinished.value).toBe(true);
    });

    test("exposes alias refs/methods that share identity with their canonical pair", () => {
        const { instance } = recordingInstance({});
        setAxiosInstance(instance);

        const r = useAxios("/x", { method: "GET" });

        expect(r.loading).toBe(r.isLoading);
        expect(r.finished).toBe(r.isFinished);
        expect(r.canceled).toBe(r.aborted);
        expect(r.cancel).toBe(r.abort);
    });
});

describe("useAxios abortOnUnmount", () => {
    /** A request that never settles on its own, recording its config. */
    function pendingInstance() {
        const calls: RecordedCall[] = [];
        const fn = vi.fn((url: string, config: RecordedCall["config"]) => {
            calls.push({ url, config });
            return new Promise(() => {});
        });
        setAxiosInstance(fn as unknown as AxiosInstance);
        return calls;
    }

    test("aborts a pending request when its component unmounts", () => {
        const calls = pendingInstance();
        let state!: ReturnType<typeof useAxios>;
        const app = createApp({
            setup() {
                state = useAxios("/x");
                return () => h("div");
            }
        });
        app.mount(document.createElement("div"));

        expect(state.aborted.value).toBe(false);
        app.unmount();

        expect(state.aborted.value).toBe(true);
        expect(state.isFinished.value).toBe(true);
        expect(calls[0].config.signal?.aborted).toBe(true);
    });

    test("aborts when an effect scope it ran in is stopped", () => {
        const calls = pendingInstance();
        const scope = effectScope();
        const state = scope.run(() => useAxios("/x"))!;

        scope.stop();

        expect(state.aborted.value).toBe(true);
        expect(calls[0].config.signal?.aborted).toBe(true);
    });

    test("abortOnUnmount: false keeps the request going", () => {
        const calls = pendingInstance();
        const scope = effectScope();
        const state = scope.run(() => useAxios("/x", {}, { abortOnUnmount: false }))!;

        scope.stop();

        expect(state.aborted.value).toBe(false);
        expect(calls[0].config.signal?.aborted).toBe(false);
    });

    test("leaves a request that already finished alone", async () => {
        const { instance } = recordingInstance({ ok: true });
        setAxiosInstance(instance);
        const scope = effectScope();
        const state = scope.run(() => useAxios("/x"))!;
        await flush();

        scope.stop();

        expect(state.aborted.value).toBe(false);
        expect(state.response.value).toEqual({ ok: true });
    });

    test("outside a component it neither warns nor aborts", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const calls = pendingInstance();

        const state = useAxios("/x");

        expect(warn).not.toHaveBeenCalled();
        expect(state.aborted.value).toBe(false);
        expect(calls[0].config.signal?.aborted).toBe(false);
    });
});

describe("useAxios immediate and execute()", () => {
    /** Each request waits until the test settles it. */
    function deferredInstance() {
        const requests: Array<{
            url: string;
            config: RecordedCall["config"];
            resolve: (data: unknown) => void;
            reject: (error: unknown) => void;
        }> = [];
        const fn = vi.fn(
            (url: string, config: RecordedCall["config"]) =>
                new Promise((resolve, reject) =>
                    requests.push({ url, config, resolve: (data) => resolve({ data }), reject })
                )
        );
        setAxiosInstance(fn as unknown as AxiosInstance);
        return requests;
    }

    test("immediate: false sends nothing until execute()", async () => {
        const requests = deferredInstance();

        const { execute, isLoading, isFinished, response } = useAxios("/x", {}, { immediate: false });

        expect(requests).toHaveLength(0);
        expect(isLoading.value).toBe(false);
        expect(isFinished.value).toBe(false);

        const done = execute();
        expect(isLoading.value).toBe(true);
        requests[0].resolve({ id: 1 });
        await done;

        expect(response.value).toEqual({ id: 1 });
        expect(isLoading.value).toBe(false);
        expect(isFinished.value).toBe(true);
    });

    test("execute() refetches, keeping the old response until the new one arrives", async () => {
        const requests = deferredInstance();
        const { execute, response, isFinished } = useAxios("/x");
        requests[0].resolve("first");
        await flush();

        const done = execute();

        expect(response.value).toBe("first");
        expect(isFinished.value).toBe(false);
        requests[1].resolve("second");
        await done;
        expect(response.value).toBe("second");
    });

    test("execute(config) is shallow-merged over the config useAxios got", async () => {
        const requests = deferredInstance();
        const { execute } = useAxios("/x", { method: "POST", headers: { a: "1" } }, { immediate: false });

        void execute({ data: { name: "Jo" } });

        expect(requests[0].config.method).toBe("POST");
        expect(requests[0].config.headers).toEqual({ a: "1" });
        expect(requests[0].config.data).toEqual({ name: "Jo" });
    });

    test("a new execute() cancels the one in flight, whose late result is ignored", async () => {
        const requests = deferredInstance();
        const { execute, response, aborted, isLoading } = useAxios("/x");

        void execute();

        expect(requests[0].config.signal?.aborted).toBe(true);
        expect(aborted.value).toBe(false);
        expect(isLoading.value).toBe(true);

        requests[0].resolve("stale");
        await flush();
        expect(response.value).toBeUndefined();
        expect(isLoading.value).toBe(true);

        requests[1].resolve("fresh");
        await flush();
        expect(response.value).toBe("fresh");
        expect(isLoading.value).toBe(false);
    });

    test("a replaced request's failure doesn't set error", async () => {
        const requests = deferredInstance();
        const { execute, error, errorResponse } = useAxios("/x");
        void execute();

        requests[0].reject({ message: "boom", response: { status: 500 } });
        await flush();
        await flush();

        expect(error.value).toBeUndefined();
        expect(errorResponse.value).toBeUndefined();
    });

    test("execute() clears error and errorResponse from the last request", async () => {
        const requests = deferredInstance();
        const { execute, error } = useAxios("/x");
        requests[0].reject({ message: "boom" });
        await flush();
        await flush();
        expect(error.value?.message).toBe("boom");

        void execute();

        expect(error.value).toBeUndefined();
    });

    test("its promise resolves, not rejects, when the request fails", async () => {
        const requests = deferredInstance();
        const { execute, error } = useAxios("/x", {}, { immediate: false });

        const done = execute();
        requests[0].reject({ message: "boom" });

        await expect(done).resolves.toBeUndefined();
        expect(error.value?.message).toBe("boom");
    });

    test("abort() before anything was sent does nothing", () => {
        deferredInstance();
        const { abort, aborted, isFinished } = useAxios("/x", {}, { immediate: false });

        abort();

        expect(aborted.value).toBe(false);
        expect(isFinished.value).toBe(false);
    });

    test("abort() aborts the request execute() sent", () => {
        const requests = deferredInstance();
        const { execute, abort, aborted } = useAxios("/x", {}, { immediate: false });
        void execute();

        abort();

        expect(requests[0].config.signal?.aborted).toBe(true);
        expect(aborted.value).toBe(true);
    });

    test("unmounting aborts a request execute() sent", () => {
        const requests = deferredInstance();
        const scope = effectScope();
        const state = scope.run(() => useAxios("/x", {}, { immediate: false }))!;
        void state.execute();

        scope.stop();

        expect(requests[0].config.signal?.aborted).toBe(true);
        expect(state.aborted.value).toBe(true);
    });
});

describe("useAsyncAxios", () => {
    test("resolves with the response body", async () => {
        const { instance } = recordingInstance({ ok: true });
        setAxiosInstance(instance);

        await expect(useAsyncAxios("/x", { method: "GET" })).resolves.toEqual({ ok: true });
    });

    test("rejects with the original axios error", async () => {
        const err = { isAxiosError: true, message: "boom" };
        setAxiosInstance(rejectingInstance(err));

        await expect(useAsyncAxios("/x", { method: "GET" })).rejects.toBe(err);
    });

    test("passes a provided cancel token through to the request config", async () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);
        const source = axios.CancelToken.source();

        await useAsyncAxios("/x", { method: "GET" }, { cancelToken: source });

        expect(calls[0].config.cancelToken).toBe(source.token);
    });

    test("the request config is optional", async () => {
        const { instance } = recordingInstance({ ok: true });
        setAxiosInstance(instance);

        await expect(useAsyncAxios("/x")).resolves.toEqual({ ok: true });
    });

    test("keeps a cancelToken passed in the config", async () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);
        const caller = axios.CancelToken.source();

        await useAsyncAxios("/x", { cancelToken: caller.token });

        expect(calls[0].config.cancelToken).toBe(caller.token);
    });

    test.each(["config", "option"] as const)(
        "with a config cancelToken and option.cancelToken, the %s one cancels",
        async (which) => {
            const sent: Array<{ reason?: { message?: string } }> = [];
            // Never settles, so the link stays in place while the cancel propagates.
            setAxiosInstance(
                vi.fn((_url: string, config: { cancelToken: never }) => {
                    sent.push(config.cancelToken);
                    return new Promise(() => {});
                }) as unknown as AxiosInstance
            );
            const config = axios.CancelToken.source();
            const option = axios.CancelToken.source();

            void useAsyncAxios("/x", { cancelToken: config.token }, { cancelToken: option });
            (which === "config" ? config : option).cancel(which);
            await flush();

            expect(sent[0].reason?.message).toBe(which);
        }
    );

    test("stops following both tokens once the request settles", async () => {
        const { instance } = recordingInstance({ ok: true });
        setAxiosInstance(instance);
        const config = axios.CancelToken.source();
        const option = axios.CancelToken.source();
        const spies = [vi.spyOn(config.token, "unsubscribe"), vi.spyOn(option.token, "unsubscribe")];

        await useAsyncAxios("/x", { cancelToken: config.token }, { cancelToken: option });

        for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    });

    test("sends no cancelToken unless one is given", async () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);

        await useAsyncAxios("/x", { method: "GET" });

        expect(calls[0].config).not.toHaveProperty("cancelToken");
    });

    test("passes a signal in the config on as is", async () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);
        const controller = new AbortController();

        await useAsyncAxios("/x", { signal: controller.signal });

        expect(calls[0].config.signal).toBe(controller.signal);
    });
});

describe("useAsyncAxiosGenerator", () => {
    // total = 25 records, page_size 10 => exactly 3 pages (10 + 10 + 5).
    beforeEach(() => {
        const { instance } = recordingInstance({ data: { total: 25 } });
        setAxiosInstance(instance);
        // Make sure 401s never escape via the shared handler.
        setHandleUnauthenticated(() => {});
    });

    test("stops once the cumulative count reaches the total (no off-by-one)", async () => {
        const gen = useAsyncAxiosGenerator<{ data: { total: number } }>(
            "/users",
            { method: "GET" },
            { page_size: 10, queryParams: {} }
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
            { method: "GET" },
            { page_size: 10, queryParams: { search: "abc" } }
        );
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        for await (const _page of gen) {
            /* drain */
        }

        expect(calls.map((c) => c.url)).toEqual([
            "/users?page_size=10&search=abc&page=1",
            "/users?page_size=10&search=abc&page=2",
            "/users?page_size=10&search=abc&page=3"
        ]);
    });

    test("lets queryParams override the page_size it sends", async () => {
        const { instance, calls } = recordingInstance({ data: { total: 1 } });
        setAxiosInstance(instance);

        const gen = useAsyncAxiosGenerator(
            "/users",
            { method: "GET" },
            { page_size: 10, queryParams: { page_size: 50 } }
        );
        await gen.next();

        expect(calls[0].url).toBe("/users?page_size=50&page=1");
    });

    test("appends to a url that already has a query string", async () => {
        const { instance, calls } = recordingInstance({ data: { total: 1 } });
        setAxiosInstance(instance);

        const gen = useAsyncAxiosGenerator(
            "/users?active=1",
            { method: "GET" },
            { page_size: 10 }
        );
        await gen.next();

        expect(calls[0].url).toBe("/users?active=1&page_size=10&page=1");
    });

    test("does not wait out the delay after the last page", async () => {
        const gen = useAsyncAxiosGenerator(
            "/users",
            { method: "GET" },
            { page_size: 100, delay: 60_000 }
        );
        await gen.next();

        await expect(gen.next()).resolves.toEqual({ value: undefined, done: true });
    });

    test("does not mutate the caller's queryParams object", async () => {
        const queryParams = { search: "abc" };
        const gen = useAsyncAxiosGenerator(
            "/users",
            { method: "GET" },
            { page_size: 10, queryParams }
        );

        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        for await (const _page of gen) {
            /* drain */
        }

        expect(queryParams).toEqual({ search: "abc" });
    });

    test("works without queryParams (no crash)", async () => {
        const gen = useAsyncAxiosGenerator("/users", { method: "GET" }, { page_size: 10 });

        let pages = 0;
        for await (const _page of gen) pages++;

        expect(pages).toBe(3);
    });

    test("honours an explicit starting page", async () => {
        const { instance, calls } = recordingInstance({ data: { total: 25 } });
        setAxiosInstance(instance);

        const gen = useAsyncAxiosGenerator(
            "/users",
            { method: "GET" },
            { page_size: 10, page: 3 }
        );
        // page 3 already satisfies 10 * 3 >= 25, so a single page is fetched.
        const first = await gen.next();
        const second = await gen.next();

        expect(first.done).toBe(false);
        expect(second.done).toBe(true);
        expect(calls).toHaveLength(1);
        expect(calls[0].url).toBe("/users?page_size=10&page=3");
    });

    test("lets the consumer drive the next page via .next(page)", async () => {
        const { instance, calls } = recordingInstance({ data: { total: 25 } });
        setAxiosInstance(instance);

        const gen = useAsyncAxiosGenerator(
            "/users",
            { method: "GET" },
            { page_size: 10, queryParams: {} }
        );

        await gen.next(); // fetch page 1
        await gen.next(5); // consumer jumps to page 5

        expect(calls[0].url).toBe("/users?page_size=10&page=1");
        expect(calls[1].url).toBe("/users?page_size=10&page=5");
    });

    test("reads a top-level total, as @qnx/response 1.0 sends it", async () => {
        const { instance, calls } = recordingInstance({ data: [{ id: 1 }], total: 25 });
        setAxiosInstance(instance);

        let pages = 0;
        for await (const _page of useAsyncAxiosGenerator("/users", {}, { page_size: 10 })) pages++;

        expect(pages).toBe(3);
        expect(calls).toHaveLength(3);
    });

    /** Answers page N with `pages[N - 1]`, and an empty list after the last one. */
    function pagedInstance(pages: unknown[]) {
        const calls: string[] = [];
        const fn = vi.fn((url: string) => {
            calls.push(url);
            const page = Number(new URL(url, "http://x").searchParams.get("page"));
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
        for await (const body of useAsyncAxiosGenerator("/users", {}, { pageSize: 2 })) {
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

        await useAsyncAxiosGenerator("/users", {}, { pageSize: 25 }).next();

        expect(calls[0]).toBe("/users?page_size=25&page=1");
    });

    test("pageSize wins over page_size", async () => {
        const calls = pagedInstance([{ data: [1] }]);

        await useAsyncAxiosGenerator("/users", {}, { pageSize: 25, page_size: 5 }).next();

        expect(calls[0]).toBe("/users?page_size=25&page=1");
    });

    test("the page size defaults to 10, with or without options", async () => {
        const calls = pagedInstance([{ data: [1] }]);

        await useAsyncAxiosGenerator("/users").next();
        await useAsyncAxiosGenerator("/users", {}, { queryParams: { q: "a" } }).next();

        expect(calls).toEqual(["/users?page_size=10&page=1", "/users?page_size=10&q=a&page=1"]);
    });

    test.each([0, -1, NaN])("rejects pageSize %s with a RangeError", async (size) => {
        await expect(useAsyncAxiosGenerator("/users", {}, { pageSize: size }).next()).rejects.toThrow(
            RangeError
        );
    });

    test("supports a custom getTotalCount extractor", async () => {
        const { instance } = recordingInstance({ count: 30, items: [] });
        setAxiosInstance(instance);

        const gen = useAsyncAxiosGenerator<{ count: number }>(
            "/users",
            { method: "GET" },
            { page_size: 10, queryParams: {}, getTotalCount: (res) => res.count }
        );

        let pages = 0;
        for await (const _page of gen) pages++;

        expect(pages).toBe(3);
    });

    test("still completes when a delay between pages is configured", async () => {
        const gen = useAsyncAxiosGenerator(
            "/users",
            { method: "GET" },
            { page_size: 10, queryParams: {}, delay: 1 }
        );

        let pages = 0;
        for await (const _page of gen) pages++;

        expect(pages).toBe(3);
    });

    test("rethrows an Error from a failing request unchanged", async () => {
        setAxiosInstance(rejectingInstance(new Error("boom")));

        const gen = useAsyncAxiosGenerator("/users", { method: "GET" }, { page_size: 10 });

        await expect(gen.next()).rejects.toThrow("boom");
    });

    test("wraps a non-Error rejection in an Error", async () => {
        setAxiosInstance(rejectingInstance({ code: "ECONN" }));

        const gen = useAsyncAxiosGenerator("/users", { method: "GET" }, { page_size: 10 });

        await expect(gen.next()).rejects.toThrow("[object Object]");
    });

    test("keeps a non-Error rejection as the cause of the wrapping Error", async () => {
        const failure = { code: "ECONN" };
        setAxiosInstance(rejectingInstance(failure));

        const gen = useAsyncAxiosGenerator("/users", { method: "GET" }, { page_size: 10 });

        await expect(gen.next()).rejects.toMatchObject({ cause: failure });
    });

    test.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY])(
        "rejects page_size %s instead of requesting pages forever",
        async (pageSize) => {
            const { instance, calls } = recordingInstance({ data: { total: 25 } });
            setAxiosInstance(instance);

            const gen = useAsyncAxiosGenerator("/users", {}, { page_size: pageSize });

            await expect(gen.next()).rejects.toThrow(RangeError);
            expect(calls).toHaveLength(0);
        }
    );

    test("the request config is optional", async () => {
        const { calls, instance } = recordingInstance({ data: { total: 5 } });
        setAxiosInstance(instance);

        const pages = [];
        for await (const page of useAsyncAxiosGenerator("/users")) pages.push(page);

        expect(pages).toHaveLength(1);
        expect(calls[0].url).toBe("/users?page_size=10&page=1");
    });
});
