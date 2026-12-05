import { describe, test, expect, vi } from "vitest";
import axios from "axios";
import type { AxiosInstance } from "axios";
import { setAxiosInstance, useAsyncAxios } from "../";
import { flush, quietConsole, recordingInstance, rejectingInstance } from "./helpers";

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

    test("passes a provided cancel token through to the request config", async () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);
        const source = axios.CancelToken.source();

        await useAsyncAxios("/x", { method: "GET" }, { cancelToken: source });

        expect(calls[0].config.cancelToken).toBe(source.token);
    });

    test("the request config is optional", async () => {
        const { instance } = recordingInstance({ ok: true });
        setAxiosInstance(instance);

        await expect(useAsyncAxios("/x")).resolves.toEqual({ ok: true });
    });

    test("keeps a cancelToken passed in the config", async () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);
        const caller = axios.CancelToken.source();

        await useAsyncAxios("/x", { cancelToken: caller.token });

        expect(calls[0].config.cancelToken).toBe(caller.token);
    });

    test.each(["config", "option"] as const)(
        "with a config cancelToken and option.cancelToken, the %s one cancels",
        async (which) => {
            const sent: Array<{ reason?: { message?: string } }> = [];
            // Never settles, so the link stays in place while the cancel propagates.
            setAxiosInstance(
                vi.fn((_url: string, config: { cancelToken: never }) => {
                    sent.push(config.cancelToken);
                    return new Promise(() => {});
                }) as unknown as AxiosInstance
            );
            const config = axios.CancelToken.source();
            const option = axios.CancelToken.source();

            void useAsyncAxios("/x", { cancelToken: config.token }, { cancelToken: option });
            (which === "config" ? config : option).cancel(which);
            await flush();

            expect(sent[0].reason?.message).toBe(which);
        }
    );

    test("stops following both tokens once the request settles", async () => {
        const { instance } = recordingInstance({ ok: true });
        setAxiosInstance(instance);
        const config = axios.CancelToken.source();
        const option = axios.CancelToken.source();
        const spies = [vi.spyOn(config.token, "unsubscribe"), vi.spyOn(option.token, "unsubscribe")];

        await useAsyncAxios("/x", { cancelToken: config.token }, { cancelToken: option });

        for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    });

    test("sends no cancelToken unless one is given", async () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);

        await useAsyncAxios("/x", { method: "GET" });

        expect(calls[0].config).not.toHaveProperty("cancelToken");
    });

    test("passes a signal in the config on as is", async () => {
        const { instance, calls } = recordingInstance({ ok: true });
        setAxiosInstance(instance);
        const controller = new AbortController();

        await useAsyncAxios("/x", { signal: controller.signal });

        expect(calls[0].config.signal).toBe(controller.signal);
    });
});
