import { afterEach, beforeEach, describe, expect, expectTypeOf, test, vi } from "vitest";
import axios from "axios";
import {
    KeepAlive,
    Suspense,
    computed,
    createApp,
    defineComponent,
    effectScope,
    h,
    nextTick,
    onScopeDispose,
    reactive,
    ref,
    watch
} from "vue";
// @ts-expect-error -- the template compiler's helper, left out of vue's types
import { withAsyncContext } from "vue";
import type { Component, Ref, ShallowRef } from "vue";
import type { ApiResponseValue } from "@qnx/client";
import type { AxiosRequestConfig } from "axios";
import { setAxiosInstance, useAxios } from "../index.js";
import { deferredAxios, flush } from "./helpers.js";

let api: ReturnType<typeof deferredAxios>;
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
    api = deferredAxios();
    setAxiosInstance(api.instance);
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
    // No Vue warnings, such as onScopeDispose without a scope, in any test.
    expect(warn).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    setAxiosInstance(axios);
});

/** Runs `fn` in an effect scope, as a component's setup does; returns its result and the scope. */
const inScope = <T>(fn: () => T) => {
    const scope = effectScope();
    return { result: scope.run(fn) as T, scope };
};

describe("useAxios", () => {
    test("sends right away and keeps the body in data", async () => {
        const { data, isLoading, error, errorData } = useAxios<{ name: string }>("/users/1");
        expect(isLoading.value).toBe(true);
        await flush();

        api.requests[0].respond(200, { name: "Ann" });
        await flush();

        expect(data.value).toEqual({ name: "Ann" });
        expect(isLoading.value).toBe(false);
        expect(error.value).toBeUndefined();
        expect(errorData.value).toBeUndefined();
    });

    test("with immediate: false, sends only on execute(), merging its config", async () => {
        const { execute } = useAxios("/users", { method: "POST", immediate: false });
        await flush();
        expect(api.requests).toHaveLength(0);

        const result = execute({ data: { name: "Ann" } });
        await flush();
        api.requests[0].respond(201, { id: 7 });

        await expect(result).resolves.toEqual({ id: 7 });
        expect(api.requests[0].config.method).toBe("post");
        expect(JSON.parse(api.requests[0].config.data as string)).toEqual({ name: "Ann" });
    });

    test("execute()'s config wins over the options, which apply again to the next request", async () => {
        const { execute } = useAxios("/users", { params: { page: 1 }, timeout: 50, immediate: false });

        void execute({ params: { page: 2 } });
        await flush();
        void execute();
        await flush();

        expect(api.requests.map(({ config }) => config.params)).toEqual([{ page: 2 }, { page: 1 }]);
        expect(api.requests[0].config.timeout).toBe(50);
    });

    test("a signal in a shared axios config doesn't stop abort() from working", async () => {
        const shared: AxiosRequestConfig = { signal: new AbortController().signal };
        const { abort, execute } = useAxios("/users", { ...shared, immediate: false });
        void execute(shared);
        await flush();

        abort();

        expect(api.requests[0].aborted).toBe(true);
    });

    test("a 422 sets error and errorData; execute() resolves undefined and never rejects", async () => {
        const { execute, errorData, error } = useAxios("/users", { immediate: false });

        const result = execute();
        await flush();
        api.requests[0].respond(422, { errors: { name: ["required"] } });

        await expect(result).resolves.toBeUndefined();
        expect(errorData.value).toEqual({ errors: { name: ["required"] } });
        expect(axios.isAxiosError(error.value) && error.value.response?.status).toBe(422);
    });

    test("the next request clears error and errorData", async () => {
        const { execute, errorData, error } = useAxios("/users", { immediate: false });
        void execute();
        await flush();
        api.requests[0].respond(422, { errors: { name: ["required"] } });
        await flush();

        void execute();

        expect(error.value).toBeUndefined();
        expect(errorData.value).toBeUndefined();
    });

    test("an empty successful body resolves as is, so it isn't taken for a failure", async () => {
        const { execute, error } = useAxios("/users/1", { method: "DELETE", immediate: false });

        const result = execute();
        await flush();
        api.requests[0].respond(204, "");

        await expect(result).resolves.toBe("");
        expect(error.value).toBeUndefined();
    });

    test("a 500 page lands in error as axios's own error", async () => {
        const { execute, errorData, error } = useAxios("/users", { immediate: false });

        void execute();
        await flush();
        api.requests[0].respond(500, "<h1>down</h1>");
        await flush();

        expect(errorData.value).toBeUndefined();
        expect(axios.isAxiosError(error.value)).toBe(true);
        expect(error.value?.message).toBe("Request failed with status code 500");
    });

    test("a 422 with an empty body lands in error, so it isn't missed", async () => {
        const { execute, errorData, error } = useAxios("/users", { immediate: false });

        void execute();
        await flush();
        api.requests[0].respond(422, "");
        await flush();

        expect(errorData.value).toBeUndefined();
        expect(axios.isAxiosError(error.value)).toBe(true);
    });

    test("a rejection that isn't an Error is wrapped, keeping it as the cause", async () => {
        const { execute, error } = useAxios("/users", { immediate: false });

        void execute();
        await flush();
        api.requests[0].fail("offline");
        await flush();

        expect(error.value?.message).toBe("offline");
        expect(error.value?.cause).toBe("offline");
    });

    test.each([
        ["a plain object", { status: 500 }],
        ["an object that can't be a string", Object.create(null)],
        ["nothing", undefined]
    ])("execute() doesn't reject when an interceptor rejects with %s", async (_name, reason) => {
        api.instance.interceptors.response.use(undefined, () => Promise.reject(reason));
        const { execute, error, isLoading } = useAxios("/users", { immediate: false });

        const result = execute();
        await flush();
        api.requests[0].respond(500, "down");

        await expect(result).resolves.toBeUndefined();
        expect(error.value?.message).toBe("Request failed");
        expect(error.value?.cause).toBe(reason);
        expect(isLoading.value).toBe(false);
    });

    test("a URL getter that throws lands in error instead of throwing", async () => {
        const user = ref<{ id: number }>();
        const { error, isLoading } = useAxios(() => `/users/${user.value!.id}`);
        await flush();

        expect(error.value).toBeInstanceOf(TypeError);
        expect(isLoading.value).toBe(false);
        expect(api.requests).toHaveLength(0);
    });

    test("a new execute() aborts the one in flight; only the latest writes the refs", async () => {
        const { execute, data, isLoading } = useAxios<string>("/x", { immediate: false });

        const first = execute();
        const second = execute();
        await flush();

        expect(api.requests[0].aborted).toBe(true);
        await expect(first).resolves.toBeUndefined();
        expect(isLoading.value).toBe(true);

        api.requests[1].respond(200, "second");
        await expect(second).resolves.toBe("second");
        expect(data.value).toBe("second");
        expect(isLoading.value).toBe(false);
    });

    test("isLoading stays true while a new request replaces the one in flight", async () => {
        const { execute, isLoading } = useAxios("/x", { immediate: false });
        const seen: boolean[] = [];
        const stop = watch(isLoading, (value) => seen.push(value), { flush: "sync" });

        void execute();
        void execute();
        await flush();
        expect(seen).toEqual([true]);

        api.requests[1].respond(200, "done");
        await flush();
        expect(seen).toEqual([true, false]);
        stop();
    });

    test("abort() stops the request and leaves the refs as they were", async () => {
        const { abort, data, error, isLoading } = useAxios("/x");
        await flush();

        abort();
        await flush();

        expect(api.requests[0].aborted).toBe(true);
        expect(isLoading.value).toBe(false);
        expect(data.value).toBeUndefined();
        expect(error.value).toBeUndefined();
    });

    test("a response arriving after abort() is ignored", async () => {
        // An adapter that ignores the signal, such as a mock.
        setAxiosInstance(
            Object.assign(() => new Promise((resolve) => setTimeout(() => resolve({ data: "late" }), 0)), {
                defaults: {}
            }) as never
        );
        const { abort, data } = useAxios("/x");

        abort();
        await flush();
        await flush();

        expect(data.value).toBeUndefined();
    });

    test("abort() sets no error, even when an interceptor replaces axios's cancel error", async () => {
        api.instance.interceptors.response.use(undefined, () => Promise.reject(new Error("Something went wrong")));
        const { abort, error, execute } = useAxios("/x", { immediate: false });
        void execute();
        await flush();

        abort();
        await flush();

        expect(error.value).toBeUndefined();
    });

    test("a request cancelled by an interceptor sets no error and stops loading", async () => {
        api.instance.interceptors.request.use(() => Promise.reject(new axios.CanceledError()));
        const { error, execute, isLoading } = useAxios("/x", { immediate: false });

        await expect(execute()).resolves.toBeUndefined();
        expect(error.value).toBeUndefined();
        expect(isLoading.value).toBe(false);
    });

    test("abort() after the answer leaves the finished request alone, so a streamed body isn't cut off", async () => {
        const { abort, data, execute } = useAxios<string>("/x", { immediate: false });
        void execute();
        await flush();
        api.requests[0].respond(200, "body");
        await flush();

        abort();

        expect(api.requests[0].aborted).toBe(false);
        expect(data.value).toBe("body");
    });

    test("data keeps its value while the next request loads", async () => {
        const { execute, data } = useAxios<string>("/x");
        await flush();
        api.requests[0].respond(200, "first");
        await flush();

        void execute();
        expect(data.value).toBe("first");
    });

    test("in a scope, a ref or getter URL refetches when it changes, aborting the old request", async () => {
        const id = ref(1);
        const { scope } = inScope(() => useAxios(() => `/users/${id.value}`));
        await flush();

        id.value = 2;
        await nextTick();
        await flush();

        expect(api.requests.map((r) => r.url)).toEqual(["/users/1", "/users/2"]);
        expect(api.requests[0].aborted).toBe(true);
        scope.stop();
    });

    test("a ref URL works too", async () => {
        const url = ref("/a");
        const { scope } = inScope(() => useAxios(url));
        await flush();

        url.value = "/b";
        await nextTick();
        await flush();

        expect(api.requests.map((r) => r.url)).toEqual(["/a", "/b"]);
        scope.stop();
    });

    test.each([[undefined], [null], [false], [0], [""]] as const)("sends nothing while the URL is %j", async (empty) => {
        const { data, error, execute, isLoading } = useAxios(() => empty);
        expect(isLoading.value).toBe(false);
        const loadingChanged = vi.fn();
        const stop = watch(isLoading, loadingChanged, { flush: "sync" });

        await expect(execute()).resolves.toBeUndefined();

        expect(api.requests).toHaveLength(0);
        expect(data.value).toBeUndefined();
        expect(error.value).toBeUndefined();
        expect(loadingChanged).not.toHaveBeenCalled();
        stop();
    });

    test("when the URL becomes empty, clears the last answer; sends again when there is one", async () => {
        const id = ref<number | undefined>(1);
        const { result, scope } = inScope(() => useAxios<string>(() => id.value && `/users/${id.value}`));
        await flush();
        api.requests[0].respond(200, "Ann");
        await flush();
        expect(result.data.value).toBe("Ann");

        id.value = undefined;
        await nextTick();
        expect(result.data.value).toBeUndefined();

        id.value = 2;
        await nextTick();
        await flush();
        expect(api.requests.map(({ url }) => url)).toEqual(["/users/1", "/users/2"]);
        scope.stop();
    });

    test("when the URL becomes empty mid-request, aborts the request and stops loading", async () => {
        const id = ref<number | undefined>(1);
        const { result, scope } = inScope(() => useAxios(() => id.value && `/users/${id.value}`));
        await flush();
        expect(result.isLoading.value).toBe(true);

        id.value = undefined;
        await nextTick();

        expect(api.requests[0].aborted).toBe(true);
        expect(result.isLoading.value).toBe(false);
        scope.stop();
    });

    test("when the URL becomes empty, clears the last failure too", async () => {
        const id = ref<number | undefined>(1);
        const { result, scope } = inScope(() => useAxios(() => id.value && `/users/${id.value}`));
        await flush();
        api.requests[0].respond(422, { error: "Invalid", errorCode: "validation_failed" });
        await flush();
        expect(result.errorData.value).toBeDefined();

        id.value = undefined;
        await nextTick();

        expect(result.error.value).toBeUndefined();
        expect(result.errorData.value).toBeUndefined();
        scope.stop();
    });

    test("data keeps its value when the next request fails", async () => {
        const { data, error, execute } = useAxios<string>("/x");
        await flush();
        api.requests[0].respond(200, "first");
        await flush();

        void execute();
        await flush();
        api.requests[1].respond(500, "down");
        await flush();

        expect(error.value).toBeDefined();
        expect(data.value).toBe("first");
    });

    test("a computed follows a new object in data, but not a change inside it", async () => {
        const { data } = useAxios<{ name: string }>("/users/1");
        const initial = computed(() => data.value?.name[0]);
        expect(initial.value).toBeUndefined();

        await flush();
        api.requests[0].respond(200, { name: "Ann" });
        await flush();
        expect(initial.value).toBe("A");

        data.value!.name = "Bob";
        expect(initial.value).toBe("A");
        data.value = { name: "Bob" };
        expect(initial.value).toBe("B");
    });

    test("sends once for several changes in a tick, and not at all when the URL stays the same", async () => {
        const state = reactive({ id: 1, name: "Ann" });
        const { scope } = inScope(() => useAxios(() => `/users/${state.id}${state.name ? "" : "?new"}`));
        await flush();

        state.name = "Bob";
        await nextTick();
        await flush();
        expect(api.requests).toHaveLength(1);

        state.id = 2;
        state.id = 3;
        await nextTick();
        await flush();
        expect(api.requests.map(({ url }) => url)).toEqual(["/users/1", "/users/3"]);
        scope.stop();
    });

    test("with immediate: false, a changing URL sends nothing; execute() reads its current value", async () => {
        const id = ref(1);
        const { result, scope } = inScope(() => useAxios(() => `/users/${id.value}`, { immediate: false }));

        id.value = 2;
        await nextTick();
        await flush();
        expect(api.requests).toHaveLength(0);

        void result.execute();
        await flush();
        expect(api.requests[0].url).toBe("/users/2");
        scope.stop();
    });

    test("stopping the scope aborts the request in flight and stops refetching", async () => {
        const id = ref(1);
        const { scope } = inScope(() => useAxios(() => `/users/${id.value}`));
        await flush();

        scope.stop();
        id.value = 2;
        await nextTick();
        await flush();

        expect(api.requests[0].aborted).toBe(true);
        expect(api.requests).toHaveLength(1);
    });

    test.each([
        { options: {}, config: {}, aborted: true },
        { options: { method: "GET" }, config: {}, aborted: true },
        { options: { method: "POST" }, config: {}, aborted: false },
        // A save sent with the execute() of a useAxios that loads.
        { options: {}, config: { method: "put" }, aborted: false }
    ])("stopping the scope during execute($config), with options $options: aborted is $aborted", async (sent) => {
        const { result, scope } = inScope(() => useAxios("/users/1", { ...sent.options, immediate: false }));
        void result.execute(sent.config);
        await flush();

        scope.stop();

        expect(api.requests[0].aborted).toBe(sent.aborted);
    });

    test("a save that fails after the scope stopped still sets error", async () => {
        const { result, scope } = inScope(() => useAxios("/users", { method: "POST", immediate: false }));
        const saved = result.execute();
        await flush();
        scope.stop();

        api.requests[0].respond(500, "<h1>Server Error</h1>");

        await expect(saved).resolves.toBeUndefined();
        expect(result.error.value?.response?.status).toBe(500);
        expect(result.isLoading.value).toBe(false);
    });

    test("abort() still cancels a save after the scope stopped", async () => {
        const { result, scope } = inScope(() => useAxios("/users", { method: "POST", immediate: false }));
        void result.execute();
        await flush();
        scope.stop();

        result.abort();

        expect(api.requests[0].aborted).toBe(true);
    });

    test("a request sent after the scope stopped, such as an undo, gets its answer", async () => {
        const { result, scope } = inScope(() => useAxios<string>("/restore", { method: "POST", immediate: false }));
        scope.stop();

        const restored = result.execute();
        await flush();
        api.requests[0].respond(200, "Ann");

        await expect(restored).resolves.toBe("Ann");
    });

    test("outside a scope, a getter URL adds no watcher and nothing warns", async () => {
        const id = ref(1);
        useAxios(() => `/users/${id.value}`);
        await flush();

        id.value = 2;
        await nextTick();
        await flush();

        expect(api.requests).toHaveLength(1);
    });

    test("types: data and errorData follow the type arguments; isLoading is read-only", () => {
        const { data, errorData, isLoading } = useAxios<{ id: number }>("/x", { immediate: false });
        expectTypeOf(data).toEqualTypeOf<ShallowRef<{ id: number } | undefined>>();
        expectTypeOf(errorData).toEqualTypeOf<ShallowRef<ApiResponseValue | undefined>>();
        expectTypeOf(isLoading).toEqualTypeOf<Readonly<Ref<boolean>>>();

        const custom = useAxios<unknown, { detail: string }>("/x", { immediate: false });
        expectTypeOf(custom.errorData.value).toEqualTypeOf<{ detail: string } | undefined>();
    });
});

