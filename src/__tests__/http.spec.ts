// @vitest-environment node
import http from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import axios, { AxiosError } from "axios";
import { effectScope } from "vue";
import { objectToQueryString, readErrorResponse, setAxiosInstance, useAsyncAxios, useAxios } from "../index.js";

// End to end: real axios, with its Node http adapter, against a real HTTP server, and no
// DOM, as on a server or in a worker.

const validation = { message: "The email is invalid.", errors: { email: ["The email is invalid."] } };
const conflict = { message: "Email is taken.", errorCode: "conflict" };

let slowRequests = 0;
let closedEarly = 0;
let saves: string[] = [];
let base = "";

const json = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
};

const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
        const url = new URL(req.url ?? "/", "http://localhost");
        switch (url.pathname) {
            case "/echo":
                return json(res, 200, { method: req.method, query: url.search, body: body ? (JSON.parse(body) as unknown) : null });
            case "/save":
                saves.push(body);
                return json(res, 201, { id: 1 });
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
                slowRequests++;
                res.on("close", () => {
                    if (!res.writableEnded) closedEarly++;
                });
                return;
            case "/drop":
                return req.socket.destroy();
            default:
                return json(res, 200, { id: 1, name: "Ann" });
        }
    });
});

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
    slowRequests = 0;
    closedEarly = 0;
    saves = [];
    setAxiosInstance(axios.create({ baseURL: base }));
});

/** Waits until `check` passes, or fails after a second. */
const until = (check: () => void) => vi.waitFor(check, { timeout: 1000, interval: 5 });

describe("over HTTP", () => {
    test("useAxios fills data with the parsed body", async () => {
        const { data, isLoading } = useAxios<{ name: string }>("/users/1");

        await until(() => expect(isLoading.value).toBe(false));
        expect(data.value).toEqual({ id: 1, name: "Ann" });
    });

    test("useAsyncAxios sends the method, a JSON body and a query string", async () => {
        const echoed = await useAsyncAxios(`/echo?${objectToQueryString({ status: 0, ids: [1] })}`, {
            method: "POST",
            data: { name: "Ann" }
        });

        expect(echoed).toEqual({
            method: "POST",
            query: "?status=0&ids%5B0%5D=1",
            body: { name: "Ann" }
        });
    });

    test("a 422 sets error, with its status, and errorData", async () => {
        const { errorData, error, isLoading } = useAxios("/422");

        await until(() => expect(isLoading.value).toBe(false));
        expect(errorData.value).toEqual(validation);
        expect(error.value?.response?.status).toBe(422);
    });

    test("a 409 with a @qnx/response body is readable from useAsyncAxios's rejection", async () => {
        const failure = await useAsyncAxios("/409").catch((e: unknown) => e);

        expect(readErrorResponse(failure)).toMatchObject({ status: 409, data: conflict });
    });

    test("a 500 page lands in error as axios's error, with its status", async () => {
        const { errorData, error, isLoading } = useAxios("/500");

        await until(() => expect(isLoading.value).toBe(false));
        expect(errorData.value).toBeUndefined();
        expect(error.value).toBeInstanceOf(AxiosError);
        expect(error.value?.response?.status).toBe(500);
    });

    test("a 401 is left to the app: an interceptor on its instance sees it", async () => {
        const api = axios.create({ baseURL: base });
        const unauthenticated = vi.fn();
        api.interceptors.response.use(undefined, (e: unknown) => {
            if (axios.isAxiosError(e) && e.response?.status === 401) unauthenticated();
            return Promise.reject(e);
        });
        setAxiosInstance(api);

        const { error, isLoading } = useAxios("/401");

        await until(() => expect(isLoading.value).toBe(false));
        expect(unauthenticated).toHaveBeenCalledTimes(1);
        expect(error.value?.message).toBe("Request failed with status code 401");
    });

    test.each([
        ["a lost connection", "/drop", {}, "ECONNRESET"],
        ["a timeout", "/slow", { timeout: 30 }, "ECONNABORTED"]
    ])("%s sets error, with no response, and stops loading", async (_name, url, options, code) => {
        const { errorData, error, isLoading } = useAxios(url, options);

        await until(() => expect(isLoading.value).toBe(false));
        expect(error.value).toMatchObject({ code });
        expect(error.value?.response).toBeUndefined();
        expect(errorData.value).toBeUndefined();
    });

    test("abort() closes the connection", async () => {
        const { abort, isLoading } = useAxios("/slow");
        await until(() => expect(slowRequests).toBe(1));

        abort();

        await until(() => expect(closedEarly).toBe(1));
        expect(isLoading.value).toBe(false);
    });

    test("a save reaches the server though its page is left right away", async () => {
        const scope = effectScope();
        const { execute } = scope.run(() => useAxios("/save", { method: "POST", immediate: false }))!;

        const saved = execute({ data: { name: "Ann" } });
        scope.stop();

        await expect(saved).resolves.toBeUndefined();
        expect(saves).toEqual(['{"name":"Ann"}']);
    });
});
