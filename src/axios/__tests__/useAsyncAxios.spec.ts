import { describe, test, expect } from "vitest";
import { setAxiosInstance, useAsyncAxios } from "../";
import { quietConsole, recordingInstance, rejectingInstance } from "./helpers";

quietConsole();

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

    test("the request config is optional", async () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);

        await useAsyncAxios("/x");

        expect(calls[0].url).toBe("/x");
    });

    test("passes the config on as is", async () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);
        const controller = new AbortController();
        const config = { method: "GET", signal: controller.signal };

        await useAsyncAxios("/x", config);

        expect(calls[0].config).toBe(config);
        expect(calls[0].config).not.toHaveProperty("cancelToken");
    });
});
