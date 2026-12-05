// @vitest-environment node
import { describe, test, expect } from "vitest";
import { createSSRApp, defineComponent, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { objectToFormData, objectToQueryString } from "../";
import { setAxiosInstance, useAsyncAxios, useAsyncAxiosGenerator, useAxios } from "../axios";
import { recordingInstance } from "../axios/__tests__/helpers";

// Runs without jsdom: no window, document or storage, as on a server or in a worker.
describe("in Node, with no DOM", () => {
    test("there really is no DOM here", () => {
        expect(typeof window).toBe("undefined");
        expect(typeof document).toBe("undefined");
    });

    test("the form helpers work", () => {
        expect(objectToQueryString({ a: 1, when: new Date(0) })).toBe("a=1&when=1970-01-01T00%3A00%3A00.000Z");
        const fd = objectToFormData({ a: 1, file: new Blob(["x"]) });
        expect(fd.get("a")).toBe("1");
        expect(fd.get("file")).toBeInstanceOf(Blob);
    });

    test("useAxios outside a server render, as in a script, sends its request", async () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);

        const { execute } = useAxios("/x");
        await execute();

        expect(calls).toHaveLength(2);
    });

    test("useAsyncAxios and the generator work", async () => {
        setAxiosInstance(recordingInstance({ data: [], total: 0 }).instance);

        await expect(useAsyncAxios("/x")).resolves.toEqual({ data: [], total: 0 });
        const pages = [];
        for await (const page of useAsyncAxiosGenerator("/x", { delay: 1 })) pages.push(page);
        expect(pages).toHaveLength(1);
    });

    test("a server render with useAxios sends nothing and renders the loading state", async () => {
        const { instance, calls } = recordingInstance({ name: "Ann" });
        setAxiosInstance(instance);
        const App = defineComponent({
            setup() {
                const { isLoading } = useAxios("/me");
                return () => h("p", isLoading.value ? "loading" : "done");
            }
        });

        await expect(renderToString(createSSRApp(App))).resolves.toBe("<p>loading</p>");
        expect(calls).toHaveLength(0);
    });
});
