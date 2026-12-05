import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import axios, { AxiosError } from "axios";
import {
    KeepAlive,
    Suspense,
    createApp,
    defineComponent,
    h,
    nextTick,
    onMounted,
    onUnmounted,
    ref,
    shallowRef
} from "vue";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import type { Component } from "vue";
import {
    onUnauthenticated,
    provideAxiosInstance,
    readErrorResponse,
    setAxiosInstance,
    useAsyncAxios,
    useAsyncAxiosGenerator,
    useAxios
} from "../";
import { flush, quietConsole } from "./helpers";

// Components written the way an app writes them, checked through what they render. Real
// axios, with an adapter the test answers by hand, so a 422 arrives as axios's own
// AxiosError and an abort as its CanceledError.

quietConsole();

interface Pending {
    url: string;
    config: InternalAxiosRequestConfig;
    aborted: boolean;
    respond: (status: number, data: unknown) => void;
}

/** An axios instance whose requests wait until the test answers them with `respond()`. */
function deferredAxios() {
    const requests: Pending[] = [];
    const adapter = (config: InternalAxiosRequestConfig) =>
        new Promise<AxiosResponse>((resolve, reject) => {
            const pending: Pending = {
                url: config.url ?? "",
                config,
                aborted: false,
                respond: (status, data) => {
                    const response = { status, statusText: "", data, headers: {}, config };
                    // What axios's own adapters do with the status.
                    if (config.validateStatus?.(status) ?? true) resolve(response);
                    else
                        reject(
                            new AxiosError(
                                `Request failed with status code ${status}`,
                                AxiosError.ERR_BAD_REQUEST,
                                config,
                                null,
                                response
                            )
                        );
                }
            };
            (config.signal as AbortSignal | undefined)?.addEventListener("abort", () => {
                pending.aborted = true;
                reject(new axios.CanceledError(undefined, undefined, config));
            });
            requests.push(pending);
        });
    return { instance: axios.create({ adapter }), requests };
}

let api: ReturnType<typeof deferredAxios>;
let warn: ReturnType<typeof vi.spyOn>;
let root: HTMLElement;

beforeEach(() => {
    api = deferredAxios();
    setAxiosInstance(api.instance);
    onUnauthenticated(() => {});
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    root = document.createElement("div");
});

afterEach(() => {
    // No Vue warnings, such as an update to an unmounted component, in any test.
    expect(warn).not.toHaveBeenCalled();
});

/** Mounts `component` with `props` into `root`; returns the app. */
const mount = (component: Component, props?: Record<string, unknown>) => {
    const app = createApp(component, props);
    app.mount(root);
    return app;
};

/** Answers once the request is made, then lets Vue re-render. */
const settle = async () => {
    await flush();
    await nextTick();
};

interface User {
    id: number;
    name: string;
}

/** A profile page, as an app would write it. */
const Profile = defineComponent({
    props: { id: { type: Number, default: 1 } },
    setup(props) {
        const { data, errorData, error, isLoading, execute } = useAxios<User, { errors: Record<string, string[]> }>(
            () => `/users/${props.id}`
        );
        return () => {
            if (isLoading.value) return h("p", "Loading");
            if (errorData.value) return h("p", { class: "invalid" }, Object.keys(errorData.value.errors).join(","));
            if (error.value) return h("button", { onClick: () => void execute() }, "Retry");
            return h("p", data.value?.name);
        };
    }
});

