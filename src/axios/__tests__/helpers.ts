import { afterEach, beforeEach, vi } from "vitest";
import type { AxiosInstance } from "axios";

/** Flush pending microtasks/timers so promise chains settle. */
export const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

export interface RecordedCall {
    url: string;
    config: { cancelToken?: unknown; signal?: AbortSignal; [key: string]: unknown };
}

/**
 * Fake axios instance that resolves every request with `{ data: body }` and
 * records the url/config it was called with.
 */
export function recordingInstance(body: unknown) {
    const calls: RecordedCall[] = [];
    const fn = vi.fn((url: string, config: RecordedCall["config"]) => {
        calls.push({ url, config });
        return Promise.resolve({ data: body });
    });
    return { instance: fn as unknown as AxiosInstance, calls };
}

/** Fake axios instance that rejects every request with `err`. */
export function rejectingInstance(err: unknown) {
    const fn = vi.fn(() => Promise.reject(err));
    return fn as unknown as AxiosInstance;
}

/** Silences console.log/error (the error handling logs through them) and restores mocks after each test. */
export function quietConsole() {
    beforeEach(() => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => {
        vi.restoreAllMocks();
    });
}
