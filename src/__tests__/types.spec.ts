import { describe, expectTypeOf, test } from "vitest";
import { reactive } from "vue";
import type { Ref } from "vue";
import type { UseAxiosReturn } from "../";
import { objectToFormData, objectToQueryString, useAsyncAxios, useAxios } from "../";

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
