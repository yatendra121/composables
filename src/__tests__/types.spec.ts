import { describe, expectTypeOf, test } from "vitest";
import { computed, reactive, ref } from "vue";
import { objectToFormData, objectToQueryString } from "../";

// Compile-time checks: `pnpm type-check` fails when one breaks. The bodies never run.
const never = false as boolean;

interface Filters {
    status: number;
    tags: string[];
}

describe("form helper types", () => {
    test("take an object, interface-typed or not, a ref or computed holding one, or nothing", () => {
        if (never) {
            const filters: Filters = { status: 1, tags: [] };
            objectToQueryString(filters);
            objectToQueryString(reactive(filters));
            objectToQueryString(ref(filters));
            objectToQueryString(computed(() => filters));
            objectToQueryString(ref<Filters | null>(null));
            objectToQueryString(null);
            objectToQueryString(undefined);
            objectToFormData(filters, "filter");
            objectToFormData(ref<Filters>());
        }
    });

    test("reject a value that isn't an object", () => {
        if (never) {
            // @ts-expect-error -- a string has no fields to send
            objectToQueryString("status=1");
            // @ts-expect-error -- a number has no fields to send
            objectToFormData(1);
            // @ts-expect-error -- the prefix is a string
            objectToFormData({}, 1);
        }
    });

    test("return FormData and a string", () => {
        expectTypeOf(objectToFormData).returns.toEqualTypeOf<FormData>();
        expectTypeOf(objectToQueryString).returns.toEqualTypeOf<string>();
    });
});
