## 1.0.0-beta.5 (2026-12-25)

Breaking changes

- useAxios: nothing is sent while the URL is an empty string. `useAxios('')` used to request the instance's `baseURL`; pass `'/'` or the whole URL instead
- useAxios: unmounting the component no longer aborts a save, meaning any request but a GET. A large upload, or any save on a slow connection, could be lost without an error. After unmounting, `execute()` still resolves with `undefined`, so a redirect after it doesn't run, and `error` is set if the save fails. To abort a save as before, call `abort()` in `onBeforeUnmount`

Features

- useAxios: the URL can be empty (`undefined`, `null`, `false`, `0` or `""`) while there is nothing to request, as in `` useAxios(() => storeId.value && `/stores/${storeId.value}/stock`) ``. The request is sent once there is a URL. When it becomes empty again, a request in flight is aborted, and `data` and the errors are cleared. The readme's way to wait for a value, `immediate: false` with a `watch`, didn't follow the other values in the URL and kept the old `data`

Package

- `dist` is compiled by TypeScript alone, one file per source file, instead of bundled. What you import is the same

Docs

- The readme shows how to wrap `useAxios` once for an API that wraps every body, and how to declare your own request options
- The readme's "Upgrading from 0.8" table listed options that 0.8 never had, and missed `useAsyncAxiosGenerator`

## 1.0.0-beta.4 (2026-12-22)

Breaking changes

- useAxios: `error` is set by every failure. A failure with a body in `errorData`, such as a 404 with a `@qnx/response` body, used to leave `error` empty, so a page that only checked `error` showed it as an empty list, or as the previous record. A form that shows both needs `v-if="error && !errorData?.errors"` for its general message
- objectToFormData: `""` and `null` are sent as an empty string instead of being left out, so a field the user cleared reaches the server. `undefined` and empty arrays still aren't sent. This applies to `VqForm` with `form-data` too: a server that rejects an empty optional field, such as `price=`, must now accept it. `objectToQueryString` still leaves empty values out
- deps: `axios` 1.2.4 or later is required. The types of 1.2.3 made `headers` required in every config

Bugs

- useAxios: `execute()` no longer rejects when an interceptor rejects with an object that can't be turned into a string. When an interceptor rejects with something other than an `Error` or a string, `error.value.message` is `Request failed` instead of `[object Object]`; the original is in `error.value.cause`

Types

- useAxios: `error` is typed with an optional `response`, so `error.value?.response?.status` works without `axios.isAxiosError()`
- `UseAxiosReturn` has the same defaults as `useAxios`, so `UseAxiosReturn<User>` works

Docs

- The readme is rewritten around common tasks, with complete components to copy
- The readme's way to copy `isLoading` to a store missed the first request, and left the loader on when the page was left mid-request

## 1.0.0-beta.3 (2026-12-21)

Breaking changes

- types: `errorData` and what `readErrorResponse` returns as `data` default to `ApiResponseValue` instead of `ApiErrorResponseValue`, so `errorCode` is optional: a 400 or 422 that `@qnx/response` didn't send may have none. Check with `isApiErrorResponse(body)` before passing the body to `new ApiErrorResponse()`, or pass your own type
- readErrorResponse: a 400 or 422 with an empty body (`""`, `null` or `undefined`) is thrown again instead of returned

Bugs

- useAxios: a 400 or 422 with an empty body sets `error`. It used to put the empty body in `errorData`, so neither `v-if="error"` nor `v-if="errorData"` showed that the request failed
- useAxios: a URL getter that throws, such as one reading a user that hasn't loaded, no longer breaks the component's setup in development. The error lands in `error`, and the request is sent once the getter returns a URL
- useAxios: `isLoading` stays `true` when a new request replaces the one in flight. A watcher with `flush: 'sync'` used to see it turn off and on again

Docs

- The readme covers filtered lists, saving, server rendering, how `execute()` merges its config, and that the form helpers leave out a cleared field

## 1.0.0-beta.2 (2026-12-06)

A smaller API, cut down to what the apps using it need. One entry point, five functions and the response classes.

Breaking changes