describe("a component using useAxios", () => {
    test("renders the loading state, then the data", async () => {
        const app = mount(Profile);
        expect(root.textContent).toBe("Loading");

        api.requests[0].respond(200, { id: 1, name: "Ann" });
        await settle();

        expect(root.textContent).toBe("Ann");
        app.unmount();
    });

    test("renders a 422's field errors from errorData", async () => {
        const app = mount(Profile);

        api.requests[0].respond(422, { errors: { name: ["required"] } });
        await settle();

        expect(root.querySelector(".invalid")?.textContent).toBe("name");
        app.unmount();
    });

    test("a failure shows Retry; clicking it sends again and renders the data", async () => {
        const app = mount(Profile);
        api.requests[0].respond(500, "<h1>down</h1>");
        await settle();

        root.querySelector("button")?.click();
        await nextTick();
        expect(root.textContent).toBe("Loading");
        api.requests[1].respond(200, { id: 1, name: "Ann" });
        await settle();

        expect(root.textContent).toBe("Ann");
        expect(api.requests).toHaveLength(2);
        app.unmount();
    });

    test("a new prop aborts the old request and renders the new one's answer", async () => {
        const id = ref(1);
        const app = mount({ render: () => h(Profile, { id: id.value }) });

        id.value = 2;
        await settle();
        expect(api.requests.map((r) => r.url)).toEqual(["/users/1", "/users/2"]);
        expect(api.requests[0].aborted).toBe(true);

        api.requests[1].respond(200, { id: 2, name: "Bob" });
        await settle();

        expect(root.textContent).toBe("Bob");
        app.unmount();
    });

    test("hiding it with v-if mid-request aborts the request, without warnings", async () => {
        const show = ref(true);
        const app = mount({ render: () => (show.value ? h(Profile) : h("p", "gone")) });

        show.value = false;
        await nextTick();
        api.requests[0].respond(200, { id: 1, name: "Ann" });
        await settle();

        expect(api.requests[0].aborted).toBe(true);
        expect(root.textContent).toBe("gone");
        app.unmount();
    });

    test("two components on the same URL keep their own state", async () => {
        const app = mount({ render: () => [h(Profile), h(Profile)] });

        api.requests[0].respond(200, { id: 1, name: "Ann" });
        await settle();

        expect(root.textContent).toBe("AnnLoading");
        api.requests[1].respond(422, { errors: { id: ["gone"] } });
        await settle();
        expect(root.textContent).toBe("Annid");
        app.unmount();
    });

    test("in KeepAlive, switching away keeps the request going; switching back shows it without refetching", async () => {
        const tab = ref<"profile" | "other">("profile");
        const Other = defineComponent({ render: () => h("p", "other") });
        const app = mount({
            render: () => h(KeepAlive, null, [tab.value === "profile" ? h(Profile) : h(Other)])
        });

        tab.value = "other";
        await nextTick();
        expect(api.requests[0].aborted).toBe(false);
        api.requests[0].respond(200, { id: 1, name: "Ann" });
        await settle();

        tab.value = "profile";
        await nextTick();
        expect(root.textContent).toBe("Ann");
        expect(api.requests).toHaveLength(1);

        app.unmount();
    });

    test("unmounting a KeepAlive aborts the cached component's pending request", async () => {
        const tab = ref<"profile" | "other">("profile");
        const app = mount({
            render: () => h(KeepAlive, null, [tab.value === "profile" ? h(Profile) : h("p", "other")])
        });
        tab.value = "other";
        await nextTick();

        app.unmount();

        expect(api.requests[0].aborted).toBe(true);
    });

    test("with immediate: false, a Save button sends the form and shows the result", async () => {
        const Form = defineComponent({
            setup() {
                const name = ref("Ann");
                const { data, isLoading, execute } = useAxios<User>("/users", { method: "POST", immediate: false });
                return () =>
                    h("div", [
                        h("button", { disabled: isLoading.value, onClick: () => void execute({ data: { name: name.value } }) }, "Save"),
                        h("span", data.value ? `saved #${data.value.id}` : "")
                    ]);
            }
        });
        const app = mount(Form);
        expect(api.requests).toHaveLength(0);

        root.querySelector("button")?.click();
        await nextTick();
        expect(root.querySelector("button")?.disabled).toBe(true);
        expect(api.requests[0].config.method).toBe("post");
        expect(JSON.parse(api.requests[0].config.data as string)).toEqual({ name: "Ann" });

        api.requests[0].respond(201, { id: 7, name: "Ann" });
        await settle();
        expect(root.textContent).toBe("Savesaved #7");
        expect(root.querySelector("button")?.disabled).toBe(false);
        app.unmount();
    });
});

