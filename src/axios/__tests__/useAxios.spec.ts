import { describe, test, expect, expectTypeOf, vi } from "vitest";
import axios from "axios";
import { createApp, effectScope, h } from "vue";
import type { ApiErrorResponseValue } from "@qnx/client";
import type { AxiosInstance } from "axios";
import { setAxiosInstance, useAxios } from "../";
import { flush, quietConsole, recordingInstance, rejectingInstance } from "./helpers";
import type { RecordedCall } from "./helpers";

quietConsole();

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

    test("keeps immediate and abortOnUnmount out of the axios config", async () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);

        const { execute } = useAxios("/x", { method: "POST", immediate: false, abortOnUnmount: false });
        await execute();

        expect(calls[0].config).not.toHaveProperty("immediate");
        expect(calls[0].config).not.toHaveProperty("abortOnUnmount");
        expect(calls[0].config.method).toBe("POST");
    });

    test("execute() resolves with the response body", async () => {
        const { instance } = recordingInstance({ id: 7 });
        setAxiosInstance(instance);

        const { execute } = useAxios<{ id: number }>("/x", { immediate: false });
        const body = await execute();

        expect(body).toEqual({ id: 7 });
        expectTypeOf(body).toEqualTypeOf<{ id: number } | undefined>();
    });

    test("execute() resolves with undefined when the request fails", async () => {
        setAxiosInstance(rejectingInstance({ message: "offline" }));

        const { execute, error } = useAxios("/x", { immediate: false });

        await expect(execute()).resolves.toBeUndefined();
        expect(error.value?.message).toBe("offline");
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

        const { isAborted, isLoading, isFinished, abort } = useAxios("/x", { method: "GET" });

        abort();

        expect(isAborted.value).toBe(true);
        expect(isLoading.value).toBe(false);
        // Regression guard: abort previously left isFinished=false.
        expect(isFinished.value).toBe(true);
    });

    test("abort() is a no-op once the request has finished", async () => {
        const { instance } = recordingInstance({ id: 1 });
        setAxiosInstance(instance);

        const { isAborted, isFinished, abort } = useAxios("/x", { method: "GET" });
        await flush();
        expect(isFinished.value).toBe(true);

        abort();

        expect(isAborted.value).toBe(false);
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

        const { response, isAborted, abort } = useAxios("/x", { method: "GET" });
        // The response is already on its way when abort() runs.
        settle({ data: { id: 1 } });
        abort();
        await flush();

        expect(isAborted.value).toBe(true);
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

    test("returns one name per value, with no aliases", () => {
        const { instance } = recordingInstance({});
        setAxiosInstance(instance);

        expect(Object.keys(useAxios("/x")).sort()).toEqual(
            ["abort", "error", "errorResponse", "execute", "isAborted", "isFinished", "isLoading", "response"]
        );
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

        expect(state.isAborted.value).toBe(false);
        app.unmount();

        expect(state.isAborted.value).toBe(true);
        expect(state.isFinished.value).toBe(true);
        expect(calls[0].config.signal?.aborted).toBe(true);
    });

    test("aborts when an effect scope it ran in is stopped", () => {
        const calls = pendingInstance();
        const scope = effectScope();
        const state = scope.run(() => useAxios("/x"))!;

        scope.stop();

        expect(state.isAborted.value).toBe(true);
        expect(calls[0].config.signal?.aborted).toBe(true);
    });

    test("abortOnUnmount: false keeps the request going", () => {
        const calls = pendingInstance();
        const scope = effectScope();
        const state = scope.run(() => useAxios("/x", { abortOnUnmount: false }))!;

        scope.stop();

        expect(state.isAborted.value).toBe(false);
        expect(calls[0].config.signal?.aborted).toBe(false);
    });

    test("leaves a request that already finished alone", async () => {
        const { instance } = recordingInstance({ ok: true });
        setAxiosInstance(instance);
        const scope = effectScope();
        const state = scope.run(() => useAxios("/x"))!;
        await flush();

        scope.stop();

        expect(state.isAborted.value).toBe(false);
        expect(state.response.value).toEqual({ ok: true });
    });

    test("outside a component it neither warns nor aborts", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const calls = pendingInstance();

        const state = useAxios("/x");

        expect(warn).not.toHaveBeenCalled();
        expect(state.isAborted.value).toBe(false);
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

        const { execute, isLoading, isFinished, response } = useAxios("/x", { immediate: false });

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
        const { execute } = useAxios("/x", { method: "POST", headers: { a: "1" }, immediate: false });

        void execute({ data: { name: "Jo" } });

        expect(requests[0].config.method).toBe("POST");
        expect(requests[0].config.headers).toEqual({ a: "1" });
        expect(requests[0].config.data).toEqual({ name: "Jo" });
    });

    test("a new execute() cancels the one in flight, whose late result is ignored", async () => {
        const requests = deferredInstance();
        const { execute, response, isAborted, isLoading } = useAxios("/x");

        void execute();

        expect(requests[0].config.signal?.aborted).toBe(true);
        expect(isAborted.value).toBe(false);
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
        const { execute, error } = useAxios("/x", { immediate: false });

        const done = execute();
        requests[0].reject({ message: "boom" });

        await expect(done).resolves.toBeUndefined();
        expect(error.value?.message).toBe("boom");
    });

    test("abort() before anything was sent does nothing", () => {
        deferredInstance();
        const { abort, isAborted, isFinished } = useAxios("/x", { immediate: false });

        abort();

        expect(isAborted.value).toBe(false);
        expect(isFinished.value).toBe(false);
    });

    test("abort() aborts the request execute() sent", () => {
        const requests = deferredInstance();
        const { execute, abort, isAborted } = useAxios("/x", { immediate: false });
        void execute();

        abort();

        expect(requests[0].config.signal?.aborted).toBe(true);
        expect(isAborted.value).toBe(true);
    });

    test("unmounting aborts a request execute() sent", () => {
        const requests = deferredInstance();
        const scope = effectScope();
        const state = scope.run(() => useAxios("/x", { immediate: false }))!;
        void state.execute();

        scope.stop();

        expect(requests[0].config.signal?.aborted).toBe(true);
        expect(state.isAborted.value).toBe(true);
    });
});
