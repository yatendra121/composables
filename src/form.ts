/**
 * Calls `visit` for every value in `obj` that can be sent, with its bracketed key
 * (`user[address][city]`, `ids[0]`):
 * - nested objects and arrays are walked
 * - a valid Date is sent as its ISO string; an invalid one is left out
 * - a Blob or File is passed through
 * - strings, numbers, bigints and booleans are sent, `0` and `false` included; `NaN` is not
 * - `null` is an empty string
 * - anything else (`undefined`, functions) is left out
 */
const walk = (obj: object, prefix: string, visit: (key: string, value: string | Blob) => void): void => {
    for (const [property, value] of Object.entries(obj)) {
        const key = prefix ? `${prefix}[${property}]` : property;

        if (value instanceof Date) {
            if (!Number.isNaN(value.getTime())) visit(key, value.toISOString());
        } else if (typeof Blob !== "undefined" && value instanceof Blob) {
            visit(key, value);
        } else if (typeof value === "object" && value !== null) {
            walk(value, key, visit);
        } else if (value === null) {
            visit(key, "");
        } else if (
            typeof value === "boolean" ||
            typeof value === "bigint" ||
            (typeof value === "number" && !Number.isNaN(value)) ||
            typeof value === "string"
        ) {
            visit(key, String(value));
        }
    }
};

/**
 * Converts an object, such as a form's values, to `FormData`, for a request that uploads
 * files. `""` and `null` are sent as an empty string, so the server sees that the user
 * cleared the field. `undefined` and an empty array aren't sent.
 *
 * @example
 * ```ts
 * objectToFormData({ name: 'Ann', avatar: file, tags: ['a'] })
 * // name=Ann, avatar=<file>, tags[0]=a
 * ```
 */
export const objectToFormData = (obj: object): FormData => {
    const formData = new FormData();
    walk(obj, "", (key, value) => formData.append(key, value));
    return formData;
};

/**
 * Converts an object, such as a list's filters, to a URL-encoded query string, without a
 * leading `?`. Empty values (`""` and `null`) and files are left out.
 *
 * @example
 * ```ts
 * objectToQueryString({ search: 'jo', filter: { status: 0 } })
 * // "search=jo&filter%5Bstatus%5D=0", that is search=jo&filter[status]=0
 * ```
 */
export const objectToQueryString = (obj: object): string => {
    const pairs: string[] = [];
    walk(obj, "", (key, value) => {
        if (typeof value !== "string" || value === "") return;
        pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
    });
    return pairs.join("&");
};
