/**
 * Whether `value` is an object whose fields can be read. It narrows an `unknown` (a
 * response body, a rejection) to something safe to index, without a type assertion.
 */
export const isRecord = (value: unknown): value is Record<PropertyKey, unknown> =>
    typeof value === "object" && value !== null;
