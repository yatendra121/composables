import { describe, test, expectTypeOf } from "vitest";
import axios from "axios";
import { computed, createApp, ref } from "vue";
import type { AxiosError, AxiosInstance, RawAxiosRequestConfig } from "axios";
import type { ShallowRef } from "vue";
import type { ApiErrorResponseValue } from "@qnx/client";
import {
    getAxiosInstance,
    onUnauthenticated,
    provideAxiosInstance,
    readErrorResponse,
    setAxiosInstance,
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
    test("useAxios takes its URL as a string, ref, computed or getter, and nothing else", () => {
        if (never) {
            const id = ref(1);
            useAxios("/users");
            useAxios(ref("/users"));
            useAxios(computed(() => `/users/${id.value}`));
            useAxios(() => `/users/${id.value}`);
            // @ts-expect-error -- a URL is a string
            useAxios(1);
            // @ts-expect-error -- a URL is a string
            useAxios(ref(1));
            // @ts-expect-error -- a URL is a string
            useAxios(() => id.value);
        }
    });

    test("useAxios's own options are booleans, and abort takes an optional message", () => {
        if (never) {
            useAxios("/a", { immediate: false, abortOnUnmount: false, method: "POST" });
            // @ts-expect-error -- immediate is a boolean
            useAxios("/a", { immediate: "no" });
            // @ts-expect-error -- not an axios option
            useAxios("/a", { refetch: true });
            const { abort } = useAxios("/a");
            abort();
            abort("leaving");
            // @ts-expect-error -- the message is a string
            abort(1);
        }
    });

    test("useAxios types data, errorData and execute from its type arguments", () => {
        if (never) {
            const user = useAxios<User, { detail: string }>("/user");
            expectTypeOf(user.data.value).toEqualTypeOf<User | undefined>();
            expectTypeOf(user.errorData.value).toEqualTypeOf<{ detail: string } | undefined>();
            expectTypeOf(user.error.value).toEqualTypeOf<Error | undefined>();
            expectTypeOf(user.execute).returns.resolves.toEqualTypeOf<User | undefined>();
            expectTypeOf(user.execute).parameter(0).toEqualTypeOf<RequestConfig | undefined>();
        }
    });

    test("useAsyncAxios resolves with its type argument", () => {
        if (never) {
            expectTypeOf(useAsyncAxios<User>("/user")).toEqualTypeOf<Promise<User>>();
            // @ts-expect-error -- the URL is a plain string; useAsyncAxios sends once
            void useAsyncAxios(ref("/user"));
        }
    });

    test("the generator yields its page type and takes a page number from next()", async () => {
        if (never) {
            const pages = useAsyncAxiosGenerator<{ data: User[] }>("/users", { pageSize: 20, page: 2, delay: 100 });
            for await (const page of pages) expectTypeOf(page).toEqualTypeOf<{ data: User[] }>();
            void pages.next(3);
            void pages.next();
            // @ts-expect-error -- a page is a number
            void pages.next("3");
            // @ts-expect-error -- pageSize is a number
            useAsyncAxiosGenerator("/users", { pageSize: "20" });
        }
    });

    test("the instance setup takes an instance or a config and returns the instance", () => {
        if (never) {
            const instance = axios.create();
            const app = createApp({});
            expectTypeOf(setAxiosInstance(instance)).toEqualTypeOf<AxiosInstance>();
            expectTypeOf(setAxiosInstance({ baseURL: "/api" })).toEqualTypeOf<AxiosInstance>();
            expectTypeOf(provideAxiosInstance(app, { baseURL: "/api" })).toEqualTypeOf<AxiosInstance>();
            expectTypeOf(provideAxiosInstance(app, instance)).toEqualTypeOf<AxiosInstance>();
            expectTypeOf(getAxiosInstance()).toEqualTypeOf<AxiosInstance>();
            // @ts-expect-error -- a base URL alone isn't a config
            setAxiosInstance("/api");
            // @ts-expect-error -- the app comes first
            provideAxiosInstance({ baseURL: "/api" });
            // @ts-expect-error -- not an axios config option
            setAxiosInstance({ baseUrl: "/api" });
        }
    });

    test("onUnauthenticated's handler takes no arguments", () => {
        if (never) {
            // @ts-expect-error -- nothing is passed to the handler
            onUnauthenticated((status: number) => status);
        }
    });

    test("readErrorResponse's status and statusText are always there", () => {
        if (never) {
            const { status, statusText } = readErrorResponse({} as unknown);
            expectTypeOf(status).toEqualTypeOf<number>();
            expectTypeOf(statusText).toEqualTypeOf<string>();
        }
    });
});
