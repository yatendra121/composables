import { describe, expectTypeOf, test } from "vitest";
import { computed, reactive, readonly, ref } from "vue";
import type { Ref } from "vue";
import type { UseAxiosReturn } from "../index.js";
import { objectToFormData, objectToQueryString, readErrorResponse, useAsyncAxios, useAxios } from "../index.js";

// Compile-time checks: `pnpm type-check` fails when one breaks. The bodies never run.
const never = false as boolean;

interface Filters {
    status: number;
    tags: string[];
}

describe("types", () => {
    test("the form helpers take any object, interface-typed or reactive", () => {
        if (never) {
            const filters: Filters = { status: 1, tags: [] };
            objectToQueryString(filters);
            objectToFormData(reactive(filters));
            // @ts-expect-error -- a string has no fields to send
            objectToQueryString("status=1");
        }
        expectTypeOf(objectToFormData).returns.toEqualTypeOf<FormData>();
        expectTypeOf(objectToQueryString).returns.toEqualTypeOf<string>();
    });

    test("useAsyncAxios resolves with the body type, unknown by default", () => {
        if (never) {
            expectTypeOf(useAsyncAxios<Filters>("/x")).toEqualTypeOf<Promise<Filters>>();
            expectTypeOf(useAsyncAxios("/x")).toEqualTypeOf<Promise<unknown>>();
        }
    });

    test("useAxios takes any string URL, but not one that may be missing", () => {
        if (never) {
            useAxios(ref("/x"));
            useAxios(readonly(ref("/x")));
            useAxios(computed(() => "/x"));
            useAxios(() => "/x");
            // @ts-expect-error -- wait for the value with immediate: false instead
            useAxios(() => undefined as string | undefined);
        }
    });

    test("bodies are unknown until given a type, and data and execute() may be undefined", () => {
        if (never) {
            const { data, execute } = useAxios<Filters>("/x");
            expectTypeOf(data.value).toEqualTypeOf<Filters | undefined>();
            expectTypeOf(execute({ params: { page: 1 } })).toEqualTypeOf<Promise<Filters | undefined>>();
            expectTypeOf(useAxios("/x").data.value).toEqualTypeOf<unknown>();
            expectTypeOf(readErrorResponse<{ detail: string }>(0).data).toEqualTypeOf<{ detail: string }>();
        }
    });

    test("UseAxiosReturn has the same defaults as useAxios", () => {
        if (never) {
            expectTypeOf(useAxios("/x")).toEqualTypeOf<UseAxiosReturn>();
            expectTypeOf(useAxios<Filters>("/x")).toEqualTypeOf<UseAxiosReturn<Filters>>();
        }
    });

    test("error has the response without a type guard, and is still an Error", () => {
        if (never) {
            const { error } = useAxios("/x");
            expectTypeOf(error.value?.response?.status).toEqualTypeOf<number | undefined>();
            expectTypeOf(error).toExtend<Ref<Error | undefined>>();
        }
    });

    test("useAxios takes no url or signal in its config", () => {
        if (never) {
            // @ts-expect-error -- the URL is the first argument
            useAxios("/a", { url: "/b" });
            // @ts-expect-error -- abort() aborts it
            useAxios("/a", { signal: new AbortController().signal });
        }
    });
});
