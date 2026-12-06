// @vitest-environment node
import http from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import axios, { AxiosError } from "axios";
import { createSSRApp, defineComponent, effectScope, h, onServerPrefetch, ref } from "vue";
import { renderToString } from "vue/server-renderer";
import type { AxiosInstance } from "axios";
import type { ApiErrorResponseValue } from "@qnx/client";
import {
    provideAxiosInstance,
    readErrorResponse,
    setAxiosInstance,
    useAsyncAxios,
    useAsyncAxiosGenerator,
    useAxios
} from "../";
import { quietConsole } from "./helpers";

// End to end: real axios, with its Node http adapter, against a real HTTP server. The
// other specs use fake instances; these check what an app actually gets back, such as
// the AxiosError axios builds for a 422 and the connection an abort closes.

quietConsole();

const USERS = ["ann", "bob", "cy", "dee", "eve"];
const validation = { message: "The email is invalid.", errors: { email: ["The email is invalid."] } };
const conflict: ApiErrorResponseValue = {
    message: "Email is taken.",
    errorCode: "conflict",
    errors: { email: ["Email is taken."] }
};

/** What the server saw: each request's method, URL, headers and body, and requests whose connection closed before a response. */
const seen: { method?: string; url?: string; headers: http.IncomingHttpHeaders; body: string }[] = [];
let closedEarly = 0;

const json = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
};

const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
        seen.push({ method: req.method, url: req.url, headers: req.headers, body });
        const url = new URL(req.url ?? "/", "http://localhost");
        switch (url.pathname) {
            case "/me": {
                // Who the cookie says you are, after a delay, so concurrent requests overlap.
                const user = /user=(\w+)/.exec(req.headers.cookie ?? "")?.[1] ?? "nobody";
                setTimeout(() => json(res, 200, { user }), user === "ann" ? 60 : 10);
                return;
            }
            case "/echo":
                return json(res, 200, { method: req.method, body: body ? (JSON.parse(body) as unknown) : null });
            case "/users": {
                // A @qnx/response 1.0 list: data is the page, total a top-level field.
                const page = Number(url.searchParams.get("page"));
                const size = Number(url.searchParams.get("page_size"));
                return json(res, 200, { data: USERS.slice((page - 1) * size, page * size), total: USERS.length });
            }
            case "/422":
                return json(res, 422, validation);
            case "/409":
                return json(res, 409, conflict);
            case "/401":
                return json(res, 401, { message: "Unauthenticated." });
            case "/500":
                res.writeHead(500, { "content-type": "text/html" });
                return res.end("<h1>Server Error</h1>");
            case "/slow":
                // Never answers; counts the connection the client closes.
                res.on("close", () => {
                    if (!res.writableEnded) closedEarly++;
                });
                return;
            default:
                return json(res, 200, { id: 1, name: "Ann" });
        }
    });
});

let base = "";
let api: AxiosInstance;

beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
    seen.length = 0;
    closedEarly = 0;
    api = axios.create({ baseURL: base });
    setAxiosInstance(api);
});

/** Waits until `check` passes, or fails after a second. */
const until = (check: () => void) => vi.waitFor(check, { timeout: 1000, interval: 5 });

