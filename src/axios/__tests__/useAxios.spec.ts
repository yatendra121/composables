import { describe, test, expect, expectTypeOf, vi } from "vitest";
import axios from "axios";
import { createApp, effectScope, h, isReactive, isShallow, nextTick, ref, watch } from "vue";
import type { Ref } from "vue";
import type { ApiErrorResponseValue } from "@qnx/client";
import type { AxiosInstance, InternalAxiosRequestConfig } from "axios";
import { setAxiosInstance, useAxios } from "../";
import { flush, quietConsole, recordingInstance, rejectingInstance } from "./helpers";
import type { RecordedCall } from "./helpers";

quietConsole();

describe("useAxios", () => {
    test("starts loading, then populates data and finishes on success", async () => {
        const { instance } = recordingInstance({ id: 1 });
        setAxiosInstance(instance);

        const { data, isLoading, isFinished } = useAxios<{ id: number }>("/x", {
            method: "GET"
        });

        expect(isLoading.value).toBe(true);
        expect(isFinished.value).toBe(false);
        expect(data.value).toBeUndefined();

        await flush();

        expect(data.value).toEqual({ id: 1 });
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

    test("exposes the parsed error body via the `errorData` ref", async () => {
        const axiosError = {
            isAxiosError: true,
            message: "Unprocessable",
            response: { status: 422, statusText: "Unprocessable", data: { error: "bad" } }
        };
        setAxiosInstance(rejectingInstance(axiosError));

        const { data, errorData, isFinished } = useAxios<unknown, { error: string }>(
            "/x",
            { method: "GET" }
        );

        await flush();
        await flush();

        expect(errorData.value).toEqual({ error: "bad" });
        expect(data.value).toBeUndefined();
        expect(isFinished.value).toBe(true);
    });

    test("exposes a @qnx/response error body of any status via `errorData`", async () => {
        const body = { errorCode: "conflict", error: "Email is taken.", errors: { email: ["Email is taken."] } };
        setAxiosInstance(
            rejectingInstance({ message: "Conflict", response: { status: 409, data: body } })
        );

        const { error, errorData } = useAxios("/x");
        await flush();
        await flush();

        expect(errorData.value).toEqual(body);
        expect(error.value).toBeUndefined();
    });

    test("types errorData as a @qnx/response error body by default", () => {
        setAxiosInstance(rejectingInstance({ message: "x" }));

        const { errorData } = useAxios("/x");
        const custom = useAxios<unknown, { detail: string }>("/x");

        expectTypeOf(errorData.value).toEqualTypeOf<ApiErrorResponseValue | undefined>();
        expectTypeOf(custom.errorData.value).toEqualTypeOf<{ detail: string } | undefined>();
    });

    test.each([
        ["a 500", { message: "boom", response: { status: 500 } }],
        ["a network failure", { message: "boom" }]
    ])("exposes %s via `error` without an unhandled rejection", async (_label, failure) => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const unhandled = vi.fn();
        process.on("unhandledRejection", unhandled);
        setAxiosInstance(vi.fn(() => Promise.reject(failure)) as unknown as AxiosInstance);

        const { error, errorData, isFinished } = useAxios("/users", { method: "GET" });
        await flush();
        await flush();
        process.off("unhandledRejection", unhandled);

        expect(unhandled).not.toHaveBeenCalled();
        expect(error.value?.message).toBe("boom");
        expect(error.value?.cause).toBe(failure);
        expect(errorData.value).toBeUndefined();
        expect(isFinished.value).toBe(true);
    });

    test("a response that settles after abort() does not overwrite the aborted state", async () => {
        let settle!: (value: { data: unknown }) => void;
        setAxiosInstance(
            vi.fn(() => new Promise((resolve) => (settle = resolve))) as unknown as AxiosInstance
        );

        const { data, isAborted, abort } = useAxios("/x", { method: "GET" });
        // The response is already on its way when abort() runs.
        settle({ data: { id: 1 } });
        abort();
        await flush();

        expect(isAborted.value).toBe(true);
        expect(data.value).toBeUndefined();
    });

    test("a failure that settles after abort() leaves error and errorData empty", async () => {
        let fail!: (reason: unknown) => void;
        setAxiosInstance(
            vi.fn(() => new Promise((_resolve, reject) => (fail = reject))) as unknown as AxiosInstance
        );

        const { error, errorData, abort } = useAxios("/x", { method: "GET" });
        fail({ message: "boom", response: { status: 500 } });
        abort();
        await flush();
        await flush();

        expect(error.value).toBeUndefined();
        expect(errorData.value).toBeUndefined();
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

        const { data } = useAxios("/x");
        await flush();

        expect(data.value).toEqual({ ok: true });
        expect(calls[0].config.signal).toBeInstanceOf(AbortSignal);
    });

    test("ignores cancellation errors (leaves errorData empty)", async () => {
        // axios.isCancel() keys off __CANCEL__.
        setAxiosInstance(rejectingInstance({ __CANCEL__: true, message: "canceled" }));

        const { errorData, isFinished } = useAxios("/x", { method: "GET" });

        await flush();

        expect(errorData.value).toBeUndefined();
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

        const { abort, error, errorData, isFinished } = useAxios("/x");
        abort();
        await flush();

        expect(error.value).toBeUndefined();
        expect(errorData.value).toBeUndefined();
        expect(isFinished.value).toBe(true);
    });

    test("returns one name per value, with no aliases", () => {
        const { instance } = recordingInstance({});
        setAxiosInstance(instance);

        expect(Object.keys(useAxios("/x")).sort()).toEqual(
            ["abort", "data", "error", "errorData", "execute", "isAborted", "isFinished", "isLoading"]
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
        expect(state.data.value).toEqual({ ok: true });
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

        const { execute, isLoading, isFinished, data } = useAxios("/x", { immediate: false });

        expect(requests).toHaveLength(0);
        expect(isLoading.value).toBe(false);
        expect(isFinished.value).toBe(false);

        const done = execute();
        expect(isLoading.value).toBe(true);
        requests[0].resolve({ id: 1 });
        await done;

        expect(data.value).toEqual({ id: 1 });
        expect(isLoading.value).toBe(false);
        expect(isFinished.value).toBe(true);
    });

    test("execute() refetches, keeping the old data until the new one arrives", async () => {
        const requests = deferredInstance();
        const { execute, data, isFinished } = useAxios("/x");
        requests[0].resolve("first");
        await flush();

        const done = execute();

        expect(data.value).toBe("first");
        expect(isFinished.value).toBe(false);
        requests[1].resolve("second");
        await done;
        expect(data.value).toBe("second");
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
        const { execute, data, isAborted, isLoading } = useAxios("/x");

        void execute();

        expect(requests[0].config.signal?.aborted).toBe(true);
        expect(isAborted.value).toBe(false);
        expect(isLoading.value).toBe(true);

        requests[0].resolve("stale");
        await flush();
        expect(data.value).toBeUndefined();
        expect(isLoading.value).toBe(true);

        requests[1].resolve("fresh");
        await flush();
        expect(data.value).toBe("fresh");
        expect(isLoading.value).toBe(false);
    });

    test("a replaced request's failure doesn't set error", async () => {
        const requests = deferredInstance();
        const { execute, error, errorData } = useAxios("/x");
        void execute();

        requests[0].reject({ message: "boom", response: { status: 500 } });
        await flush();
        await flush();

        expect(error.value).toBeUndefined();
        expect(errorData.value).toBeUndefined();
    });

    test("execute() clears error and errorData from the last request", async () => {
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

    test("before anything is sent, every flag is false and nothing is set", () => {
        deferredInstance();
        const state = useAxios("/x", { immediate: false });

        expect(state.isLoading.value).toBe(false);
        expect(state.isFinished.value).toBe(false);
        expect(state.isAborted.value).toBe(false);
        expect(state.data.value).toBeUndefined();
        expect(state.error.value).toBeUndefined();
        expect(state.errorData.value).toBeUndefined();
    });

    test("after abort(), execute() sends again, clears isAborted and keeps the new body", async () => {
        const requests = deferredInstance();
        const { execute, abort, isAborted, data } = useAxios("/x", { immediate: false });
        void execute();
        abort();

        const second = execute();
        expect(isAborted.value).toBe(false);
        requests[1].resolve({ id: 2 });

        await expect(second).resolves.toEqual({ id: 2 });
        expect(data.value).toEqual({ id: 2 });
        expect(isAborted.value).toBe(false);
    });

    test("execute() of an aborted request resolves with undefined", async () => {
        const requests = deferredInstance();
        const { execute, abort } = useAxios("/x", { immediate: false });
        const pending = execute();

        abort();
        // As axios does once the signal aborts.
        requests[0].reject(new axios.CanceledError());

        await expect(pending).resolves.toBeUndefined();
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

    describe("reactivity", () => {
        /** A fake instance whose requests settle only when the test resolves them. */
        function pendingInstance() {
            const requests: { url: string; resolve: (body: unknown) => void }[] = [];
            const fn = vi.fn(
                (url: string) =>
                    new Promise((resolve) => {
                        requests.push({ url, resolve: (body) => resolve({ data: body }) });
                    })
            );
            setAxiosInstance(fn as unknown as AxiosInstance);
            return requests;
        }

        test("a getter URL refetches when its value changes", async () => {
            const { instance, calls } = recordingInstance({ ok: true });
            setAxiosInstance(instance);
            const id = ref(1);

            const scope = effectScope();
            scope.run(() => useAxios(() => `/users/${id.value}`));
            id.value = 2;
            await nextTick();

            expect(calls.map((c) => c.url)).toEqual(["/users/1", "/users/2"]);
            scope.stop();
        });

        test("a ref URL refetches when it changes", async () => {
            const { instance, calls } = recordingInstance({ ok: true });
            setAxiosInstance(instance);
            const url = ref("/a");

            const scope = effectScope();
            scope.run(() => useAxios(url));
            url.value = "/b";
            await nextTick();

            expect(calls.map((c) => c.url)).toEqual(["/a", "/b"]);
            scope.stop();
        });

        test("a getter that recomputes to the same URL doesn't refetch", async () => {
            const { instance, calls } = recordingInstance({ ok: true });
            setAxiosInstance(instance);
            const filters = ref({ page: 1, unrelated: 0 });

            const scope = effectScope();
            scope.run(() => useAxios(() => `/users?page=${filters.value.page}`));
            filters.value = { page: 1, unrelated: 1 };
            await nextTick();

            expect(calls).toHaveLength(1);
            scope.stop();
        });

        test("the response for an old URL never overwrites the newer one", async () => {
            const requests = pendingInstance();
            const id = ref(1);

            const scope = effectScope();
            const { data } = scope.run(() => useAxios(() => `/users/${id.value}`))!;
            id.value = 2;
            await nextTick();

            requests[1].resolve({ id: 2 });
            await flush();
            requests[0].resolve({ id: 1 });
            await flush();

            expect(data.value).toEqual({ id: 2 });
            scope.stop();
        });

        test("with immediate: false, a URL change sends nothing; execute() reads the current URL", async () => {
            const { instance, calls } = recordingInstance({ ok: true });
            setAxiosInstance(instance);
            const id = ref(1);

            const scope = effectScope();
            const { execute } = scope.run(() => useAxios(() => `/users/${id.value}`, { immediate: false }))!;
            id.value = 2;
            await nextTick();
            expect(calls).toHaveLength(0);

            await execute();
            expect(calls.map((c) => c.url)).toEqual(["/users/2"]);
            scope.stop();
        });

        test("stops refetching once its scope is disposed", async () => {
            const { instance, calls } = recordingInstance({ ok: true });
            setAxiosInstance(instance);
            const id = ref(1);

            const scope = effectScope();
            scope.run(() => useAxios(() => `/users/${id.value}`));
            scope.stop();
            id.value = 2;
            await nextTick();

            expect(calls).toHaveLength(1);
        });

        test("outside a scope, a getter URL adds no watcher: it is read when a request is sent", async () => {
            const { instance, calls } = recordingInstance({ ok: true });
            setAxiosInstance(instance);
            const id = ref(1);

            // As from an event handler, clicked twice: each call must not leave a watcher behind.
            const first = useAxios(() => `/users/${id.value}`);
            useAxios(() => `/users/${id.value}`);
            id.value = 2;
            await nextTick();
            expect(calls.map((c) => c.url)).toEqual(["/users/1", "/users/1"]);

            await first.execute();
            expect(calls.at(-1)!.url).toBe("/users/2");
        });

        test("in a component, a prop-driven URL refetches until unmount, then stops", async () => {
            const { instance, calls } = recordingInstance({ ok: true });
            setAxiosInstance(instance);
            const id = ref(1);
            const Child = {
                props: { id: Number },
                setup(props: { id: number }) {
                    useAxios(() => `/users/${props.id}`);
                    return () => null;
                }
            };
            const app = createApp({ render: () => h(Child, { id: id.value }) });
            app.mount(document.createElement("div"));

            id.value = 2;
            await nextTick();
            await nextTick();
            app.unmount();
            id.value = 3;
            await nextTick();
            await nextTick();

            expect(calls.map((c) => c.url)).toEqual(["/users/1", "/users/2"]);
        });

        test("sends through the instance set when the request is sent, not when useAxios ran", async () => {
            setAxiosInstance(recordingInstance({ from: "old" }).instance);
            const { execute } = useAxios("/x", { immediate: false });

            const { instance, calls } = recordingInstance({ from: "new" });
            setAxiosInstance(instance);

            await expect(execute()).resolves.toEqual({ from: "new" });
            expect(calls).toHaveLength(1);
        });

        test("data holds the body itself, the same object execute() resolves with", async () => {
            const body = { user: { name: "a" } };
            setAxiosInstance(recordingInstance(body).instance);

            const { data, execute } = useAxios<typeof body>("/x", { immediate: false });
            const result = await execute();

            expect(data.value).toBe(result);
            expect(isReactive(data.value)).toBe(false);
            expect(isShallow(data)).toBe(true);
        });

        test("assigning a new body to data triggers watchers", async () => {
            setAxiosInstance(recordingInstance({ name: "a" }).instance);
            const { data, execute } = useAxios<{ name: string }>("/x", { immediate: false });
            await execute();

            const seen: unknown[] = [];
            const stop = watch(data, (value) => seen.push(value));
            data.value = { ...data.value!, name: "b" };
            await nextTick();
            stop();

            expect(seen).toEqual([{ name: "b" }]);
        });

        test("the state flags are typed read-only", () => {
            setAxiosInstance(recordingInstance({}).instance);
            const { isLoading, isFinished, isAborted } = useAxios("/x", { immediate: false });

            expectTypeOf(isLoading).toEqualTypeOf<Readonly<Ref<boolean>>>();
            expectTypeOf(isFinished).toEqualTypeOf<Readonly<Ref<boolean>>>();
            expectTypeOf(isAborted).toEqualTypeOf<Readonly<Ref<boolean>>>();
        });
    });
});

describe("useAxios edge cases", () => {
    test("a caller's signal aborting the request sets isAborted", async () => {
        setAxiosInstance(axios.create({ adapter: abortableAdapter }));
        const caller = new AbortController();

        const { isAborted, isLoading, isFinished, error } = useAxios("/x", { signal: caller.signal });
        caller.abort();
        await flush();

        expect(isAborted.value).toBe(true);
        expect(isLoading.value).toBe(false);
        expect(isFinished.value).toBe(true);
        expect(error.value).toBeUndefined();
    });

    test("an already-aborted signal: isAborted, and the body is not kept even if the adapter answers", async () => {
        // A fake instance that ignores the signal and answers anyway.
        setAxiosInstance(recordingInstance({ id: 1 }).instance);
        const caller = new AbortController();
        caller.abort();

        const { data, isAborted, execute } = useAxios("/x", { signal: caller.signal, immediate: false });

        await expect(execute()).resolves.toBeUndefined();
        expect(data.value).toBeUndefined();
        expect(isAborted.value).toBe(true);
    });

    test("a cancelled cancelToken sets isAborted", async () => {
        setAxiosInstance(axios.create({ adapter: abortableAdapter }));
        const source = axios.CancelToken.source();

        const { isAborted } = useAxios("/x", { cancelToken: source.token });
        source.cancel("stop");
        await flush();

        expect(isAborted.value).toBe(true);
    });

    test("a newer request replacing one in flight doesn't set isAborted", async () => {
        setAxiosInstance(axios.create({ adapter: abortableAdapter }));

        const { isAborted, execute } = useAxios("/x");
        void execute();
        await flush();

        expect(isAborted.value).toBe(false);
    });

    test("a getter URL that throws fills error instead of throwing, then fetches once its data arrives", async () => {
        const { instance, calls } = recordingInstance({ id: 7 });
        setAxiosInstance(instance);
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const user = ref<{ id: number }>();

        const scope = effectScope();
        const state = scope.run(() => useAxios(() => `/users/${user.value!.id}`))!;
        await flush();

        expect(state.error.value).toBeInstanceOf(TypeError);
        expect(state.isLoading.value).toBe(false);
        expect(calls).toHaveLength(0);

        user.value = { id: 7 };
        await nextTick();
        await flush();

        expect(calls.map((c) => c.url)).toEqual(["/users/7"]);
        expect(state.data.value).toEqual({ id: 7 });
        expect(state.error.value).toBeUndefined();
        // Vue reported no watcher error.
        expect(warn).not.toHaveBeenCalled();
        scope.stop();
    });

    test("an instance that throws synchronously fills error; execute() still resolves", async () => {
        setAxiosInstance((() => {
            throw new Error("sync boom");
        }) as unknown as AxiosInstance);

        const state = useAxios("/x", { immediate: false });

        await expect(state.execute()).resolves.toBeUndefined();
        expect(state.error.value?.message).toBe("sync boom");
        // Not logged as an API error: no request was sent.
        expect(console.error).not.toHaveBeenCalled();
        expect(state.isLoading.value).toBe(false);
        expect(state.isFinished.value).toBe(true);
    });

    test("useAxios itself never throws when the first request can't be sent", () => {
        setAxiosInstance((() => {
            throw "not an Error";
        }) as unknown as AxiosInstance);

        expect(() => useAxios("/x")).not.toThrow();
    });

    test("a non-Error thrown synchronously is wrapped in an Error", async () => {
        setAxiosInstance((() => {
            throw "plain string";
        }) as unknown as AxiosInstance);

        const { execute, error } = useAxios("/x", { immediate: false });
        await execute();

        expect(error.value).toBeInstanceOf(Error);
        expect(error.value?.message).toBe("plain string");
    });
});

/** An adapter that never answers, and rejects with axios's CanceledError when aborted or cancelled. */
function abortableAdapter(config: InternalAxiosRequestConfig) {
    return new Promise<never>((_, reject) => {
        const cancel = () => reject(new axios.CanceledError());
        (config.signal as AbortSignal | undefined)?.addEventListener("abort", cancel);
        void config.cancelToken?.promise.then(cancel);
    });
}