describe("onUnauthenticated in a component", () => {
    test("applies while the component is mounted; the app-wide handler is back after it unmounts", async () => {
        const appWide = vi.fn();
        const inPage = vi.fn();
        onUnauthenticated(appWide);
        const show = ref(true);
        const Page = defineComponent({
            setup() {
                onUnauthenticated(inPage);
                return () => null;
            }
        });
        const app = mount({ render: () => (show.value ? h(Page) : null) });

        readErrorResponse({ response: { status: 401 } });
        show.value = false;
        await nextTick();
        readErrorResponse({ response: { status: 401 } });

        expect(inPage).toHaveBeenCalledTimes(1);
        expect(appWide).toHaveBeenCalledTimes(1);
        app.unmount();
    });

    test("a 401 from the component's own useAxios runs its handler", async () => {
        const handler = vi.fn();
        const app = mount(
            defineComponent({
                setup() {
                    onUnauthenticated(handler);
                    useAxios("/me");
                    return () => null;
                }
            })
        );

        api.requests[0].respond(401, { message: "Unauthenticated." });
        await settle();

        expect(handler).toHaveBeenCalledTimes(1);
        app.unmount();
    });
});

describe("useAsyncAxios in an async setup under Suspense", () => {
    test("renders the data once it resolves, sent through the app's instance", async () => {
        const app = createApp({
            render: () =>
                h(Suspense, null, {
                    default: () =>
                        h(
                            defineComponent({
                                async setup() {
                                    const user = await useAsyncAxios<User>("/users/1");
                                    return () => h("p", user.name);
                                }
                            })
                        ),
                    fallback: () => h("p", "Loading")
                })
        });
        const provided = deferredAxios();
        provideAxiosInstance(app, provided.instance);
        app.mount(root);
        expect(root.textContent).toBe("Loading");

        provided.requests[0].respond(200, { id: 1, name: "Ann" });
        await settle();

        expect(root.textContent).toBe("Ann");
        expect(api.requests).toHaveLength(0);
        app.unmount();
    });
});

describe("useAsyncAxiosGenerator in a component, as the readme shows", () => {
    /** Loads every page into a list, and stops when it unmounts. */
    const List = defineComponent({
        setup() {
            const names = shallowRef<string[]>([]);
            const controller = new AbortController();
            onMounted(async () => {
                try {
                    const pages = useAsyncAxiosGenerator<{ data: string[]; total: number }>("/users", {
                        pageSize: 2,
                        signal: controller.signal
                    });
                    for await (const page of pages) names.value = [...names.value, ...page.data];
                } catch (e: unknown) {
                    if (!axios.isCancel(e)) throw e;
                }
            });
            onUnmounted(() => controller.abort());
            return () => h("ul", names.value.map((name) => h("li", name)));
        }
    });

    test("renders each page as it arrives", async () => {
        const app = mount(List);
        await flush();

        api.requests[0].respond(200, { data: ["ann", "bob"], total: 3 });
        await settle();
        expect(root.textContent).toBe("annbob");

        api.requests[1].respond(200, { data: ["cy"], total: 3 });
        await settle();
        expect(root.textContent).toBe("annbobcy");
        expect(api.requests).toHaveLength(2);
        app.unmount();
    });

    test("unmounting aborts the page in flight and requests no more", async () => {
        const app = mount(List);
        await flush();
        api.requests[0].respond(200, { data: ["ann", "bob"], total: 6 });
        await flush();

        app.unmount();
        await flush();

        expect(api.requests).toHaveLength(2);
        expect(api.requests[1].aborted).toBe(true);
    });
});
