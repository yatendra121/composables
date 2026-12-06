import { describe, test, expect, expectTypeOf, vi, beforeEach, afterEach } from "vitest";
import type { ApiErrorResponseValue } from "@qnx/client";
import type { AxiosError } from "axios";
import { readErrorResponse } from "../errorResponse";

/** Build a minimal AxiosError carrying a server response. */
function responseError<T>(status: number, data: T, message = "request failed"): AxiosError<T> {
    return {
        message,
        response: { status, statusText: `status-${status}`, data }
    } as unknown as AxiosError<T>;
}

/** Build a minimal AxiosError with no server response (network failure). */
function networkError(message = "Network Error"): AxiosError {
    return { message, response: undefined } as unknown as AxiosError;
}

describe("readErrorResponse", () => {
    beforeEach(() => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "error").mockImplementation(() => {});
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test("captures the body and status for a 400 response", () => {
        const body = { errors: { email: ["required"] } };

        const { status, statusText, data } = readErrorResponse(
            responseError(400, body)
        );

        expect(status).toBe(400);
        expect(statusText).toBe("status-400");
        expect(data).toEqual(body);
    });

    test("captures the body for a 422 response", () => {
        const body = { message: "Unprocessable" };

        const { status, data } = readErrorResponse(responseError(422, body));

        expect(status).toBe(422);
        expect(data).toEqual(body);
    });

    test("keeps the original axios error as the cause of a thrown error", () => {
        const original = responseError(500, { message: "x" }, "boom");

        expect(() => readErrorResponse(original)).toThrow(expect.objectContaining({ cause: original }));
    });

    test.each([403, 404, 409, 429, 500])(
        "captures a @qnx/response error body (it has an errorCode) for status %i",
        (code) => {
            const body = { errorCode: "conflict", error: "Email is taken.", errors: {} };

            const { status, data } = readErrorResponse(responseError(code, body));

            expect(status).toBe(code);
            expect(data).toEqual(body);
        }
    );

    test("a 401 is an error like any other: no handler runs, an error body is read", () => {
        const body = { errorCode: "unauthenticated", message: "Unauthenticated." };

        const { status, data } = readErrorResponse(responseError(401, body));

        expect(status).toBe(401);
        expect(data).toEqual(body);
        expect(console.warn).not.toHaveBeenCalled();
    });

    test("a 401 without a @qnx/response body throws, as a 500 does", () => {
        const original = responseError(401, { message: "Unauthenticated." });

        expect(() => readErrorResponse(original)).toThrow(expect.objectContaining({ cause: original }));
    });

    test.each([
        ["an HTML page", "<html>Bad Gateway</html>"],
        ["a body without errorCode", { message: "x" }],
        ["a non-string errorCode", { errorCode: 502 }]
    ])("throws for a 502 with %s", (_label, body) => {
        expect(() => readErrorResponse(responseError(502, body, "boom"))).toThrow("boom");
    });

    test.each([403, 404, 405, 500])(
        "throws with the error message for unhandled status %i",
        (status) => {
            expect(() => readErrorResponse(responseError(status, {}, "boom"))).toThrow("boom");
        }
    );

    test.each([
        ["undefined", undefined, "undefined"],
        ["null", null, "null"],
        ["a string", "nope", "nope"]
    ])("throws a normal Error when rejected with %s", (_label, value, message) => {
        let thrown: unknown;
        try {
            readErrorResponse(value);
        } catch (e) {
            thrown = e;
        }

        expect(thrown).toBeInstanceOf(Error);
        expect(thrown).not.toBeInstanceOf(TypeError);
        expect(thrown).toMatchObject({ message });
        expect((thrown as Error).cause).toBe(value);
    });

    test("accepts the unknown value of a catch clause, typed by an explicit T", () => {
        const body = { errorCode: "conflict", error: "Taken." };
        let caught: unknown;
        try {
            throw responseError(409, body);
        } catch (e) {
            caught = e;
        }

        const { data } = readErrorResponse<typeof body>(caught);

        expectTypeOf(data).toEqualTypeOf<typeof body>();
        expect(data).toEqual(body);
    });

    test("types the body of an unknown error as a @qnx/response error by default", () => {
        const caught: unknown = responseError(409, { errorCode: "conflict" });

        expectTypeOf(readErrorResponse(caught).data).toEqualTypeOf<ApiErrorResponseValue>();
    });

    test("still infers the body type from a typed AxiosError", () => {
        const { data } = readErrorResponse(responseError(400, { errors: { a: ["x"] } }));

        expectTypeOf(data).toEqualTypeOf<{ errors: { a: string[] } }>();
    });

    test("a response without a numeric status is treated as no response", () => {
        const odd = { message: "odd", response: { data: { errorCode: "x" } } };

        expect(() => readErrorResponse(odd)).toThrow("odd");
    });

    test("a missing statusText reads as an empty string", () => {
        const { statusText } = readErrorResponse({ response: { status: 422, data: {} } });

        expect(statusText).toBe("");
    });

    test("throws, without logging, when there is no response (network error)", () => {
        const errorSpy = vi.spyOn(console, "error");

        expect(() => readErrorResponse(networkError("offline"))).toThrow("offline");
        // The caller gets the error; logging it too would print every offline request twice.
        expect(errorSpy).not.toHaveBeenCalled();
    });
});