- The `@qnx/composables/axios` entry is removed: import everything from `@qnx/composables`. `axios` and `vue` are now required peer dependencies
- useAsyncAxiosGenerator is removed: request each page with `useAsyncAxios`
- provideAxiosInstance, axiosInstanceKey and getAxiosInstance are removed. `setAxiosInstance(instance)` takes an axios instance only (no `axios.create()` config) and returns nothing. Until it is called, requests go through axios itself
- The SSR handling is removed: `useAxios` with `immediate` sends during server rendering too, so fetch on the server with `useAsyncAxios` in `onServerPrefetch`, or only in the browser with `immediate: false` and `onMounted`
- useAxios: `isFinished` and `isAborted` are removed; use `isLoading`
- useAxios: `abortOnUnmount` is removed. A request in flight is always aborted when its component unmounts
- useAxios: a `signal` in the config is no longer accepted (`abort()` aborts the request), and `abort()` takes no message
- useAxios: `error` holds the request's own error, such as an `AxiosError` with its `response`, instead of an `Error` wrapping it as `cause`
- readErrorResponse: throws the original error again, instead of a new `Error` wrapping it as `cause`. It reads axios errors only (`axios.isAxiosError()`): a mock should reject with a real `AxiosError`
- readErrorResponse: the overload that inferred `T` from an `AxiosError<T>` is removed; pass the type argument, as in `readErrorResponse<MyError>(e)`
- objectToFormData and objectToQueryString take one argument: the `prefix` argument is removed. They no longer unwrap refs inside the object, check for cycles, or accept `null`. A `reactive()` object still works
- The `RequestConfig` and `UseAsyncAxiosGeneratorOptions` types are removed: use axios's `AxiosRequestConfig`, or `UseAxiosConfig` for `useAxios`

## 1.0.0-beta.1 (2026-12-06)

Breaking changes

- onUnauthenticated is removed: what a 401 does, such as sending the user to the login page, is the app's to decide. Add a response interceptor to your axios instance; the readme's Quick start shows one
- readErrorResponse / useAxios: a 401 is read like any other status. A `@qnx/response` error body fills `data` / `errorData`; any other body throws / sets `error`. It used to run the handler and leave both empty
- readErrorResponse: `data` is typed `T` instead of `T | undefined`, as only a 401 left it empty

## 1.0.0-beta.0 (2026-12-06)

Breaking changes

- deps: upgrade `@qnx/client` to `^1.0.0-beta.2`. Its types and classes are re-exported, so its breaking changes apply here too:
  - `getErrors()` returns `{}` instead of `undefined` when there are no field errors
  - `ApiErrorResponseValue` requires `errorCode` and no longer requires `errors` or `error`
  - `ApiSuccessResponse.getMessage()` and `ApiErrorResponse.getError()` are typed `string | undefined`
  - `T` defaults to `unknown` instead of `any` on `ApiResponse` and `ApiResponseValue`
  - `ApiErrors` is renamed `ApiResponseErrors`; `ApiMessage`, `ApiError`, `ApiResponseInterface`, `ApiSuccessResponseInterface` and `ApiErrorResponseInterface` are removed
