import axios from "axios";
import { hasInjectionContext, inject } from "vue";
import type { AxiosInstance, CreateAxiosDefaults } from "axios";
import type { App, InjectionKey } from "vue";

/**
 * The instance used where no app or component has provided one. Created on first use, not
 * at import, so an app that imports only `readErrorResponse` doesn't bundle axios.
 */
let globalInstance: AxiosInstance | undefined;
const defaultInstance = (): AxiosInstance => (globalInstance ??= axios.create());

/**
 * The key an axios instance is provided under. `provideAxiosInstance` provides it to a whole
 * app; `provide(axiosInstanceKey, instance)` in a component gives that component and its
 * children their own.
 */
export const axiosInstanceKey: InjectionKey<AxiosInstance> = Symbol("@qnx/composables axios instance");

// An axios instance is a function; a config is a plain object.
const toInstance = (instanceOrConfig: AxiosInstance | CreateAxiosDefaults): AxiosInstance =>
    typeof instanceOrConfig === "function" ? instanceOrConfig : axios.create(instanceOrConfig);

/** The instance provided to the current app or component, where `inject()` works. */
const injectedInstance = (): AxiosInstance | undefined =>
    hasInjectionContext() ? inject(axiosInstanceKey, undefined) : undefined;

/**
 * The axios instance the composables use here: the one provided to the current app or
 * component when called where `inject()` works (in `setup`, a lifecycle hook, or
 * `app.runWithContext()`), otherwise the global one from `setAxiosInstance`.
 */
export const getAxiosInstance = (): AxiosInstance => injectedInstance() ?? defaultInstance();

/**
 * Captures the provided instance now, while `inject()` works, for a request sent later,
 * such as from an event handler or after an `await`. Without one, the getter returns the
 * global instance as it is when the request is sent, so a later `setAxiosInstance` applies.
 */
export const captureAxiosInstance = (): (() => AxiosInstance) => {
    const injected = injectedInstance();
    return () => injected ?? defaultInstance();
};

/**
 * Sets the global axios instance the composables use, unless an app or component provides
 * its own. Pass a config, such as `{ baseURL: "/api" }`, to have one created for you, or
 * your own instance when you need interceptors.
 *
 * On a server it is shared by every request; use `provideAxiosInstance` for one per request.
 *
 * @example
 * ```ts
 * const api = setAxiosInstance({ baseURL: '/api' })
 * api.interceptors.request.use((config) => {
 *   config.headers.Authorization = `Bearer ${token}`
 *   return config
 * })
 * ```
 */
export const setAxiosInstance = (instanceOrConfig: AxiosInstance | CreateAxiosDefaults): AxiosInstance => {
    globalInstance = toInstance(instanceOrConfig);
    return globalInstance;
};

/**
 * Gives one app its own axios instance, used by the composables in its components instead
 * of the global one. On a server, where each request creates its own app, this gives each
 * request its own instance, such as one that forwards the visitor's cookies. Pass a config
 * to have one created, or your own instance. Returns the instance.
 *
 * ```ts
 * const app = createSSRApp(App)
 * provideAxiosInstance(app, { baseURL: 'http://api.internal', headers: { cookie } })
 * ```
 */
export const provideAxiosInstance = (
    app: App,
    instanceOrConfig: AxiosInstance | CreateAxiosDefaults
): AxiosInstance => {
    const provided = toInstance(instanceOrConfig);
    app.provide(axiosInstanceKey, provided);
    return provided;
};
