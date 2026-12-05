# @qnx/composables

@qnx/composables is a collection of Vue composition utilities for building reactive, data-driven applications. It provides core form helpers and Axios-based request composables with built-in error handling.

## 📑 Table of Contents

- [Features](#-features)
- [Installation](#-installation)
- [Usage](#-usage)
  - [Core Utilities](#core-utilities)
    - [objectToFormData](#objecttoformdata)
    - [objectToQueryString](#objecttoquerystring)
    - [Response helpers](#response-helpers)
  - [Axios Integration](#axios-integration)
    - [setAxiosInstance](#setaxiosinstance)
    - [provideAxiosInstance](#provideaxiosinstance)
    - [useAxios](#useaxios)
    - [useAsyncAxios](#useasyncaxios)
    - [useAsyncAxiosGenerator](#useasyncaxiosgenerator)
    - [readErrorResponse](#readerrorresponse)
    - [onUnauthenticated](#onunauthenticated)
- [Server-side rendering and other environments](#-server-side-rendering-and-other-environments)
  - [One copy of Vue](#one-copy-of-vue)
- [API Reference](#-api-reference)
  - [Core Utilities](#core-utilities-1)
  - [Axios Composables](#axios-composables)
- [Upgrading from 0.8](#-upgrading-from-08)
- [Contributing](#-contributing)
- [License](#-license)

## 🚀 Features

| Feature                    | Description                                                    |
| -------------------------- | -------------------------------------------------------------- |
| 📦 Form Utilities          | Convert objects to `FormData` or query strings with ease       |
| ⚡ Reactive Requests       | `useAxios` returns reactive refs for data, loading, errors     |
| 🔄 Async Support           | `useAsyncAxios` for promise-based request handling             |
| 📄 Paginated Generator     | `useAsyncAxiosGenerator` for cursor/page-based data fetching   |
| 🚫 Built-in Error Handling | Reads `@qnx/response` error bodies and handles 401 for you     |
| 🧠 TypeScript-First        | Fully typed API with excellent IntelliSense support            |

## 📦 Installation

Install @qnx/composables via [npm](https://www.npmjs.com/), [yarn](https://yarnpkg.com/), [pnpm](https://pnpm.io/), or [bun](https://bun.sh/):

```bash
# Using npm
npm install @qnx/composables

# Using yarn
yarn add @qnx/composables

# Using pnpm
pnpm install @qnx/composables

# Using bun
bun install @qnx/composables
```

#### Peer Dependencies

Both are optional, depending on the features you use:

```bash
# For the composables in @qnx/composables/axios (axios 1.2.3 or later, Vue 3.3 or later)
npm install axios vue
```

The form helpers and response helpers in `@qnx/composables` need neither, so they also work in an app without Vue. Vue 3.3 through 3.6 is supported, including components in Vue 3.6's Vapor mode.

#### Imports

There are two entry points: `@qnx/composables` for the form and response helpers, and `@qnx/composables/axios` for the composables. Import what you use by name, and your bundler leaves out the rest:

```ts
import { useAxios } from '@qnx/composables/axios'
```

The package ships ES modules only. `require()` loads them too on Node 20.19 or later, so a CommonJS app or test runner can use it, and gets the same copy `import` does: an instance set through one is the one the other uses. In a CommonJS TypeScript project, set `"module": "nodenext"` (TypeScript 5.8+) or `"node20"` (TypeScript 5.9+); `"node16"` assumes a Node that can't `require()` ES modules and reports an error.

## 💡 Usage

### Core Utilities

#### objectToFormData

Transforms a plain object into a `FormData` instance. Handles nested objects, `Date`, `File`, and `Blob` values recursively. Refs are read through, so a `reactive()` form, a `ref()` holding one, or an object of refs all work.

Both form helpers leave out `null`, `undefined`, `""`, `NaN`, functions and symbols, and send `0` and `false`. `null` or `undefined` as the whole input gives an empty result. An object that contains itself throws a `TypeError` naming the key, as `JSON.stringify` does.

```ts
import { objectToFormData } from '@qnx/composables'

const formData = objectToFormData({
  name: 'foo',
  profileImage: fileObject // File or Blob
})
```

#### objectToQueryString

Converts an object into a URL-encoded query string, including support for nested objects. Like `objectToFormData`, it reads refs through; inside a `computed`, it tracks the reactive values it reads.

```ts
import { objectToQueryString } from '@qnx/composables'

const queryString = objectToQueryString({
  name: 'foo',
  address: 'bar'
})
// => "name=foo&address=bar"
```

#### Response helpers

Everything [`@qnx/client`](https://github.com/yatendra121/qnx/tree/main/packages/client) 1.0 exports is re-exported: `ApiResponse`, `ApiSuccessResponse`, `ApiErrorResponse`, `isApiErrorResponse` and the body types.

```ts
import { ApiErrorResponse, isApiErrorResponse } from '@qnx/composables'

if (isApiErrorResponse(body)) form.setErrors(new ApiErrorResponse(body).getErrors())
```

### Axios Integration

Import from the `@qnx/composables/axios` sub-path:

#### setAxiosInstance

Every composable sends its requests through one axios instance. Set it once, at startup:

```ts
import { setAxiosInstance } from '@qnx/composables/axios'

const api = setAxiosInstance({ baseURL: '/api' })

// It returns the instance, for interceptors:
api.interceptors.request.use((config) => {
  config.headers.Authorization = `Bearer ${token}`
  return config
})
```

You can also pass an instance you created yourself: `setAxiosInstance(axios.create({ ... }))`.

#### provideAxiosInstance

Gives one app its own instance, which its components use instead of the global one. On a server, where each request creates its own app, that gives each request its own instance, such as one that forwards the visitor's cookies:

```ts
import { provideAxiosInstance } from '@qnx/composables/axios'

// In the server's request handler
const app = createSSRApp(App)
provideAxiosInstance(app, { baseURL: 'http://api.internal', headers: { cookie: req.headers.cookie } })
const html = await renderToString(app)
```

The composables look for it where `inject()` works: in `setup`, in a lifecycle hook such as `onServerPrefetch`, or in `app.runWithContext()`. `useAxios` and `useAsyncAxiosGenerator` keep the instance they found, so `execute()` from an event handler and pages read later use it too. `useAsyncAxios` looks when it is called, so call it before any `await`; after one, it uses the global instance. To give part of an app its own instance, `provide(axiosInstanceKey, instance)` in a component.

#### useAxios

Returns reactive refs for the response body, its loading state and errors. The request is sent right away:

```ts
import { useAxios } from '@qnx/composables/axios'

const { data: users, isLoading, errorData } = useAxios<User[]>('/users')
```

Pass a getter (or a ref) as the URL to send the request again whenever it changes. A request still in flight for the old URL is cancelled, so its answer never replaces the new one:

```ts
const props = defineProps<{ id: number }>()
const { data: user } = useAxios<User>(() => `/users/${props.id}`)
```

A getter that throws because its data hasn't loaded yet (`user.value.id` while `user` is `undefined`) puts the error in `error` and fetches once the data arrives.

The refetching stops when the component unmounts. It needs a component (or `effectScope()`) to stop with, so called from an event handler or a plain module, a ref or getter URL is only read when a request is sent.

Destructure the result, as above: refs inside a plain object (`req.isLoading`) are not unwrapped in templates, so `v-if="req.isLoading"` would always be true.

`data` is a shallow ref: each response replaces it, but editing a field inside it doesn't trigger updates. To edit a response, copy it into your own `ref()` or `reactive()`, or assign a new object to `data.value`.

For a request that a user action sends, such as a form submit, pass `immediate: false` and call `execute()`. It resolves with the response body, or `undefined` if the request failed:

```ts
const { execute, isLoading, errorData } = useAxios<User>('/users', { method: 'POST', immediate: false })

const onSubmit = async () => {
  const user = await execute({ data: form })
  if (user) router.push(`/users/${user.id}`)
  // otherwise errorData.value?.errors has the field errors
}
```

#### useAsyncAxios

Promise-based request — awaits the response and returns the data directly.

```ts
import { useAsyncAxios } from '@qnx/composables/axios'

const users = await useAsyncAxios<User[]>('/users')
```

#### useAsyncAxiosGenerator

An async generator for paginated data fetching. Yields one page at a time and advances when `.next()` is called.

```ts
import { useAsyncAxiosGenerator } from '@qnx/composables/axios'

for await (const page of useAsyncAxiosGenerator<UserPage>('/users', { params: { search: 'jo' } })) {
  users.push(...page.data)
}
```

It isn't tied to a component. To stop it when one unmounts, pass a `signal`: the request in flight, or the next one, rejects with axios's `CanceledError`, and a `delay` is cut short:

```ts
const controller = new AbortController()
onUnmounted(() => controller.abort())

try {
  for await (const page of useAsyncAxiosGenerator<UserPage>('/users', { signal: controller.signal })) {
    users.push(...page.data)
  }
} catch (e) {
  if (!axios.isCancel(e)) throw e
}
```

Breaking out of the loop stops it too: no further page is requested.

#### readErrorResponse

Reads a failed request's status and error body. `useAxios` uses it for `errorData`; call it yourself after `useAsyncAxios`.

```ts
import { readErrorResponse, useAsyncAxios } from '@qnx/composables/axios'

try {
  await useAsyncAxios('/users', { method: 'POST', data })
} catch (e) {
  const { status, data: body } = readErrorResponse(e) // throws again if there is no error body
  form.setErrors(body?.errors ?? {})
}
```

#### onUnauthenticated

Registers a global callback invoked automatically when a `401 Unauthorized` response is received.

```ts
import { onUnauthenticated } from '@qnx/composables/axios'

onUnauthenticated(() => {
  router.push('/login')
})
```

## 🖥️ Server-side rendering and other environments

The composables use no `window`, `document` or storage. They need `setTimeout` and `AbortController`, and `objectToFormData` needs a global `FormData`: browsers, Node 20.19+, Deno, Bun and edge workers all have them.

While Vue renders on the server (`renderToString` or a stream):

- **`useAxios` doesn't send its request.** The render doesn't wait for it, so its body would be thrown away, and a relative `baseURL` such as `/api` fails on the server. It renders the loading state (`isLoading` is `true`), which is what the client renders first, so hydration matches, and the client then sends the request. A request you send yourself, with `execute()` or `useAsyncAxios` (as in `onServerPrefetch`), is still sent.
- **No state is carried from server to client.** If the server renders data that `useAxios` fetched, the client's first render shows the loading state and hydration won't match. To render fetched data on the server, use your framework's tools for it, such as Nuxt's `useFetch` or `useAsyncData`, or Pinia state transfer.
- **`onUnauthenticated` in a component does nothing.** The server never unmounts components, so the handler would never be removed and each page rendered would add one.
- **`setAxiosInstance` and an app-wide `onUnauthenticated` are shared by every request the server handles.** Call them once at startup. For an instance per request, such as one that forwards the visitor's cookies, use [`provideAxiosInstance`](#provideaxiosinstance) on each request's app; with `setAxiosInstance`, concurrent requests would use each other's.

Outside a server render, as in a Node script or a test, `useAxios` sends its request as usual.

### One copy of Vue

The composables must run on the same copy of Vue as your app: with a second copy, a component's refs don't update what it renders, and unmounting doesn't abort its request. That happens when the package resolves its own `vue`, as a package linked from a monorepo workspace does (`"@qnx/composables": "workspace:*"`). In development Vite dedupes `vue` for you, so it only shows in a production build. Tell your bundler to use one copy:

```ts
// vite.config.ts
export default defineConfig({
  resolve: { dedupe: ['vue'] }
})
```

## 📘 API Reference

### Core Utilities

| Function                              | Description                                     |
| ------------------------------------- | ----------------------------------------------- |
| `objectToFormData(obj, prefix?)`      | Recursively converts an object to `FormData`    |
| `objectToQueryString(obj, prefix?)`   | Converts an object to a URL query string        |

Both take the object and an optional `prefix` that nests the top-level keys (`user[name]`), and follow the same rules. Nested keys are bracketed (`user[city]`, `ids[0]`). Dates become ISO strings. `0` and `false` are sent; `null`, `undefined`, `""`, `NaN`, invalid dates and empty objects are left out. A `Blob` or `File` is appended to `FormData` and left out of a query string.

### Axios Composables

Imported from `@qnx/composables/axios`.

Each composable takes the URL first and a `RequestConfig`: axios's `RawAxiosRequestConfig` without `url`, plus the composable's own options. The response body type defaults to `unknown`, never `any`; pass it as the first type argument, as in `useAxios<User>()`.

#### useAxios

```ts
useAxios<T, E>(url: MaybeRefOrGetter<string>, options?: UseAxiosOptions): UseAxiosReturn<T, E>
```

`options` is the axios request config (`method`, `data`, `params`, `headers`, `signal`, …) plus two options of its own:

| Option           | Default | Description |
| ---------------- | ------- | ----------- |
| `immediate`      | `true`  | Send the request right away, and again when a ref or getter URL changes. With `false`, nothing is sent until `execute()`, which reads the URL's current value |
| `abortOnUnmount` | `true`  | Abort a request still pending when its component unmounts. Set `false` for a save that should complete after the user navigates away. Outside a component there is nothing to unmount |

| Returned Ref / Method | Type              | Description                           |
| --------------------- | ----------------- | ------------------------------------- |
| `data`                | `ShallowRef<T>`   | Response body of the latest successful request. Assign a new body to change it; editing a field inside doesn't trigger updates |
| `errorData`           | `ShallowRef<E>`   | Error body: a `@qnx/response` error of any status, or any 400/422 body. `E` defaults to `ApiErrorResponseValue` |
| `error`               | `ShallowRef<Error>` | Any other failure (no response, or a 5xx/403/404 body that isn't an API error), with the axios error as `cause` |
| `isLoading`           | `Readonly<Ref<boolean>>` | `true` while the request is in flight |
| `isFinished`          | `Readonly<Ref<boolean>>` | `true` once the request completes or is aborted |
| `isAborted`           | `Readonly<Ref<boolean>>` | `true` if the request was aborted     |
| `abort(message?)`     | `Function`        | Aborts the in-flight request through its `AbortSignal` |
| `execute(config?)`    | `Function`        | Sends the request (again), cancelling one in flight, and resolves with the response body, or `undefined` if it failed or was aborted. `config` is shallow-merged over the original. `data` keeps its value until the new one arrives. Never rejects |

#### useAsyncAxios

```ts
useAsyncAxios<T>(url: string, config?: RequestConfig): Promise<T>
```

Resolves with the response body and rejects with axios's error. `config` reaches axios as is: pass an `AbortController`'s `signal` in it to cancel the request.

#### useAsyncAxiosGenerator

```ts
useAsyncAxiosGenerator<T>(url: string, options?: UseAsyncAxiosGeneratorOptions<T>): AsyncGenerator<T>
```

`options` is the axios request config plus:

| Option          | Default | Description |
| --------------- | ------- | ----------- |
| `params`        |         | Query params sent with every page, next to `page` and `page_size`. Sent as axios `params`, so they are encoded as in `useAxios` |
| `pageSize`      | `10`    | Records per page, sent as `page_size`. Must be a positive number, or the first `.next()` rejects with a `RangeError` |
| `page`          | `1`     | The page to start from. `.next(n)` jumps to page `n`. Pages are whole numbers from 1; anything else rejects with a `RangeError` |
| `delay`         | `0`     | Milliseconds to wait between pages |
| `getTotalCount` |         | Reads the total record count from a page |

It stops after the page that reaches the total (`getTotalCount` reads `response.total`, then `response.data.total`, by default), or after a page with no records (`response.data` or `response.data.data` is an empty array). For any other response shape without a total it doesn't stop on its own, so stop iterating yourself.

#### readErrorResponse

```ts
readErrorResponse<T>(error: AxiosError<T> | unknown): { status: number; statusText: string; data: T | undefined }
```

A typed `AxiosError<Body>` infers `T`; for anything else, such as the `unknown` of a `catch`, `T` defaults to `ApiErrorResponseValue`. It decides by status and body:

| Response | Behavior |
| -------- | -------- |
| 401 | Calls the handler set by `onUnauthenticated`; `data` is `undefined` |
| A `@qnx/response` error body (has a string `errorCode`), any other status | `data` is the body, so 403, 404, 409 and 429 messages and field errors are readable |
| 400 or 422 with any other body | `data` is the body, for APIs that don't send an `errorCode` |
| Anything else, or no response | Throws an `Error` with the axios error as `cause` |

#### onUnauthenticated

```ts
onUnauthenticated(fn: () => unknown): () => void
```

The handler's return value is ignored, so `onUnauthenticated(() => router.push('/login'))` type-checks.

While an async handler is running, further 401s don't run it again, so requests failing together redirect once. Return its promise (`async () => { await logout(); router.push('/login') }`) to get this.

Returns a function that removes the handler. Called outside a component, it sets the app-wide handler, and a later call replaces it. Called in a component, the handler applies while that component is mounted, over the app-wide one, and is removed when it unmounts.

#### setAxiosInstance / provideAxiosInstance / getAxiosInstance

```ts
setAxiosInstance(instanceOrConfig: AxiosInstance | CreateAxiosDefaults): AxiosInstance
provideAxiosInstance(app: App, instanceOrConfig: AxiosInstance | CreateAxiosDefaults): AxiosInstance
getAxiosInstance(): AxiosInstance
axiosInstanceKey: InjectionKey<AxiosInstance>
```

`setAxiosInstance` sets the global instance; it starts as `axios.create()`. `provideAxiosInstance` gives one app its own, and `provide(axiosInstanceKey, instance)` gives one component and its children their own. Given a config, both create the instance with `axios.create(config)`, and both return it. `getAxiosInstance` returns the instance the composables would use where it is called: the provided one where `inject()` works, otherwise the global one.

## ⬆️ Upgrading from 0.8

| 0.8 | 1.0 |
| --- | --- |
| `AxiosPlugin.setInstance(i)` / `AxiosPlugin.getInstance()` | `setAxiosInstance(i)` / `getAxiosInstance()` |
| `useAxios`: `response` | `data` |
| `useAxios`: `loading`, `finished` | `isLoading`, `isFinished` |
| `useAxios`: `aborted`, `canceled` | `isAborted` |
| `useAxios`: `cancel()` | `abort()` |
| `useAxios(url, config, { immediate, abortOnUnmount })` | `useAxios(url, { ...config, immediate, abortOnUnmount })` |
| `useAxios`: `errorResponse` | `errorData`, typed `ApiErrorResponseValue` instead of `any`; pass your own as `useAxios<T, MyError>()` |
| `useAxios`: `data.value.field = x` re-renders (deep ref) | `data` is shallow: assign a new object, or copy the body into your own `ref()` to edit it |
| `useAxios`: writing `isLoading` / `isFinished` / `isAborted` | Read-only; to mirror `isLoading` into a store, sync one way (VueUse: `syncRef(isLoading, storeLoading, { direction: 'ltr' })`) |
| `useAxios<T>` with `T` defaulting to `any` | `T` defaults to `unknown`: pass the body type, as in `useAxios<User>()` |
| `objectToFormData(obj, form, namespace)` | `objectToFormData(obj, prefix)`; to add to an existing `FormData`, append the entries yourself |
| `useAxios` / `useAsyncAxios` cancel through a `CancelToken` | Through an `AbortSignal`. A mock adapter must listen to `config.signal` |
| `useAsyncAxios(url, config, { cancelToken })` | `useAsyncAxios(url, { ...config, signal })` |
| `cancelToken` export | `axios.CancelToken`, or better an `AbortController` |
| `setHandleUnauthenticated(fn)` | `onUnauthenticated(fn)` |
| `const { eResponse } = await useErrorResponse().getErrorResponse(e)` | `const { data } = readErrorResponse(e)`; `status` and `statusText` are plain values |
| `useAsyncAxiosGenerator(url, config, { page_size, queryParams, ... })` | `useAsyncAxiosGenerator(url, { ...config, pageSize, params, ... })`. `params` is sent as axios `params`, so an array is sent as `ids[]=1` instead of `ids[0]=1` |
| `AsyncAxiosGeneratorOptions` type | `UseAsyncAxiosGeneratorOptions` |
| Error bodies only for 400 and 422 | Also for any status whose body is a `@qnx/response` error, such as 404 or 409 |
| CommonJS build (`dist/*.cjs`), Node 18 | ES modules only; `require()` loads them on Node 20.19+ / 22.12+. CommonJS TypeScript projects need `"module": "nodenext"` (TS 5.8+) or `"node20"` (TS 5.9+) |

`@qnx/client` 1.0 changes the re-exported response classes too: see its [upgrade notes](https://github.com/yatendra121/qnx/tree/main/packages/client#%EF%B8%8F-upgrading-from-0x).

## 🤝 Contributing

Pull requests are welcome. For major changes, please open an issue first
to discuss what you would like to change.
Please make sure to update tests as appropriate.

## 📄 License

[MIT License](https://github.com/yatendra121/composables/blob/main/LICENSE.md) © 2023-PRESENT [Yatendra Kushwaha](https://github.com/yatendra121)