- readErrorResponse / useAxios: a `@qnx/response` error body (one with a string `errorCode`) now fills `data` / `errorData` at any status other than 401, such as 403, 404, 409, 429 or 500, instead of throwing / setting `error`. 400 and 422 still fill it whatever the body
- objectToQueryString: `null`, `undefined`, `""`, `NaN` and invalid dates are left out, as `objectToFormData` already does, instead of being sent as `key=` (or `key=NaN`). Both helpers now share one walker, so they can't drift apart again
- useAxios: aborts through an `AbortController` `signal` instead of an axios `CancelToken`, which axios deprecated. A `signal` in the config also aborts the request, and a `cancelToken` in the config is passed on as is. A custom adapter or mock that only listens to `config.cancelToken` no longer sees `abort()`; listen to `config.signal`
- useAxios: returns one name per value: `isLoading`, `isFinished`, `isAborted` and `abort`. The aliases `loading`, `finished`, `canceled` and `cancel` are removed, and `aborted` is renamed `isAborted`
- useAxios: the `response` ref is renamed `data`. It holds the response body, which `execute()` and `useAsyncAxios` also resolve with
- useAxios: the `errorResponse` ref is renamed `errorData`, as `readErrorResponse()` calls the same body `data`
- useAxios: the response body type `T` defaults to `unknown` instead of `any`, as in `useAsyncAxios` and `useAsyncAxiosGenerator`
- objectToFormData: takes `(obj, prefix?)`, as `objectToQueryString` does. The `form` argument is removed and `namespace` is the second argument, renamed `prefix`
- setHandleUnauthenticated is renamed `onUnauthenticated`
- useAsyncAxios: the third argument, `{ cancelToken }`, is removed; pass an `AbortController`'s `signal` in the config. The config reaches axios as is, so no `cancelToken` is sent unless you pass one
- `cancelToken`, the re-export of axios's `CancelToken`, is removed
- AxiosPlugin is removed. Use `setAxiosInstance()` and the new `getAxiosInstance()`
- useErrorResponse is replaced by `readErrorResponse(error)`, which returns `{ status, statusText, data }` as plain values instead of a promise of refs. An `unknown` error's `data` is typed `ApiErrorResponseValue` by default
- useAxios: takes two arguments, `useAxios(url, options)`. The options `immediate` and `abortOnUnmount` move from the third argument into the request config, next to `method` and `data`, and are not sent to axios
- useAsyncAxiosGenerator: takes two arguments, `useAsyncAxiosGenerator(url, options)`, with the paging options in the request config. `queryParams` is renamed `params` and is sent as axios `params`, with `page` and `page_size`, so it is encoded as in the other composables (an array as `ids[]=1` instead of `ids[0]=1`, and an empty string as `q=` instead of left out), `page_size` is renamed `pageSize` (the query param sent is still `page_size`), and `AsyncAxiosGeneratorOptions` is renamed `UseAsyncAxiosGeneratorOptions`
- useAxios: a request still pending when the component (or effect scope) that called `useAxios` unmounts is aborted, so it no longer runs on and writes into refs nobody reads. Pass `abortOnUnmount: false` to keep the old behaviour
- useAxios: the error body type `E` defaults to `ApiErrorResponseValue` instead of `any`, so `errorData` is typed. Code that read fields the type doesn't list gets `unknown` for them; pass your own type, as in `useAxios<User, MyError>()`
- useAxios: `data` is a shallow ref, like `errorData` and `error`. A new response still updates it, but changing a field inside the body (`data.value.name = 'x'`) no longer triggers updates; assign a new object instead (`data.value = { ...data.value, name: 'x' }`), or copy the body into your own `ref()` / `reactive()` to edit it. `data.value` is now the body itself, the same object `execute()` resolves with, instead of a deep reactive proxy of it
- useAxios: `isLoading`, `isFinished` and `isAborted` are typed read-only. They were never meant to be set from outside: a consumer setting `isLoading` to `false` made `abort()` do nothing
- vue: the peer dependency is `^3.3.0` instead of `*`, for `toValue()`
- axios: the peer dependency is `^1.2.3` instead of `*`. The types use `RawAxiosRequestConfig`, which axios first exports in 1.2.3; with an older axios, TypeScript reports it missing
- build: the package ships ES modules only; the CommonJS build (`dist/*.cjs`) is removed, and Node 20.19 or later (or 22.12 or later) is required. `require()` still works there, as Node loads ES modules for it, and now returns the same module `import` does. With both builds, an app that imported the package and also required it (directly or through a CommonJS dependency) had two copies, each with its own `setAxiosInstance` instance, `onUnauthenticated` handler and `axiosInstanceKey`. A CommonJS TypeScript project needs `"module": "nodenext"` (TypeScript 5.8+) or `"node20"` (TypeScript 5.9+); `"node16"` reports TS1479
- types: the request config of `useAxios`, `execute()`, `useAsyncAxios` and `useAsyncAxiosGenerator` is the new `RequestConfig`, axios's `RawAxiosRequestConfig` without `url`. A `url` in an object literal is now a type error instead of being silently ignored; a config typed `RawAxiosRequestConfig` is still accepted
- readErrorResponse: an untyped `AxiosError`, such as what `axios.isAxiosError(e)` narrows to (`AxiosError<any>`), gets `data` typed as the `@qnx/response` error body instead of `any`

Bugs

