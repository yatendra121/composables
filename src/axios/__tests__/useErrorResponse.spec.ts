import { describe, test, expect, expectTypeOf, vi, beforeEach, afterEach } from "vitest";
import type { AxiosError } from "axios";
import { setHandleUnauthenticated, useErrorResponse } from "../useErrorResponse";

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

describe("useErrorResponse", () => {
    beforeEach(() => {
        // Silence the handler/diagnostic logging and reset to a no-op handler so
        // tests don't leak state through the module-level handler.
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "error").mockImplementation(() => {});
        setHandleUnauthenticated(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test("captures the body and status for a 400 response", async () => {
        const { getErrorResponse } = useErrorResponse();
        const body = { errors: { email: ["required"] } };

        const { status, statusText, eResponse } = await getErrorResponse(
            responseError(400, body)
        );

        expect(status.value).toBe(400);
        expect(statusText.value).toBe("status-400");
        expect(eResponse.value).toEqual(body);
    });

    test("captures the body for a 422 response", async () => {
        const { getErrorResponse } = useErrorResponse();
        const body = { message: "Unprocessable" };

        const { status, eResponse } = await getErrorResponse(responseError(422, body));

        expect(status.value).toBe(422);
        expect(eResponse.value).toEqual(body);
    });

    test("invokes the unauthenticated handler on 401 and leaves the body empty", async () => {
        const handler = vi.fn();
        setHandleUnauthenticated(handler);
        const { getErrorResponse } = useErrorResponse();

        const { status, eResponse } = await getErrorResponse(responseError(401, { x: 1 }));

        expect(handler).toHaveBeenCalledTimes(1);
        expect(status.value).toBe(401);
        expect(eResponse.value).toBeUndefined();
    });

    test("supports an async unauthenticated handler on 401", async () => {
        const handler = vi.fn(async () => {});
        setHandleUnauthenticated(handler);
        const { getErrorResponse } = useErrorResponse();

        await getErrorResponse(responseError(401, {}));

        expect(handler).toHaveBeenCalledTimes(1);
    });

    test("a rejecting async handler is logged, not left unhandled", async () => {
        const failure = new Error("redirect failed");
        const errorSpy = vi.spyOn(console, "error");
        setHandleUnauthenticated(() => Promise.reject(failure));
        const { getErrorResponse } = useErrorResponse();

        const { status } = await getErrorResponse(responseError(401, {}));
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(status.value).toBe(401);
        expect(errorSpy).toHaveBeenCalledWith(failure);
    });

    test("a throwing handler doesn't replace the 401 result", async () => {
        const errorSpy = vi.spyOn(console, "error");
        setHandleUnauthenticated(() => {
            throw new Error("boom");
        });
        const { getErrorResponse } = useErrorResponse();

        const { status } = await getErrorResponse(responseError(401, {}));

        expect(status.value).toBe(401);
        expect(errorSpy).toHaveBeenCalled();
    });

    test("keeps the original axios error as the cause of a thrown error", async () => {
        const original = responseError(500, { message: "x" }, "boom");
        const { getErrorResponse } = useErrorResponse();

        await expect(getErrorResponse(original)).rejects.toMatchObject({ cause: original });
    });

    test("replacing the handler means only the latest one runs", async () => {
        const first = vi.fn();
        const second = vi.fn();
        setHandleUnauthenticated(first);
        setHandleUnauthenticated(second);
        const { getErrorResponse } = useErrorResponse();

        await getErrorResponse(responseError(401, {}));

        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledTimes(1);
    });

    test.each([403, 404, 409, 429, 500])(
        "captures a @qnx/response error body (it has an errorCode) for status %i",
        async (code) => {
            const { getErrorResponse } = useErrorResponse();
            const body = { errorCode: "conflict", error: "Email is taken.", errors: {} };

            const { status, eResponse } = await getErrorResponse(responseError(code, body));

            expect(status.value).toBe(code);
            expect(eResponse.value).toEqual(body);
        }
    );

    test("a 401 with an error body calls the handler and leaves the body empty", async () => {
        const handler = vi.fn();
        setHandleUnauthenticated(handler);
        const { getErrorResponse } = useErrorResponse();

        const { eResponse } = await getErrorResponse(
            responseError(401, { errorCode: "unauthenticated", message: "Unauthenticated" })
        );

        expect(handler).toHaveBeenCalledTimes(1);
        expect(eResponse.value).toBeUndefined();
    });

    test.each([
        ["an HTML page", "<html>Bad Gateway</html>"],
        ["a body without errorCode", { message: "x" }],
        ["a non-string errorCode", { errorCode: 502 }]
    ])("throws for a 502 with %s", async (_label, body) => {
        const { getErrorResponse } = useErrorResponse();

        await expect(getErrorResponse(responseError(502, body, "boom"))).rejects.toThrow("boom");
    });

    test.each([403, 404, 405, 500])(
        "throws with the error message for unhandled status %i",
        async (status) => {
            const { getErrorResponse } = useErrorResponse();

            await expect(getErrorResponse(responseError(status, {}, "boom"))).rejects.toThrow(
                "boom"
            );
        }
    );

    test.each([
        ["undefined", undefined, "undefined"],
        ["null", null, "null"],
        ["a string", "nope", "nope"]
    ])("throws a normal Error when rejected with %s", async (_label, value, message) => {
        const { getErrorResponse } = useErrorResponse();

        const thrown = await getErrorResponse(value as unknown as AxiosError).catch((e) => e);

        expect(thrown).toBeInstanceOf(Error);
        expect(thrown).not.toBeInstanceOf(TypeError);
        expect(thrown.message).toBe(message);
        expect(thrown.cause).toBe(value);
    });

    test("accepts the unknown value of a catch clause, typed by an explicit T", async () => {
        const { getErrorResponse } = useErrorResponse();
        const body = { errorCode: "conflict", error: "Taken." };
        let caught: unknown;
        try {
            throw responseError(409, body);
        } catch (e) {
            caught = e;
        }

        const { eResponse } = await getErrorResponse<typeof body>(caught);

        expectTypeOf(eResponse.value).toEqualTypeOf<typeof body | undefined>();
        expect(eResponse.value).toEqual(body);
    });

    test("still infers the body type from a typed AxiosError", async () => {
        const { getErrorResponse } = useErrorResponse();
        const { eResponse } = await getErrorResponse(responseError(400, { errors: { a: ["x"] } }));

        expectTypeOf(eResponse.value).toEqualTypeOf<{ errors: { a: string[] } } | undefined>();
    });

    test("throws and logs when there is no response (network error)", async () => {
        const errorSpy = vi.spyOn(console, "error");
        const { getErrorResponse } = useErrorResponse();

        await expect(getErrorResponse(networkError("offline"))).rejects.toThrow("offline");
        expect(errorSpy).toHaveBeenCalled();
    });
});
