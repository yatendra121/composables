import { describe, test, expectTypeOf } from "vitest";
import axios from "axios";
import type { AxiosError, RawAxiosRequestConfig } from "axios";
import type { ShallowRef } from "vue";
import type { ApiErrorResponseValue } from "@qnx/client";
import {
    onUnauthenticated,
    readErrorResponse,
    useAsyncAxios,
    useAsyncAxiosGenerator,
    useAxios
} from "../";
import type { ErrorResponse, RequestConfig, UseAsyncAxiosGeneratorOptions, UseAxiosReturn } from "../";

// Compile-time checks: `pnpm type-check` fails when one breaks. The bodies never run.
const never = false as boolean;

interface User {
    id: number;
}
interface Filters {
    status: number;
}

describe("types", () => {
    test("readErrorResponse never hands back any", () => {
        if (never) {
            const e: unknown = undefined;
            if (axios.isAxiosError(e)) {
                // isAxiosError narrows to AxiosError<any>: the default body applies, not any.
                expectTypeOf(readErrorResponse(e).data).toEqualTypeOf<ApiErrorResponseValue | undefined>();
            }
            const bare = {} as AxiosError;
            expectTypeOf(readErrorResponse(bare).data).toEqualTypeOf<ApiErrorResponseValue | undefined>();
            const typed = {} as AxiosError<{ code: string }>;
            expectTypeOf(readErrorResponse(typed).data).toEqualTypeOf<{ code: string } | undefined>();
            expectTypeOf(readErrorResponse<{ code: string }>(e).data).toEqualTypeOf<
                { code: string } | undefined
            >();
        }
    });

    test("onUnauthenticated takes a handler whatever it returns, and returns a remover", () => {
        if (never) {
            const push = (to: string): Promise<string | undefined> => Promise.resolve(to);
            expectTypeOf(onUnauthenticated(() => push("/login"))).toEqualTypeOf<() => void>();
            onUnauthenticated(async () => {});
            onUnauthenticated(() => {});
        }
    });

    test("a url belongs in the first argument, not in the config", () => {
        if (never) {
            // @ts-expect-error -- url is the first argument
            useAxios("/a", { url: "/b" });
            // @ts-expect-error -- url is the first argument
            useAsyncAxios("/a", { url: "/b" });
            // @ts-expect-error -- url is the first argument
            useAsyncAxiosGenerator("/a", { url: "/b" });
            // @ts-expect-error -- url is the first argument
            void useAxios("/a").execute({ url: "/b" });

            // A whole axios config, as an app wrapper passes on, still fits.
            const config: RawAxiosRequestConfig = {};
            useAxios("/a", config);
            useAsyncAxios("/a", config);
        }
    });

    test("generator params take an interface-typed value", () => {
        if (never) {
            const filters: Filters = { status: 1 };
            useAsyncAxiosGenerator("/users", { params: filters });
            expectTypeOf<UseAsyncAxiosGeneratorOptions>().toMatchTypeOf<RequestConfig>();
        }
    });

    test("getTotalCount is typed with the page body", () => {
        if (never) {
            useAsyncAxiosGenerator<{ meta: { count: number } }>("/users", {
                getTotalCount: (body) => {
                    expectTypeOf(body).toEqualTypeOf<{ meta: { count: number } }>();
                    return body.meta.count;
                }
            });
        }
    });

    test("return and response types have defaults, so wrappers can name them with one argument", () => {
        expectTypeOf<UseAxiosReturn<User>>().toEqualTypeOf<UseAxiosReturn<User, ApiErrorResponseValue>>();
        expectTypeOf<ErrorResponse>().toEqualTypeOf<ErrorResponse<ApiErrorResponseValue>>();
        expectTypeOf<UseAxiosReturn<User>["data"]>().toEqualTypeOf<ShallowRef<User | undefined>>();
        expectTypeOf<UseAxiosReturn<User>["execute"]>().returns.toEqualTypeOf<Promise<User | undefined>>();
    });

    test("each composable's body type defaults to unknown, never any", () => {
        if (never) {
            expectTypeOf(useAxios("/a").data.value).toEqualTypeOf<unknown>();
            expectTypeOf(useAsyncAxios("/a")).toEqualTypeOf<Promise<unknown>>();
            expectTypeOf(useAsyncAxiosGenerator("/a")).toEqualTypeOf<
                AsyncGenerator<unknown, void, number | undefined>
            >();
        }
    });
});