- useAxios / useAsyncAxios: a `cancelToken` passed in the request config is no longer replaced by the library's own, so cancelling it cancels the request
- build: `@qnx/client` is imported instead of copied into `dist`. The copy did not match the types, which already pointed at the real package, and an app that also installed `@qnx/client` got a second set of classes, so `instanceof ApiResponse` could fail
- useAxios: once `abort()` runs, a response or failure that still arrives (an async interceptor, or an adapter that ignores the cancel token) no longer overwrites `data`, `error` or `errorData`
- useAxios / readErrorResponse: a rejection that is not an `AxiosError` (an interceptor rejecting with a string, `null` or `undefined`) becomes an `Error` carrying that value as `message` and `cause`, instead of a `TypeError`
- useAsyncAxiosGenerator: a `pageSize` that is not a positive number now rejects with a `RangeError` instead of requesting pages forever
- useAsyncAxiosGenerator: a non-`Error` rejection is wrapped with the original value as `cause`
- onUnauthenticated: takes a handler that returns anything, so `() => router.push('/login')` type-checks; it was rejected because it returns a promise of a navigation result
- useAsyncAxiosGenerator: `params` is typed `object`, so a value typed with an `interface` is accepted
- useAsyncAxiosGenerator: a `total` that isn't a number or a numeric string, such as an object, counts as no total instead of being compared as is
- readErrorResponse: a rejection whose `response` has no numeric `status` is treated as having no response, and a missing `statusText` reads as `""`
- useAxios: a non-`Error` value thrown while reading a failure is wrapped in an `Error` before it reaches `error`
- useAxios: a URL getter that throws, such as `` () => `/users/${user.value.id}` `` before `user` has loaded, or an axios instance that throws synchronously, no longer makes `useAxios` / `execute()` throw and leave `isLoading` stuck at `true`. The error lands in `error` as is, and a getter URL fetches once the data it reads arrives
- useAxios: a request cancelled through the caller's own `signal` or `cancelToken` sets `isAborted`, as `abort()` does
- onUnauthenticated: while an async handler is running, further 401s don't run it again, so several requests failing at once when a session expires redirect once, and a handler whose own logout request gets a 401 no longer runs itself in a loop. A synchronous handler still runs for every 401
- objectToFormData / objectToQueryString: functions and symbols are left out instead of being sent as their source code (`onChange=()%20%3D%3E...`), as `JSON.stringify` does
- objectToFormData / objectToQueryString: an object that contains itself throws a `TypeError` naming the key instead of overflowing the stack
- objectToFormData / objectToQueryString: `null` or `undefined`, such as a form that hasn't loaded, gives an empty result instead of throwing
- useAsyncAxiosGenerator: a `page` or `.next(page)` that isn't a whole number from 1 (0, a negative, a fraction, `NaN`) rejects with a `RangeError`. Page 0 used to request one page too many, and `NaN` never stopped on the total
- useAxios: while Vue renders on the server, the request isn't sent: the render didn't wait for it, so its body was thrown away, and with a relative `baseURL` it failed and logged an error on every page. It renders the loading state, as the client's first render does, so hydration matches, and the client sends it. `execute()` and `useAsyncAxios` still send on the server
- onUnauthenticated: in a component rendered on the server it does nothing; the server never unmounts components, so each page rendered added a handler that was never removed
- useAsyncAxiosGenerator: aborting the `signal` cuts a `delay` short instead of waiting it out before the next request is cancelled, and the timer and abort listener are removed after each delay
- readErrorResponse / useAxios: a request that got no response (offline, a timeout, CORS) no longer logs `API Error (No response)` to the console. The error is still thrown, and `useAxios` still keeps it in `error`; the log printed it a second time for every such request, and the app couldn't turn it off
- useAxios: requests go through the axios instance set when they are sent, not the one set when `useAxios` ran, so `execute()` after a later `setAxiosInstance()` uses the new instance, as `useAsyncAxios` already did
- objectToFormData / objectToQueryString: a ref, at the top or nested (`{ name }` with `const name = ref('')`), is read through instead of sending the ref's internals (`name[__v_isRef]=true`, `name[_value]=...`)
- `@qnx/composables` (the form and response helpers) no longer needs `vue` installed, as its optional peer dependency promises; only `@qnx/composables/axios` imports it
- build: importing `@qnx/composables/axios` creates no axios instance; the default one is created on first use. An app that imports only `readErrorResponse` no longer bundles axios
- build: `@qnx/client` is re-exported by name instead of with `export *`, so a bundler that keeps it external can still drop the parts an app doesn't import
- build: the published code isn't minified, so stack traces in an app show real names; the app's own build minifies it
- package: `CHANGELOG.md` is published with the package
- package: `@qnx/composables/package.json` is exported, for tools that read a package's manifest

Features

