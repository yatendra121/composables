import { describe, test, expect, expectTypeOf, beforeEach } from "vitest";
import axios from "axios";
import {
    createApp,
    createSSRApp,
    defineComponent,
    effectScope,
    h,
    nextTick,
    onServerPrefetch,
    provide,
    ref
} from "vue";
import { renderToString } from "vue/server-renderer";
import type { AxiosInstance } from "axios";
import type { InjectionKey } from "vue";
import {
    axiosInstanceKey,
    getAxiosInstance,
    provideAxiosInstance,
    setAxiosInstance,
    useAsyncAxios,
    useAsyncAxiosGenerator,
    useAxios
} from "../";
import { flush, quietConsole, recordingInstance } from "./helpers";

quietConsole();

/** Mounts a component whose setup runs `setup` in an app given `instance`. */
function mountWith(instance: AxiosInstance, setup: () => unknown) {
    let result: unknown;
    const app = createApp({
        setup() {
            result = setup();
            return () => null;
        }
    });
    provideAxiosInstance(app, instance);
    app.mount(document.createElement("div"));
    return { app, result };
}

describe("provideAxiosInstance", () => {
    let global: ReturnType<typeof recordingInstance>;
    beforeEach(() => {
        global = recordingInstance({ from: "global" });
        setAxiosInstance(global.instance);
    });

    test("useAxios in the app's components uses the app's instance, not the global one", () => {
        const own = recordingInstance({ from: "app" });

        const { app } = mountWith(own.instance, () => useAxios("/me"));

        expect(own.calls.map((c) => c.url)).toEqual(["/me"]);
        expect(global.calls).toHaveLength(0);
        app.unmount();
    });

    test("execute() called later, from an event handler, still uses the app's instance", async () => {
        const own = recordingInstance({ from: "app" });
        const { app, result } = mountWith(own.instance, () => useAxios("/save", { immediate: false }));

        // Outside setup: inject() wouldn't work here.
        await expect((result as ReturnType<typeof useAxios>).execute()).resolves.toEqual({ from: "app" });

        expect(own.calls).toHaveLength(1);
        expect(global.calls).toHaveLength(0);
        app.unmount();
    });

    test("a getter URL's refetch uses the app's instance", async () => {
        const own = recordingInstance({});
        const id = ref(1);
        const { app } = mountWith(own.instance, () => useAxios(() => `/users/${id.value}`));

        id.value = 2;
        await nextTick();

        expect(own.calls.map((c) => c.url)).toEqual(["/users/1", "/users/2"]);
        expect(global.calls).toHaveLength(0);
        app.unmount();
    });

    test("useAsyncAxios in setup uses the app's instance; outside any app, the global one", async () => {
        const own = recordingInstance({ from: "app" });
        let inSetup: Promise<unknown> | undefined;
        const { app } = mountWith(own.instance, () => {
            inSetup = useAsyncAxios("/a");
        });

        await expect(inSetup).resolves.toEqual({ from: "app" });
        await expect(useAsyncAxios("/b")).resolves.toEqual({ from: "global" });
        app.unmount();
    });

    test("a generator made in setup uses the app's instance for every page, even read after awaits", async () => {
        const own = recordingInstance({ data: [1], total: 3 });
        const { app, result } = mountWith(own.instance, () =>
            useAsyncAxiosGenerator("/list", { pageSize: 1 })
        );
        await flush();

        for await (const _page of result as AsyncGenerator<unknown>) await flush();

        expect(own.calls).toHaveLength(3);
        expect(global.calls).toHaveLength(0);
        app.unmount();
    });

    test("two apps each use their own instance", () => {
        const first = recordingInstance({});
        const second = recordingInstance({});

        const a = mountWith(first.instance, () => useAxios("/first"));
        const b = mountWith(second.instance, () => useAxios("/second"));

        expect(first.calls.map((c) => c.url)).toEqual(["/first"]);
        expect(second.calls.map((c) => c.url)).toEqual(["/second"]);
        a.app.unmount();
        b.app.unmount();
    });

    test("concurrent server renders each send with their own request's instance", async () => {
        const Page = defineComponent({
            setup() {
                const { data, execute } = useAxios<{ user: string }>("/me", { immediate: false });
                onServerPrefetch(() => execute());
                return () => h("p", data.value?.user);
            }
        });
        const render = (user: string) => {
            const app = createSSRApp(Page);
            // As a server would, with the visitor's cookie on each request's instance.
            provideAxiosInstance(app, recordingInstance({ user }).instance);
            return renderToString(app);
        };

        const pages = await Promise.all([render("ann"), render("bob"), render("cy")]);

        expect(pages).toEqual(["<p>ann</p>", "<p>bob</p>", "<p>cy</p>"]);
        expect(global.calls).toHaveLength(0);
    });

    test("a config creates an instance; an instance is used as is", () => {
        const app = createApp({ render: () => null });
        const created = provideAxiosInstance(app, { baseURL: "/api" });
        expect(created.defaults.baseURL).toBe("/api");

        const mine = axios.create();
        expect(provideAxiosInstance(createApp({ render: () => null }), mine)).toBe(mine);
    });

    test("getAxiosInstance() returns the app's instance in setup and runWithContext, the global one elsewhere", () => {
        const own = recordingInstance({});
        const app = createApp({ render: () => null });
        provideAxiosInstance(app, own.instance);

        expect(app.runWithContext(() => getAxiosInstance())).toBe(own.instance);
        expect(getAxiosInstance()).toBe(global.instance);
    });

    test("a component can give its children their own instance with provide(axiosInstanceKey)", () => {
        const appWide = recordingInstance({});
        const section = recordingInstance({});
        const Child = defineComponent({
            setup() {
                useAxios("/child");
                return () => null;
            }
        });
        const Section = defineComponent({
            setup() {
                provide(axiosInstanceKey, section.instance);
                return () => h(Child);
            }
        });
        const app = createApp({ render: () => [h(Child), h(Section)] });
        provideAxiosInstance(app, appWide.instance);
        app.mount(document.createElement("div"));

        expect(appWide.calls).toHaveLength(1);
        expect(section.calls).toHaveLength(1);
        app.unmount();
    });

    test("a global instance set after a component made its useAxios still applies when no app provides one", async () => {
        const scope = effectScope();
        const { execute } = scope.run(() => useAxios("/x", { immediate: false }))!;
        const later = recordingInstance({ from: "later" });
        setAxiosInstance(later.instance);

        await expect(execute()).resolves.toEqual({ from: "later" });
        scope.stop();
    });

    test("axiosInstanceKey is typed for an AxiosInstance", () => {
        expectTypeOf(axiosInstanceKey).toEqualTypeOf<InjectionKey<AxiosInstance>>();
    });
});
