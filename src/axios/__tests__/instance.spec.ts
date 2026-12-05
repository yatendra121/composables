import { describe, test, expect, afterEach } from "vitest";
import axios from "axios";
import { getAxiosInstance, setAxiosInstance } from "../instance";

describe("getAxiosInstance / setAxiosInstance", () => {
    // The instance is shared by the whole module; restore it so tests stay order-independent.
    const original = getAxiosInstance();
    afterEach(() => {
        setAxiosInstance(original);
    });

    test("starts with a callable axios instance", () => {
        const instance = getAxiosInstance();
        expect(typeof instance).toBe("function");
        expect(typeof instance.getUri).toBe("function");
    });

    test("returns the same instance on repeated calls", () => {
        expect(getAxiosInstance()).toBe(getAxiosInstance());
    });

    test("setAxiosInstance replaces the instance getAxiosInstance returns", () => {
        const custom = axios.create({ baseURL: "https://example.test" });

        setAxiosInstance(custom);

        expect(getAxiosInstance()).toBe(custom);
    });

    test("setAxiosInstance creates an instance from a plain config and returns it", () => {
        const created = setAxiosInstance({ baseURL: "https://example.test/api" });

        expect(getAxiosInstance()).toBe(created);
        expect(created.defaults.baseURL).toBe("https://example.test/api");
    });

    test("setAxiosInstance returns the instance it was given", () => {
        const custom = axios.create();

        expect(setAxiosInstance(custom)).toBe(custom);
    });
});