- response: re-export `isApiErrorResponse` from `@qnx/client`, plus `getField()` on `ApiResponse` / `ApiSuccessResponse` and `ApiErrorCode` listing the built-in codes
- useAxios: the URL can be a ref or a getter, such as `` useAxios(() => `/users/${id.value}`) ``. Every request reads its current value, and with `immediate` (the default) the request is sent again when the value changes, cancelling the one in flight, so a late answer for the old URL never replaces the new one. The watcher stops with the component or effect scope. Outside one there is nothing to stop it, so there the URL is only read when a request is sent
- axios: `provideAxiosInstance(app, instanceOrConfig)` gives one app its own axios instance, which the composables in its components use instead of the global one. On a server, where each request creates its own app, it gives each request its own instance, such as one that forwards the visitor's cookies. `provide(axiosInstanceKey, instance)` does the same for one component and its children. `useAxios` and `useAsyncAxiosGenerator` keep the instance they find in setup, so `execute()` from an event handler and pages read later use it; `getAxiosInstance()` returns the provided instance where `inject()` works
- types: `UseAxiosReturn`, `ErrorResponse` and `UseAsyncAxiosGeneratorOptions` have default type arguments, so a wrapper can write `UseAxiosReturn<User>`. `RequestConfig` is exported
- onUnauthenticated: returns a function that removes the handler. Called in a component (or effect scope), the handler applies while it is mounted, over the app-wide one, and is removed when it unmounts, so it never outlives the router or store it uses. Called outside one it still replaces the app-wide handler
- useAxios: `execute(config?)` sends the request again (a newer call cancels one still in flight, whose late result is ignored) and resolves with the response body, or `undefined` if it failed. `immediate: false` holds the first request until `execute()` is called
- axios: `setAxiosInstance({ baseURL })` accepts an axios config and creates the instance, and returns the instance in use, for adding interceptors
- useAsyncAxiosGenerator: stops after a page with no records (`data` or `data.data` is an empty array), so a list without a total no longer pages forever
- useAsyncAxiosGenerator: `pageSize` defaults to 10 when not given
- axios: `getAxiosInstance()` returns the instance the composables use, next to `setAxiosInstance()`
- useAsyncAxiosGenerator: the default `getTotalCount` reads a top-level `total` (as `@qnx/response` 1.0 sends it with `setAdditional`) before `data.total`; before, such a list was requested forever

Types

- readErrorResponse: accepts the `unknown` value of a `catch (e)` without a cast; pass the body type as `readErrorResponse<Body>(e)`. A typed `AxiosError<Body>` infers it
- objectToFormData / objectToQueryString: accept values typed with an `interface`, which have no index signature and were rejected by `Record<string, unknown>`
- useAxios / useAsyncAxios / useAsyncAxiosGenerator: the request config argument is optional

Internal

- source: flattened `src/libs/core/**` and `src/libs/integrations/axios/**` into `src/` and `src/axios/`, with one file per composable

## 0.8.10 (2026-11-04)

Bugs

- objectToFormData: send `0` and `false` instead of dropping them; empty strings are still dropped
- objectToFormData: stop throwing on an invalid `Date`, and on Node 18, which has no global `File`
- objectToQueryString: send `Date` values as ISO strings instead of dropping them
- useAxios: 5xx, 403, 404 and network failures no longer end in an unhandled rejection
- useAsyncAxiosGenerator: send `page_size`, which was only used locally to decide when to stop, so results could end early if the server's default differed
- useAsyncAxiosGenerator: support a `url` that already has a query string, and skip the delay after the last page
- useErrorResponse: a failing 401 handler is logged instead of rejecting unobserved or replacing the result; remove debug logging
- package: `require` now resolves to the CommonJS build, which was built but unreachable
- package: declare `@qnx/client`, which the published types re-export

Features

- useAxios: add an `error` ref for failures `errorResponse` can't carry
- useErrorResponse: thrown errors keep the axios error as `cause`

Chore

- add a `type-check` script and run it in CI

## 0.8.1 (2026-05-27)

Features

- useAxios: expose errorResponse ref in UseAxiosReturn interface

Bugs

- useErrorResponse: fix dead async path in executeFunction; async 401 handlers were never awaited
- useErrorResponse: fix wrong type Promise<() => void> → Promise<void>
- useAxios: guard cancel errors in catch to prevent unhandled promise rejections on abort
- useAxios: fix null access on optional queryParams in useAsyncAxiosGenerator
- useAxios: remove debug console.log statements; rename deley → delay
- form: fix str inferred as never[]; replace hasOwnProperty with Object.hasOwn; fix Blob/File append logic
- vite.config: remove invalid tsconfigPaths from resolve options

Chore

- deps: update devDependencies to latest versions

## 0.8.0 (2026-04-05)

Features

- lib: add @qnx/client lib
- docs: update readme file
- ci: update node version

## 0.7.0 (2025-06-29)

Features

- lib: update deps
- ci: update node version

Bugs

- build: remove unusable codes

## 0.6.21 (2024-12-06)

Bugs

- build: typescript version conflict

## 0.6.20 (2024-12-06)

Features

- useAxios: console added
- lib: update deps

## 0.6.7 (2024-03-13)

Bugs

- docs: highlight functions

## 0.6.7 (2024-03-13)

Features

- docs: added more details of composables
