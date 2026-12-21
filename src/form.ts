/**
 * Calls `visit` for every value in `obj` that is sent, with its bracketed key
 * (`user[address][city]`, `ids[0]`):
 * - nested objects and arrays are walked
 * - a valid Date is sent as its ISO string; an invalid one is left out
 * - a Blob or File is passed through
 * - strings, numbers, bigints and booleans are sent, `0` and `false` included; `""` and
 *   `NaN` are not
 * - anything else (`null`, `undefined`, functions) is left out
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
        } else if (
            typeof value === "boolean" ||
            typeof value === "bigint" ||
            (typeof value === "number" && !Number.isNaN(value)) ||
            (typeof value === "string" && value !== "")
        ) {
            visit(key, String(value));
        }
    }
};

/**
 * Converts an object, such as a form's values, to `FormData`, for a request that uploads
 * files. An empty value isn't sent, so a field the user cleared isn't in the request.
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
 * Converts an object to a URL-encoded query string, without a leading `?`. Files are
 * left out.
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
        if (typeof value === "string") pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
    });
    return pairs.join("&");
};
