// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import axios from "axios";
import { defineComponent, h, nextTick, onServerPrefetch, ref } from "vue";
import { renderToString } from "vue/server-renderer";
import { setAxiosInstance, useAxios } from "../index.js";
import { deferredAxios, flush } from "./helpers.js";

let api: ReturnType<typeof deferredAxios>;

beforeEach(() => {
    api = deferredAxios();
    setAxiosInstance(api.instance);
    vi.spyOn(console, "warn");
});

afterEach(() => {
    expect(console.warn).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    setAxiosInstance(axios);
});

test("on the server, renders the loading state and leaves no watcher behind", async () => {
    const id = ref(1);
    const Page = defineComponent(() => {
        const { isLoading } = useAxios(() => `/users/${id.value}`);
        return () => h("p", isLoading.value ? "Loading" : "Done");
    });

    expect(await renderToString(h(Page))).toBe("<p>Loading</p>");

    id.value = 2;
    await nextTick();
    await flush();
    expect(api.requests.map(({ url }) => url)).toEqual(["/users/1"]);
});

test("onServerPrefetch waits for execute(), so the server renders the data", async () => {
    const Page = defineComponent(() => {
        const { data, execute } = useAxios<string>("/name", { immediate: false });
        onServerPrefetch(() => execute());
        return () => h("p", data.value);
    });

    const html = renderToString(h(Page));
    await flush();
    api.requests[0].respond(200, "Ann");

    expect(await html).toBe("<p>Ann</p>");
});
