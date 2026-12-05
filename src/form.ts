import { toRaw, unref } from "vue";
import { isRecord } from "./isRecord";

import type { MaybeRef } from "vue";

const isValidDate = (value: Date) => !Number.isNaN(value.getTime());

// `typeof` first, so a runtime without a global Blob doesn't throw.
const isBlob = (value: unknown): value is Blob =>
    typeof Blob !== "undefined" && value instanceof Blob;

/**
 * Walks `obj` depth first and calls `visit` for every value that is sent, with its
 * bracketed key (`user[address][city]`, `ids[0]`). Both helpers use it, so they agree on
 * what is sent:
 * - a valid Date becomes its ISO string; an invalid one is left out
 * - a Blob or File is passed through as is
 * - nested objects and arrays are walked; an empty one adds nothing
 * - `null`, `undefined`, `""` and `NaN` are left out; `0` and `false` are sent
 * - functions and symbols are left out, as `JSON.stringify` does
 * - an object that contains itself throws a `TypeError` naming the key, as
 *   `JSON.stringify` does, instead of overflowing the stack
 * - a ref is read through, at any depth, so `{ name }` with `const name = ref("")`
 *   sends the name, not the ref's internals
 * Only own enumerable keys are read. A `reactive()` object is read like a plain one.
 */
const walk = (
    obj: object,
    prefix: string | undefined,
    visit: (key: string, value: string | Blob) => void,
    // The objects being walked, from the top down to `obj`. Only ancestors: the same
    // object twice side by side is fine, only one inside itself is a cycle. Raw, so an
    // object and its reactive() proxy count as one.
    ancestors: Set<object> = new Set()
): void => {
    ancestors.add(toRaw(obj));
    // Own enumerable string keys, as `for...in` with `hasOwn` would read. Annotated, so
    // the `any` Object.entries returns for an `object` becomes `unknown`.
    const entries: [string, unknown][] = Object.entries(obj);

    for (const [property, raw] of entries) {
        const key = prefix ? `${prefix}[${property}]` : property;
        const value = unref(raw);

        if (value instanceof Date) {
            if (isValidDate(value)) visit(key, value.toISOString());
        } else if (isBlob(value)) {
            // Covers File too: FormData keeps a File's own name.
            visit(key, value);
        } else if (isRecord(value)) {
            if (ancestors.has(toRaw(value))) {
                throw new TypeError(`Can't convert a circular structure: ${key} contains itself`);
            }
            walk(value, key, visit, ancestors);
        } else if (typeof value === "function" || typeof value === "symbol") {
            // Not data: a function would be sent as its source code.
        } else if (value || value === 0 || value === false) {
            visit(key, String(value));
        }
    }

    ancestors.delete(toRaw(obj));
};

// Inputs are typed `object`, not `Record<string, unknown>`: a value typed with an
// `interface` has no index signature and would not be assignable to a Record.

/**
 * Converts an object, or a ref holding one, to `FormData`. With a `prefix`, top-level
 * keys are nested under it (`user[name]`). `null` or `undefined`, such as a form that
 * hasn't loaded, gives an empty `FormData`.
 */
export const objectToFormData = (obj: MaybeRef<object | null | undefined>, prefix?: string): FormData => {
    const fd = new FormData();
    walk(unref(obj) ?? {}, prefix, (key, value) => fd.append(key, value));
    return fd;
};

/**
 * Converts an object, or a ref holding one, to a URL-encoded query string, without a
 * leading `?`. With a `prefix`, top-level keys are nested under it (`filter[status]=1`).
 * `null` or `undefined` gives `""`.
 */
export const objectToQueryString = (obj: MaybeRef<object | null | undefined>, prefix?: string): string => {
    const pairs: string[] = [];
    walk(unref(obj) ?? {}, prefix, (key, value) => {
        // A query string can't carry a file, so a Blob is left out.
        if (typeof value === "string") {
            pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
        }
    });
    return pairs.join("&");
};