describe("useAxios in components", () => {
    let root: HTMLElement;
    beforeEach(() => {
        root = document.createElement("div");
    });

    const mount = (component: Component) => {
        const app = createApp(component);
        app.mount(root);
        return app;
    };

    /** A profile page, as an app would write it. */
    const Profile = defineComponent({
        props: { id: { type: Number, default: 1 } },
        setup(props) {
            const { data, errorData, error, isLoading, execute } = useAxios<{ name: string }>(
                () => `/users/${props.id}`
            );
            return () => {
                if (isLoading.value) return h("p", "Loading");
                if (errorData.value) return h("p", "Invalid");
                if (error.value) return h("button", { onClick: () => void execute() }, "Retry");
                return h("p", data.value?.name);
            };
        }
    });

    const settle = async () => {
        await flush();
        await nextTick();
    };

    test("renders the loading state, then the data", async () => {
        const app = mount(Profile);
        expect(root.textContent).toBe("Loading");

        await flush();
        api.requests[0].respond(200, { name: "Ann" });
        await settle();

        expect(root.textContent).toBe("Ann");
        app.unmount();
    });

    test("a failure shows Retry; clicking it sends again and renders the data", async () => {
        const app = mount(Profile);
        await flush();
        api.requests[0].respond(500, "<h1>down</h1>");
        await settle();

        root.querySelector("button")?.click();
        await nextTick();
        expect(root.textContent).toBe("Loading");
        await flush();
        api.requests[1].respond(200, { name: "Ann" });
        await settle();

        expect(root.textContent).toBe("Ann");
        app.unmount();
    });

    test.each([403, 404, 500])("v-if=\"error\" catches a %i with a @qnx/response body", async (status) => {
        const Users = defineComponent(() => {
            const { data, error, isLoading } = useAxios<string[]>("/users");
            return () => {
                if (isLoading.value) return h("p", "Loading");
                if (error.value) return h("p", "Couldn't load the users.");
                return h("ul", data.value?.map((name) => h("li", name)));
            };
        });
        const app = mount(Users);
        await flush();
        api.requests[0].respond(status, { error: "No", errorCode: "some_code" });
        await settle();

        expect(root.textContent).toBe("Couldn't load the users.");
        app.unmount();
    });

    test.each([
        ["a 422 with field errors", 422, { error: "Invalid", errorCode: "validation_failed", errors: { email: ["Taken"] } }, "Taken"],
        ["a 409 with a message", 409, { error: "Already archived", errorCode: "conflict" }, "Already archived"],
        ["a 500 page", 500, "<h1>down</h1>", "Couldn't save"]
    ])("a form written as in the readme shows %s", async (_name, status, body, shown) => {
        const Form = defineComponent(() => {
            const { execute, error, errorData } = useAxios("/users", { method: "POST", immediate: false });
            return () => [
                h("button", { onClick: () => void execute() }),
                errorData.value?.errors?.email && h("p", errorData.value.errors.email[0]),
                error.value && !errorData.value?.errors && h("p", errorData.value?.error ?? "Couldn't save")
            ];
        });
        const app = mount(Form);
        root.querySelector("button")?.click();
        await flush();
        api.requests[0].respond(status, body);
        await settle();

        expect(root.textContent).toBe(shown);
        app.unmount();
    });

    test("waits for the value the URL needs, then follows the filters in it", async () => {
        const storeId = ref("");
        const lowOnly = ref(false);
        const Stock = defineComponent(() => {
            const { data, error, isLoading } = useAxios<string>(
                () => storeId.value && `/stores/${storeId.value}/stock?low=${lowOnly.value}`
            );
            return () => h("p", error.value ? "Failed" : isLoading.value ? "Loading" : (data.value ?? "Choose a store"));
        });
        const app = mount(Stock);
        await settle();
        expect(root.textContent).toBe("Choose a store");

        storeId.value = "a";
        await settle();
        expect(root.textContent).toBe("Loading");
        lowOnly.value = true;
        await settle();
        api.requests[1].respond(200, "3 items");
        await settle();
        expect(root.textContent).toBe("3 items");
        expect(api.requests.map(({ url }) => url)).toEqual(["/stores/a/stock?low=false", "/stores/a/stock?low=true"]);

        storeId.value = "";
        await settle();
        expect(root.textContent).toBe("Choose a store");
        app.unmount();
    });

    test("two instances of a component keep their own state; unmounting one leaves the other's request", async () => {
        const showFirst = ref(true);
        const app = mount({
            render: () => [showFirst.value && h(Profile, { id: 1 }), h(Profile, { id: 2 })]
        });
        await flush();

        showFirst.value = false;
        await nextTick();
        expect(api.requests.map(({ url, aborted }) => [url, aborted])).toEqual([
            ["/users/1", true],
            ["/users/2", false]
        ]);

        api.requests[1].respond(200, { name: "Bob" });
        await settle();
        expect(root.textContent).toBe("Bob");
        app.unmount();
    });

    test("a new prop aborts the old request and renders the new answer", async () => {
        const id = ref(1);
        const app = mount({ render: () => h(Profile, { id: id.value }) });
        await flush();

        id.value = 2;
        await settle();
        api.requests[1].respond(200, { name: "Bob" });
        await settle();

        expect(api.requests[0].aborted).toBe(true);
        expect(root.textContent).toBe("Bob");
        app.unmount();
    });

    test("hiding it with v-if mid-request aborts the request, without warnings", async () => {
        const show = ref(true);
        const app = mount({ render: () => (show.value ? h(Profile) : h("p", "gone")) });
        await flush();

        show.value = false;
        await nextTick();

        expect(api.requests[0].aborted).toBe(true);
        expect(root.textContent).toBe("gone");
        app.unmount();
    });

    test("leaving a page mid-save lets the save finish, without the redirect after it", async () => {
        const redirect = vi.fn();
        const Form = defineComponent(() => {
            const { execute, isLoading } = useAxios("/users", { method: "POST", immediate: false });
            const save = async () => {
                if ((await execute({ data: { name: "Ann" } })) !== undefined) redirect();
            };
            return () => h("button", { onClick: save }, isLoading.value ? "Saving" : "Save");
        });
        const show = ref(true);
        const app = mount({ render: () => (show.value ? h(Form) : h("p", "Another page")) });
        root.querySelector("button")!.click();
        await settle();
        expect(root.textContent).toBe("Saving");

        show.value = false;
        await nextTick();
        expect(api.requests[0].aborted).toBe(false);
        api.requests[0].respond(201, { id: 1 });
        await settle();

        expect(redirect).not.toHaveBeenCalled();
        app.unmount();
    });

    test("in KeepAlive, switching away keeps the request; switching back shows it without refetching", async () => {
        const tab = ref<"profile" | "other">("profile");
        const app = mount({
            render: () => h(KeepAlive, null, [tab.value === "profile" ? h(Profile) : h("p", "other")])
        });
        await flush();

        tab.value = "other";
        await nextTick();
        api.requests[0].respond(200, { name: "Ann" });
        await settle();
        tab.value = "profile";
        await nextTick();

        expect(api.requests[0].aborted).toBe(false);
        expect(root.textContent).toBe("Ann");
        expect(api.requests).toHaveLength(1);
        app.unmount();
    });

    test("in KeepAlive, a page whose URL uses a prop sends nothing while it's hidden", async () => {
        const route = reactive<{ page: string; id?: number }>({ page: "user", id: 1 });
        const About = defineComponent({ name: "About", setup: () => () => h("p", "About") });
        const app = mount(
            defineComponent(() => () => h(KeepAlive, null, route.page === "user" ? h(Profile, { id: route.id }) : h(About)))
        );
        await flush();
        api.requests[0].respond(200, { name: "Ann" });
        await settle();

        Object.assign(route, { page: "about", id: undefined });
        await settle();

        expect(root.textContent).toBe("About");
        expect(api.requests).toHaveLength(1);
        app.unmount();
    });

    test("after a top-level await in script setup, it still refetches and aborts on unmount", async () => {
        const id = ref(1);
        const Page = defineComponent({
            async setup() {
                // What `await ready()` in <script setup> compiles to.
                const [ready, restore] = withAsyncContext(() => Promise.resolve());
                await ready;
                restore();
                useAxios(() => `/users/${id.value}`);
                return () => h("p");
            }
        });
        const show = ref(true);
        const app = mount(defineComponent(() => () => show.value && h(Suspense, null, { default: () => h(Page) })));
        await settle();

        id.value = 2;
        await settle();
        expect(api.requests.map(({ url }) => url)).toEqual(["/users/1", "/users/2"]);

        show.value = false;
        await settle();
        expect(api.requests[1].aborted).toBe(true);
        app.unmount();
    });

    test("a store's loader turns off when the page is left mid-request, as in the readme", async () => {
        const store = reactive({ loading: false });
        const Page = defineComponent(() => {
            const { isLoading } = useAxios("/users");
            watch(isLoading, (value) => (store.loading = value), { immediate: true });
            onScopeDispose(() => (store.loading = false));
            return () => h("p");
        });
        const show = ref(true);
        const app = mount(defineComponent(() => () => show.value && h(Page)));
        expect(store.loading).toBe(true);

        show.value = false;
        await settle();

        expect(store.loading).toBe(false);
        app.unmount();
    });

    test("a URL getter that throws doesn't break setup; the request is sent once it works", async () => {
        const user = ref<{ id: number }>();
        const app = mount(
            defineComponent({
                setup() {
                    const { data, error } = useAxios<{ name: string }>(() => `/users/${user.value!.id}`);
                    return () => h("p", error.value ? "No user" : data.value?.name);
                }
            })
        );
        await settle();
        expect(root.textContent).toBe("No user");
        expect(api.requests).toHaveLength(0);

        user.value = { id: 5 };
        await settle();
        api.requests[0].respond(200, { name: "Ann" });
        await settle();

        expect(api.requests.map((r) => r.url)).toEqual(["/users/5"]);
        expect(root.textContent).toBe("Ann");
        app.unmount();
    });

    test("called in onMounted, it still aborts on unmount", async () => {
        const app = mount(
            defineComponent({
                mounted() {
                    useAxios("/late");
                },
                render: () => null
            })
        );
        await flush();

        app.unmount();

        expect(api.requests[0].aborted).toBe(true);
    });
});
