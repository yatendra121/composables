import axios, { AxiosError } from "axios";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";

export interface Pending {
    url: string;
    config: InternalAxiosRequestConfig;
    aborted: boolean;
    respond: (status: number, data: unknown) => void;
    fail: (error: unknown) => void;
}

/**
 * A real axios instance whose requests wait until the test answers them, so a 422 arrives
 * as axios's own AxiosError and an abort as its CanceledError.
 */
export function deferredAxios() {
    const requests: Pending[] = [];
    const adapter = (config: InternalAxiosRequestConfig) =>
        new Promise<AxiosResponse>((resolve, reject) => {
            const pending: Pending = {
                url: config.url ?? "",
                config,
                aborted: false,
                respond: (status, data) => {
                    const response = { status, statusText: `status ${status}`, data, headers: {}, config };
                    if (config.validateStatus?.(status) ?? true) resolve(response);
                    else reject(new AxiosError(`Request failed with status code ${status}`, "ERR_BAD_REQUEST", config, null, response));
                },
                fail: reject
            };
            (config.signal as AbortSignal | undefined)?.addEventListener("abort", () => {
                pending.aborted = true;
                reject(new axios.CanceledError(undefined, undefined, config));
            });
            requests.push(pending);
        });
    return { instance: axios.create({ adapter }), requests };
}

/** Lets pending promise chains settle. */
export const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** An AxiosError carrying a response, as axios rejects with for a failed status. */
export const responseError = (status: number, data: unknown) =>
    new AxiosError("Request failed", "ERR_BAD_REQUEST", undefined, null, {
        status,
        statusText: `status ${status}`,
        data,
        headers: {},
        config: { headers: new axios.AxiosHeaders() }
    });
