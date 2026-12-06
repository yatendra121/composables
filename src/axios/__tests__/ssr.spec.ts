import { describe, test, expect, vi } from "vitest";
import { createApp, createSSRApp, defineComponent, effectScope, h, nextTick, onServerPrefetch } from "vue";
import { renderToString } from "vue/server-renderer";
import { setAxiosInstance, useAxios } from "../";
import { flush, quietConsole, recordingInstance } from "./helpers";

quietConsole();

/** A component that shows a user once `useAxios` has loaded it. */
const Profile = defineComponent({
    setup() {
        const { data, isLoading } = useAxios<{ name: string }>("/me");
        return () => h("p", isLoading.value ? "loading" : (data.value?.name ?? "none"));
    }
});

describe("server rendering", () => {
    test("useAxios sends nothing on the server and renders the loading state", async () => {
        const { instance, calls } = recordingInstance({ name: "Ann" });
        setAxiosInstance(instance);

        const html = await renderToString(createSSRApp(Profile));

        expect(html).toBe("<p>loading</p>");
        expect(calls).toHaveLength(0);
    });

    test("hydrates without a mismatch, then the client sends the request once", async () => {
        const { instance, calls } = recordingInstance({ name: "Ann" });
        setAxiosInstance(instance);
        const html = await renderToString(createSSRApp(Profile));

        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const container = document.createElement("div");
        container.innerHTML = html;
        createSSRApp(Profile).mount(container);

        expect(warn).not.toHaveBeenCalled();
        expect(calls).toHaveLength(1);
        await flush();
        await nextTick();
        expect(container.innerHTML).toBe("<p>Ann</p>");
    });

    test("execute() called on the server, as in onServerPrefetch, still sends", async () => {
        const { instance, calls } = recordingInstance({ name: "Ann" });
        setAxiosInstance(instance);
        const Prefetched = defineComponent({
            setup() {
                const { data, execute } = useAxios<{ name: string }>("/me", { immediate: false });
                onServerPrefetch(() => execute());
                return () => h("p", data.value?.name ?? "none");
            }
        });

        const html = await renderToString(createSSRApp(Prefetched));

        expect(html).toBe("<p>Ann</p>");
        expect(calls).toHaveLength(1);
    });

    test("a getter URL on the server sends nothing either", async () => {
        const { instance, calls } = recordingInstance({});
        setAxiosInstance(instance);
        const Dynamic = defineComponent({
            props: { id: { type: Number, default: 1 } },
            setup(props) {
                useAxios(() => `/users/${props.id}`);
                return () => h("p");
            }
        });

        await renderToString(createSSRApp(Dynamic));

        expect(calls).toHaveLength(0);
    });
});

describe("not server rendering", () => {
    test("a client app's runWithContext isn't mistaken for a server render", () => {
        const { instance, calls } = recordingInstance({});
        setAxiosInstance(instance);

        createApp({ render: () => null }).runWithContext(() => {
            const scope = effectScope();
            scope.run(() => useAxios("/x"));
            scope.stop();
        });

        expect(calls).toHaveLength(1);
    });

    test("a component mounted on the client sends right away", () => {
        const { instance, calls } = recordingInstance({ name: "Ann" });
        setAxiosInstance(instance);

        const app = createApp(Profile);
        app.mount(document.createElement("div"));
        app.unmount();

        expect(calls).toHaveLength(1);
    });
});