describe("useAxios over HTTP", () => {
    test("fills data with the parsed body, then clears isLoading", async () => {
        const { data, isLoading, isFinished, error } = useAxios<{ id: number; name: string }>("/user");

        expect(isLoading.value).toBe(true);
        await until(() => expect(isFinished.value).toBe(true));

        expect(data.value).toEqual({ id: 1, name: "Ann" });
        expect(isLoading.value).toBe(false);
        expect(error.value).toBeUndefined();
    });

    test("the instance's interceptors apply: a request one adds a header, a response one reshapes data", async () => {
        api.interceptors.request.use((config) => {
            config.headers.set("Authorization", "Bearer t0k3n");
            return config;
        });
        api.interceptors.response.use((res) => ({ ...res, data: { wrapped: res.data as unknown } }));

        const { data, isFinished } = useAxios("/user");
        await until(() => expect(isFinished.value).toBe(true));

        expect(seen[0].headers.authorization).toBe("Bearer t0k3n");
        expect(data.value).toEqual({ wrapped: { id: 1, name: "Ann" } });
    });

    test("execute(config) sends a POST with a JSON body", async () => {
        const { execute } = useAxios<{ method: string; body: unknown }>("/echo", { immediate: false });

        await expect(execute({ method: "POST", data: { name: "Ann" } })).resolves.toEqual({
            method: "POST",
            body: { name: "Ann" }
        });
        expect(seen[0].headers["content-type"]).toMatch(/application\/json/);
    });

    test("a 422 puts the validation body in errorData; error stays empty", async () => {
        const { data, errorData, error, isFinished } = useAxios<unknown, typeof validation>("/422");
        await until(() => expect(isFinished.value).toBe(true));

        expect(errorData.value).toEqual(validation);
        expect(error.value).toBeUndefined();
        expect(data.value).toBeUndefined();
    });

    test("a @qnx/response error body at 409 lands in errorData", async () => {
        const { errorData, error, isFinished } = useAxios("/409");
        await until(() => expect(isFinished.value).toBe(true));

        expect(errorData.value).toEqual(conflict);
        expect(error.value).toBeUndefined();
    });

    test("a 401 is left to the app: an interceptor on its instance sees it, and it lands in error", async () => {
        const unauthenticated = vi.fn();
        api.interceptors.response.use(undefined, (e: unknown) => {
            if (axios.isAxiosError(e) && e.response?.status === 401) unauthenticated();
            return Promise.reject(e);
        });

        const { errorData, error, isFinished } = useAxios("/401");
        await until(() => expect(isFinished.value).toBe(true));

        expect(unauthenticated).toHaveBeenCalledTimes(1);
        expect(errorData.value).toBeUndefined();
        expect(error.value?.message).toBe("Request failed with status code 401");
    });

    test("a 500 HTML page lands in error, with axios's error and its status as the cause", async () => {
        const { errorData, error, isFinished } = useAxios("/500");
        await until(() => expect(isFinished.value).toBe(true));

        expect(errorData.value).toBeUndefined();
        expect(error.value?.message).toBe("Request failed with status code 500");
        const cause = error.value?.cause;
        expect(cause).toBeInstanceOf(AxiosError);
        expect((cause as AxiosError).response?.status).toBe(500);
    });

    test("a refused connection lands in error", async () => {
        const closed = http.createServer();
        await new Promise<void>((resolve) => closed.listen(0, "127.0.0.1", resolve));
        const { port } = closed.address() as { port: number };
        await new Promise((resolve) => closed.close(resolve));
        setAxiosInstance({ baseURL: `http://127.0.0.1:${port}` });

        const { error, isFinished, isAborted } = useAxios("/user");
        await until(() => expect(isFinished.value).toBe(true));

        expect((error.value?.cause as AxiosError).code).toBe("ECONNREFUSED");
        expect(isAborted.value).toBe(false);
    });

    test("a timeout lands in error and isn't an abort", async () => {
        const { error, isFinished, isAborted } = useAxios("/slow", { timeout: 30 });
        await until(() => expect(isFinished.value).toBe(true));

        expect((error.value?.cause as AxiosError).code).toBe("ECONNABORTED");
        expect(isAborted.value).toBe(false);
    });

    test("abort() closes the connection the server holds open", async () => {
        const { abort, isAborted, error } = useAxios("/slow");
        await until(() => expect(seen).toHaveLength(1));

        abort();

        await until(() => expect(closedEarly).toBe(1));
        expect(isAborted.value).toBe(true);
        expect(error.value).toBeUndefined();
    });

    test("stopping the component's scope (unmounting) closes the connection too", async () => {
        const scope = effectScope();
        const state = scope.run(() => useAxios("/slow"));
        await until(() => expect(seen).toHaveLength(1));

        scope.stop();

        await until(() => expect(closedEarly).toBe(1));
        expect(state?.isAborted.value).toBe(true);
    });

    test("a getter URL refetches over HTTP when what it reads changes", async () => {
        const id = ref(1);
        const scope = effectScope();
        const state = scope.run(() => useAxios(() => `/users/${id.value}`));
        await until(() => expect(state?.isFinished.value).toBe(true));

        id.value = 2;
        await until(() => expect(seen.map((r) => r.url)).toEqual(["/users/1", "/users/2"]));
        scope.stop();
    });
});

describe("useAsyncAxios over HTTP", () => {
    test("resolves with the body", async () => {
        await expect(useAsyncAxios<{ name: string }>("/user")).resolves.toEqual({ id: 1, name: "Ann" });
    });

    test("rejects with axios's error, which readErrorResponse reads", async () => {
        const failure: unknown = await useAsyncAxios("/422").catch((e: unknown) => e);

        expect(failure).toBeInstanceOf(AxiosError);
        const { status, statusText, data } = readErrorResponse<typeof validation>(failure);
        expect(status).toBe(422);
        expect(statusText).toBe("Unprocessable Entity");
        expect(data).toEqual(validation);
    });

    test("an aborted signal rejects with a cancellation and closes the connection", async () => {
        const controller = new AbortController();
        const request = useAsyncAxios("/slow", { signal: controller.signal });
        await until(() => expect(seen).toHaveLength(1));

        controller.abort();

        const failure: unknown = await request.catch((e: unknown) => e);
        expect(axios.isCancel(failure)).toBe(true);
        await until(() => expect(closedEarly).toBe(1));
    });
});

describe("useAsyncAxiosGenerator over HTTP", () => {
    test("walks every page and stops at the total the server reports", async () => {
        const pages: string[][] = [];
        for await (const page of useAsyncAxiosGenerator<{ data: string[] }>("/users", { pageSize: 2 })) {
            pages.push(page.data);
        }

        expect(pages).toEqual([["ann", "bob"], ["cy", "dee"], ["eve"]]);
        expect(seen).toHaveLength(3);
    });

    test("encodes nested params the way axios does for any request", async () => {
        const gen = useAsyncAxiosGenerator("/users", { pageSize: 5, params: { filter: { role: "admin" } } });
        await gen.next();

        const query = new URL(seen[0].url ?? "", base).searchParams;
        expect(query.get("filter[role]")).toBe("admin");
        expect(query.get("page")).toBe("1");
        expect(query.get("page_size")).toBe("5");
    });
});

describe("provideAxiosInstance over HTTP", () => {
    test("concurrent server renders each forward their own visitor's cookie", async () => {
        const Page = defineComponent({
            setup() {
                const { data, execute } = useAxios<{ user: string }>("/me", { immediate: false });
                onServerPrefetch(() => execute());
                return () => h("p", `Hello ${data.value?.user ?? ""}`);
            }
        });
        const handle = (cookie: string) => {
            const app = createSSRApp(Page);
            provideAxiosInstance(app, { baseURL: base, headers: { cookie } });
            return renderToString(app);
        };

        // ann's answer comes last, so a shared instance or crossed state would show.
        const pages = await Promise.all([handle("user=ann"), handle("user=bob"), handle("user=cy")]);

        expect(pages).toEqual(["<p>Hello ann</p>", "<p>Hello bob</p>", "<p>Hello cy</p>"]);
    });
});
