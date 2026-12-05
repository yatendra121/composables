import { describe, test, expect, expectTypeOf, vi, beforeEach, afterEach } from "vitest";
import { effectScope } from "vue";
import type { ApiErrorResponseValue } from "@qnx/client";
import type { AxiosError } from "axios";
import { readErrorResponse, onUnauthenticated } from "../errorResponse";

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
        // Silence the handler/diagnostic logging and reset to a no-op handler so
        // tests don't leak state through the module-level handler.
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "error").mockImplementation(() => {});
        onUnauthenticated(() => {});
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

    test("invokes the unauthenticated handler on 401 and leaves the body empty", () => {
        const handler = vi.fn();
        onUnauthenticated(handler);

        const { status, data } = readErrorResponse(responseError(401, { x: 1 }));

        expect(handler).toHaveBeenCalledTimes(1);
        expect(status).toBe(401);
        expect(data).toBeUndefined();
    });

    test("supports an async unauthenticated handler on 401", () => {
        const handler = vi.fn(async () => {});
        onUnauthenticated(handler);

        readErrorResponse(responseError(401, {}));

        expect(handler).toHaveBeenCalledTimes(1);
    });

    test("a rejecting async handler is logged, not left unhandled", async () => {
        const failure = new Error("redirect failed");
        const errorSpy = vi.spyOn(console, "error");
        onUnauthenticated(() => Promise.reject(failure));

        const { status } = readErrorResponse(responseError(401, {}));
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(status).toBe(401);
        expect(errorSpy).toHaveBeenCalledWith(failure);
    });

    test("a throwing handler doesn't replace the 401 result", () => {
        const errorSpy = vi.spyOn(console, "error");
        onUnauthenticated(() => {
            throw new Error("boom");
        });

        const { status } = readErrorResponse(responseError(401, {}));

        expect(status).toBe(401);
        expect(errorSpy).toHaveBeenCalled();
    });

    test("keeps the original axios error as the cause of a thrown error", () => {
        const original = responseError(500, { message: "x" }, "boom");

        expect(() => readErrorResponse(original)).toThrow(expect.objectContaining({ cause: original }));
    });

    test("replacing the handler means only the latest one runs", () => {
        const first = vi.fn();
        const second = vi.fn();
        onUnauthenticated(first);
        onUnauthenticated(second);

        readErrorResponse(responseError(401, {}));

        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledTimes(1);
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

    test("a 401 with an error body calls the handler and leaves the body empty", () => {
        const handler = vi.fn();
        onUnauthenticated(handler);

        const { data } = readErrorResponse(
            responseError(401, { errorCode: "unauthenticated", message: "Unauthenticated" })
        );

        expect(handler).toHaveBeenCalledTimes(1);
        expect(data).toBeUndefined();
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

        expectTypeOf(data).toEqualTypeOf<typeof body | undefined>();
        expect(data).toEqual(body);
    });

    test("types the body of an unknown error as a @qnx/response error by default", () => {
        const caught: unknown = responseError(409, { errorCode: "conflict" });

        expectTypeOf(readErrorResponse(caught).data).toEqualTypeOf<
            ApiErrorResponseValue | undefined
        >();
    });

    test("still infers the body type from a typed AxiosError", () => {
        const { data } = readErrorResponse(responseError(400, { errors: { a: ["x"] } }));

        expectTypeOf(data).toEqualTypeOf<{ errors: { a: string[] } } | undefined>();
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

    describe("onUnauthenticated lifecycle", () => {
        const fire = () => readErrorResponse(responseError(401, {}));

        test("returns a function that removes the handler", () => {
            const handler = vi.fn();
            const remove = onUnauthenticated(handler);
            remove();
            const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

            fire();

            expect(handler).not.toHaveBeenCalled();
            expect(warn).toHaveBeenCalledTimes(1);
        });

        test("a handler set in a scope applies while it lives, then the app-wide one is back", () => {
            const app = vi.fn();
            const page = vi.fn();
            onUnauthenticated(app);
            const scope = effectScope();
            scope.run(() => onUnauthenticated(page));

            fire();
            scope.stop();
            fire();

            expect(page).toHaveBeenCalledTimes(1);
            expect(app).toHaveBeenCalledTimes(1);
        });

        test("scopes unmounted out of order leave the latest live handler", () => {
            const a = vi.fn();
            const b = vi.fn();
            onUnauthenticated(vi.fn());
            const scopeA = effectScope();
            const scopeB = effectScope();
            scopeA.run(() => onUnauthenticated(a));
            scopeB.run(() => onUnauthenticated(b));

            scopeB.stop();
            fire();
            scopeA.stop();
            fire();

            expect(b).not.toHaveBeenCalled();
            expect(a).toHaveBeenCalledTimes(1);
        });

        test("an old remover doesn't remove the handler that replaced it", () => {
            const first = vi.fn();
            const second = vi.fn();
            const removeFirst = onUnauthenticated(first);
            onUnauthenticated(second);
            removeFirst();

            fire();

            expect(second).toHaveBeenCalledTimes(1);
        });
    });

    describe("a 401 handler already running", () => {
        const fire = () => readErrorResponse(responseError(401, {}));

        test("an async handler runs once for 401s that arrive while it is pending, and again after", async () => {
            let finish!: () => void;
            const handler = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
            onUnauthenticated(handler);

            fire();
            fire();
            fire();
            expect(handler).toHaveBeenCalledTimes(1);

            finish();
            await new Promise((resolve) => setTimeout(resolve, 0));
            fire();
            expect(handler).toHaveBeenCalledTimes(2);
            finish();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        test("a handler whose own request gets a 401 doesn't run itself in a loop", async () => {
            let finish!: () => void;
            const handler = vi.fn(async () => {
                // The handler's logout call also gets a 401.
                fire();
                await new Promise<void>((resolve) => (finish = resolve));
            });
            onUnauthenticated(handler);

            fire();

            expect(handler).toHaveBeenCalledTimes(1);
            finish();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        test("a rejecting handler is logged and doesn't block the next 401", async () => {
            const handler = vi.fn(() => Promise.reject(new Error("nope")));
            onUnauthenticated(handler);

            fire();
            await new Promise((resolve) => setTimeout(resolve, 0));
            fire();

            expect(handler).toHaveBeenCalledTimes(2);
            expect(console.error).toHaveBeenCalledWith(expect.objectContaining({ message: "nope" }));
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        test("a synchronous handler that causes a 401 itself doesn't recurse", () => {
            const handler = vi.fn(() => {
                fire();
            });
            onUnauthenticated(handler);

            fire();

            expect(handler).toHaveBeenCalledTimes(1);
        });

        test("a synchronous handler runs for every 401", () => {
            const handler = vi.fn();
            onUnauthenticated(handler);

            fire();
            fire();

            expect(handler).toHaveBeenCalledTimes(2);
        });
    });
});
