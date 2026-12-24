import { describe, expect, test } from "vitest";
import * as entry from "../index.js";

// A name added or dropped here is a change to the public API, so it should be on purpose.
describe("@qnx/composables", () => {
    test("exports the composables, the form helpers and @qnx/client's response classes", () => {
        expect(Object.keys(entry).sort()).toEqual([
            "ApiErrorResponse",
            "ApiResponse",
            "ApiSuccessResponse",
            "isApiErrorResponse",
            "objectToFormData",
            "objectToQueryString",
            "readErrorResponse",
            "setAxiosInstance",
            "useAsyncAxios",
            "useAxios"
        ]);
    });
});
