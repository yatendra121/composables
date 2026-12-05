// @vitest-environment node
import { describe, expect, test, vi } from "vitest";

// vue is an optional peer dependency: an app without it can still use the form helpers.
// Any import of vue from the root entry fails here.
vi.mock("vue", () => {
    throw new Error("the root entry imported vue");
});

describe("@qnx/composables without vue installed", () => {
    test("loads, and the form helpers work", async () => {
        const { objectToFormData, objectToQueryString } = await import("../");

        expect(objectToQueryString({ a: 1, tags: ["x"] })).toBe("a=1&tags%5B0%5D=x");
        expect(objectToFormData({ a: 1 }).get("a")).toBe("1");
    });
});
