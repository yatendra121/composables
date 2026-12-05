import { isRecord } from "./isRecord";

// A ref is read through the flag Vue's own isRef() checks, the same in every Vue 3 release,
// instead of importing unref(): this entry doesn't import vue, so an app without Vue can
// use the form helpers, as the optional peer dependency promises.
const unref = (value: unknown): unknown =>
    isRecord(value) && value.__v_isRef === true ? value.value : value;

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
    // object twice side by side is fine, only one inside itself is a cycle. A cycle through
    // reactive() or readonly() proxies is caught too: it comes back to the same proxy.
    ancestors: Set<object> = new Set()
): void => {
    ancestors.add(obj);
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
            if (ancestors.has(value)) {
                throw new TypeError(`Can't convert a circular structure: ${key} contains itself`);
            }
            walk(value, key, visit, ancestors);
        } else if (typeof value === "function" || typeof value === "symbol") {
            // Not data: a function would be sent as its source code.
        } else if (value || value === 0 || value === false) {
            visit(key, String(value));
        }
    }

    ancestors.delete(obj);
};

// Inputs are typed `object`, not `Record<string, unknown>`: a value typed with an
// `interface` has no index signature and would not be assignable to a Record. A ref is an
// object too, so a ref holding the form fits without naming Vue's types.

/** The object to walk: `input`, or the value of a ref holding it; `{}` for nothing. */
const toObject = (input: unknown): object => {
    const value = unref(input);
    return isRecord(value) ? value : {};
};

/**
 * Converts an object, or a ref holding one, to `FormData`. With a `prefix`, top-level
 * keys are nested under it (`user[name]`). `null` or `undefined`, such as a form that
 * hasn't loaded, gives an empty `FormData`.
 *
 * @example
 * ```ts
 * objectToFormData({ name: 'Ann', avatar: file, tags: ['a'] })
 * // name=Ann, avatar=<file>, tags[0]=a
 * ```
 */
export const objectToFormData = (obj: object | null | undefined, prefix?: string): FormData => {
    const fd = new FormData();
    walk(toObject(obj), prefix, (key, value) => fd.append(key, value));
    return fd;
};

/**
 * Converts an object, or a ref holding one, to a URL-encoded query string, without a
 * leading `?`. With a `prefix`, top-level keys are nested under it (`filter[status]=1`).
 * `null` or `undefined` gives `""`.
 *
 * @example
 * ```ts
 * objectToQueryString({ search: 'jo', filter: { status: 1 } })
 * // "search=jo&filter%5Bstatus%5D=1", that is search=jo&filter[status]=1
 * ```
 */
export const objectToQueryString = (obj: object | null | undefined, prefix?: string): string => {
    const pairs: string[] = [];
    walk(toObject(obj), prefix, (key, value) => {
        // A query string can't carry a file, so a Blob is left out.
        if (typeof value === "string") {
            pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
        }
    });
    return pairs.join("&");
};
