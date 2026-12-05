import { describe, expect, test, vi } from "vitest";
import axios from "axios";
import * as root from "../";
import * as axiosEntry from "../axios";

// What `@qnx/composables` and `@qnx/composables/axios` hand an app at runtime. A name
// added or dropped here is a change to the public API, so it should be on purpose.
describe("public exports", () => {
    test("@qnx/composables: the form helpers and @qnx/client's classes", () => {
        expect(Object.keys(root).sort()).toEqual([
            "ApiErrorResponse",
            "ApiResponse",
            "ApiSuccessResponse",
            "isApiErrorResponse",
            "objectToFormData",
            "objectToQueryString"
        ]);
    });

    test("@qnx/composables/axios: the composables, the error helpers and the instance setup", () => {
        expect(Object.keys(axiosEntry).sort()).toEqual([
            "axiosInstanceKey",
            "getAxiosInstance",
            "onUnauthenticated",
            "provideAxiosInstance",
            "readErrorResponse",
            "setAxiosInstance",
            "useAsyncAxios",
            "useAsyncAxiosGenerator",
            "useAxios"
        ]);
    });

    test("each export is the kind of value its name promises", () => {
        for (const [name, value] of Object.entries({ ...root, ...axiosEntry })) {
            if (name === "axiosInstanceKey") expect(typeof value).toBe("symbol");
            else expect(typeof value, name).toBe("function");
        }
    });

    test("importing the axios entry does nothing, so a bundler can drop what an app doesn't use", async () => {
        vi.resetModules();
        const create = vi.spyOn(axios, "create");
        try {
            const { getAxiosInstance } = await import("../axios");
            expect(create).not.toHaveBeenCalled();

            // The default instance is made on first use instead.
            expect(getAxiosInstance()).toBe(getAxiosInstance());
            expect(create).toHaveBeenCalledTimes(1);
        } finally {
            create.mockRestore();
        }
    });
});
