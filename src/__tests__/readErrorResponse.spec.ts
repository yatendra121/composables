import { describe, expect, expectTypeOf, test } from "vitest";
import { AxiosError } from "axios";
import { readErrorResponse } from "../readErrorResponse.js";
import { responseError } from "./helpers.js";
import type { ApiResponseValue } from "@qnx/client";

describe("readErrorResponse", () => {
    test.each([400, 422])("reads a %i whatever the shape of its body", (status) => {
        const body = { errors: { email: ["required"] } };

        expect(readErrorResponse(responseError(status, body))).toEqual({
            status,
            statusText: `status ${status}`,
            data: body
        });
    });

    test.each([400, 422])("reads a %i with a text body", (status) => {
        expect(readErrorResponse<string>(responseError(status, "Invalid email")).data).toBe("Invalid email");
    });

    test.each([
        [400, ""],
        [422, ""],
        [422, null],
        [422, undefined]
    ])("throws a %i with an empty body (%j) again, as is", (status, body) => {
        const error = responseError(status, body);

        expect(() => readErrorResponse(error)).toThrow(error);
    });

    test.each([401, 403, 404, 409, 429, 500])("reads a @qnx/response error body at %i", (status) => {
        const body = { errorCode: "conflict", message: "Email is taken." };

        expect(readErrorResponse(responseError(status, body)).data).toEqual(body);
    });

    test.each([401, 404, 500])("throws a %i without a @qnx/response body again, as is", (status) => {
        const error = responseError(status, "<h1>Error</h1>");

        expect(() => readErrorResponse(error)).toThrow(error);
    });

    test("throws a network error (no response) again, as is", () => {
        const error = new AxiosError("Network Error", "ERR_NETWORK");

        expect(() => readErrorResponse(error)).toThrow(error);
    });

    test("throws anything that isn't an axios error again, as is", () => {
        const error = new TypeError("bug");

        expect(() => readErrorResponse(error)).toThrow(error);
        expect(() => readErrorResponse("text")).toThrow("text");
    });

    test("throws an error from another client again, even with a 422 response", () => {
        const error = Object.assign(new Error("ky"), { response: { status: 422, data: { errors: {} } } });

        expect(() => readErrorResponse(error)).toThrow(error);
    });

    test("types the body as a @qnx/response body with an optional errorCode, or as the type passed", () => {
        const caught: unknown = responseError(422, {});

        expectTypeOf(readErrorResponse(caught).data).toEqualTypeOf<ApiResponseValue>();
        expectTypeOf(readErrorResponse(caught).data.errorCode).toEqualTypeOf<string | undefined>();
        expectTypeOf(readErrorResponse<{ detail: string }>(caught).data).toEqualTypeOf<{ detail: string }>();
    });
});
