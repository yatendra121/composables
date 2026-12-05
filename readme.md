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
    - [useAxios](#useaxios)
    - [useAsyncAxios](#useasyncaxios)
    - [useAsyncAxiosGenerator](#useasyncaxiosgenerator)
    - [useErrorResponse](#useerrorresponse)
    - [setHandleUnauthenticated](#sethandleunauthenticated)
- [API Reference](#-api-reference)
  - [Core Utilities](#core-utilities-1)
  - [Axios Composables](#axios-composables)
- [Contributing](#-contributing)
- [License](#-license)

## 🚀 Features

| Feature                    | Description                                                    |
| -------------------------- | -------------------------------------------------------------- |
| 📦 Form Utilities          | Convert objects to `FormData` or query strings with ease       |
| ⚡ Reactive Requests       | `useAxios` returns reactive refs for response, loading, cancel |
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

@qnx/composables has optional peer dependencies depending on the features you use:

```bash
# Required for Axios integration features
npm install axios vue
```

## 💡 Usage

### Core Utilities

#### objectToFormData

Transforms a plain object into a `FormData` instance. Handles nested objects, `Date`, `File`, and `Blob` values recursively.

```ts
import { objectToFormData } from '@qnx/composables'

const formData = objectToFormData({
  name: 'foo',
  profileImage: fileObject // File or Blob
})
```

#### objectToQueryString

Converts an object into a URL-encoded query string, including support for nested objects.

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

Every composable sends its requests through one axios instance. Set yours once, at startup, to add a `baseURL` or interceptors:

```ts
import axios from 'axios'
import { setAxiosInstance } from '@qnx/composables/axios'

setAxiosInstance(axios.create({ baseURL: '/api' }))
```

#### useAxios

Returns reactive refs for `response`, `loading`, and cancel controls. The request fires immediately on call.

```ts
import { useAxios } from '@qnx/composables/axios'

const { response, isLoading, abort } = useAxios<User[]>('/users', { method: 'GET' })
```

#### useAsyncAxios

Promise-based request — awaits the response and returns the data directly.

```ts
import { useAsyncAxios } from '@qnx/composables/axios'

const users = await useAsyncAxios<User[]>('/users', { method: 'GET' })
```

#### useAsyncAxiosGenerator

An async generator for paginated data fetching. Yields one page at a time and advances when `.next()` is called.

```ts
import { useAsyncAxiosGenerator } from '@qnx/composables/axios'

const generator = useAsyncAxiosGenerator('/users', { method: 'GET' }, {
  queryParams: { search: 'jo' },
  pageSize: 10
})

const { value } = await generator.next()
```

#### useErrorResponse

Processes an `AxiosError` and returns structured reactive refs for status, statusText, and the error response body.

```ts
import { useErrorResponse } from '@qnx/composables/axios'

const { getErrorResponse } = useErrorResponse()

try {
  await useAsyncAxios('/users', { method: 'GET' })
} catch (e) {
  const { status, eResponse } = await getErrorResponse(e)
}
```

#### setHandleUnauthenticated

Registers a global callback invoked automatically when a `401 Unauthorized` response is received.

```ts
import { setHandleUnauthenticated } from '@qnx/composables/axios'

setHandleUnauthenticated(() => {
  router.push('/login')
})
```

## 📘 API Reference

### Core Utilities

| Function                              | Description                                     |
| ------------------------------------- | ----------------------------------------------- |
| `objectToFormData(obj, form?, ns?)`   | Recursively converts an object to `FormData`    |
| `objectToQueryString(obj, prefix?)`   | Converts an object to a URL query string        |

Both follow the same rules. Nested keys are bracketed (`user[city]`, `ids[0]`). Dates become ISO strings. `0` and `false` are sent; `null`, `undefined`, `""`, `NaN`, invalid dates and empty objects are left out. A `Blob` or `File` is appended to `FormData` and left out of a query string.

### Axios Composables

Imported from `@qnx/composables/axios`.

#### useAxios

```ts
useAxios<T, E>(url: string, config?: RawAxiosRequestConfig, options?: { abortOnUnmount?: boolean; immediate?: boolean }): UseAxiosReturn<T, E>
```

The request is sent right away. Pass `{ immediate: false }` to send it only when you call `execute()`, which also refetches:

```ts
const { response, execute } = useAxios<User>('/users/7', { method: 'GET' }, { immediate: false })

await execute() // sends the request
await execute({ params: { fresh: 1 } }) // again, with extra config
```

A request still pending when its component unmounts is aborted. Pass `{ abortOnUnmount: false }` to let it finish, for example a save that should complete after the user navigates away. Called outside a component, such as in an event handler, `useAxios` is never aborted for you.

| Returned Ref / Method | Type              | Description                           |
| --------------------- | ----------------- | ------------------------------------- |
| `response`            | `Ref<T>`          | Reactive response data                |
| `errorResponse`       | `Ref<E>`          | Error body: a `@qnx/response` error of any status, or any 400/422 body. `E` defaults to `ApiErrorResponseValue` |
| `error`               | `Ref<Error>`      | Any other failure (no response, or a 5xx/403/404 body that isn't an API error), with the axios error as `cause` |
| `isLoading`           | `Ref<boolean>`    | `true` while the request is in flight |
| `isFinished`          | `Ref<boolean>`    | `true` once the request completes     |
| `loading`             | `Ref<boolean>`    | Alias for `isLoading`                 |
| `finished`            | `Ref<boolean>`    | Alias for `isFinished`                |
| `aborted`             | `Ref<boolean>`    | `true` if the request was aborted     |
| `canceled`            | `Ref<boolean>`    | Alias for `aborted`                   |
| `abort(message?)`     | `Function`        | Aborts the in-flight request through its `AbortSignal` |
| `cancel(message?)`    | `Function`        | Alias for `abort`                     |
| `execute(config?)`    | `Function`        | Sends the request (again), cancelling one in flight. `config` is shallow-merged over the original. `response` keeps its value until the new one arrives. Resolves when it settles and never rejects |

#### useAsyncAxios

```ts
useAsyncAxios<T>(url: string, config?: RawAxiosRequestConfig, option?: { cancelToken?: CancelTokenSource }): Promise<T>
```

Pass an `AbortController`'s `signal` in `config` to cancel the request. A `cancelToken` in `config` still works, and so does `option.cancelToken`, which is deprecated.

#### useAsyncAxiosGenerator

```ts
useAsyncAxiosGenerator<T>(url, config?, { queryParams?, pageSize?, page?, delay?, getTotalCount? }): AsyncGenerator<T>
```

`pageSize` (or `page_size`) defaults to 10 and is sent as the `page_size` query param. It must be a positive number; anything else rejects with a `RangeError` on the first `.next()`.

It stops after the page that reaches the total (`getTotalCount` reads `response.total`, then `response.data.total`, by default), or after a page with no records (`response.data` or `response.data.data` is an empty array). For any other response shape without a total it doesn't stop on its own, so stop iterating yourself.

#### useErrorResponse

```ts
getErrorResponse<T>(error: AxiosError<T> | unknown): Promise<{ status, statusText, eResponse: Ref<T | undefined> }>
```

Decides by status and body:

| Response | Behavior |
| -------- | -------- |
| 401 | Calls the handler set by `setHandleUnauthenticated`; `eResponse` stays empty |
| A `@qnx/response` error body (has a string `errorCode`), any other status | Populates `eResponse`, so 403, 404, 409 and 429 messages and field errors are readable |
| 400 or 422 with any other body | Populates `eResponse`, for APIs that don't send an `errorCode` |
| Anything else, or no response | Throws an `Error` with the axios error as `cause` |

#### setHandleUnauthenticated

```ts
setHandleUnauthenticated(fn: () => void | Promise<void>): void
```

#### setAxiosInstance / getAxiosInstance

```ts
setAxiosInstance(instance: AxiosInstance): void
getAxiosInstance(): AxiosInstance
```

Sets and returns the instance the composables use; it starts as `axios.create()`. `AxiosPlugin.setInstance` and `AxiosPlugin.getInstance` are the same two functions.

## 🤝 Contributing

Pull requests are welcome. For major changes, please open an issue first
to discuss what you would like to change.
Please make sure to update tests as appropriate.

## 📄 License

[MIT License](https://github.com/yatendra121/composables/blob/main/LICENSE.md) © 2023-PRESENT [Yatendra Kushwaha](https://github.com/yatendra121)
