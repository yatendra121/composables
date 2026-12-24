import { afterEach, describe, expect, test } from "vitest";
import axios from "axios";
import { setAxiosInstance, useAsyncAxios } from "../index.js";
import { deferredAxios, flush } from "./helpers.js";

afterEach(() => setAxiosInstance(axios));

describe("useAsyncAxios", () => {
    test("sends through the instance set by setAxiosInstance and resolves with the body", async () => {
        const api = deferredAxios();
        setAxiosInstance(api.instance);

        const user = useAsyncAxios<{ name: string }>("/users", { method: "POST", data: { name: "Ann" } });
        await flush();
        api.requests[0].respond(201, { name: "Ann" });

        await expect(user).resolves.toEqual({ name: "Ann" });
        expect(api.requests[0].config.method).toBe("post");
        expect(JSON.parse(api.requests[0].config.data as string)).toEqual({ name: "Ann" });
    });

    test("rejects with axios's error", async () => {
        const api = deferredAxios();
        setAxiosInstance(api.instance);

        const request = useAsyncAxios("/users");
        await flush();
        api.requests[0].respond(422, { errors: {} });

        await expect(request).rejects.toMatchObject({ response: { status: 422 } });
    });

    test("a signal aborts it, rejecting with a CanceledError", async () => {
        const api = deferredAxios();
        setAxiosInstance(api.instance);
        const controller = new AbortController();

        const request = useAsyncAxios("/users", { signal: controller.signal });
        await flush();
        controller.abort();

        await expect(request).rejects.toSatisfy(axios.isCancel);
        expect(api.requests[0].aborted).toBe(true);
    });

    test("a later setAxiosInstance applies to the next request", async () => {
        const first = deferredAxios();
        const second = deferredAxios();
        setAxiosInstance(first.instance);
        setAxiosInstance(second.instance);

        void useAsyncAxios("/x").catch(() => {});
        await flush();

        expect(first.requests).toHaveLength(0);
        expect(second.requests).toHaveLength(1);
    });

    test("uses axios itself until an instance is set", async () => {
        const api = deferredAxios();
        const adapter = axios.defaults.adapter;
        axios.defaults.adapter = api.instance.defaults.adapter;
        try {
            const request = useAsyncAxios("/x");
            await flush();
            api.requests[0].respond(200, "ok");

            await expect(request).resolves.toBe("ok");
        } finally {
            axios.defaults.adapter = adapter;
        }
    });
});
