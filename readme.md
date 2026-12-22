# @qnx/composables

Small Vue composables for calling an API with axios, plus helpers that turn a form into `FormData` or a query string. Requests keep their state in refs, are aborted when their component unmounts, and read [`@qnx/response`](https://github.com/yatendra121/qnx) error bodies for you.

## 📑 Table of Contents

- [Installation](#-installation)
- [Quick start](#-quick-start)
- [API](#-api)
  - [setAxiosInstance](#setaxiosinstance)
  - [useAxios](#useaxios)
  - [useAsyncAxios](#useasyncaxios)
  - [readErrorResponse](#readerrorresponse)
  - [objectToFormData, objectToQueryString](#objecttoformdata-objecttoquerystring)
  - [Response classes](#response-classes)
- [Upgrading from 0.8](#%EF%B8%8F-upgrading-from-08)
- [Contributing](#-contributing)
- [License](#-license)

## 📦 Installation

```bash
npm install @qnx/composables@next axios vue
```

1.0 is in beta, under the `next` tag. Without `@next` you get 0.8, which this readme doesn't describe.

`axios` (1.2.4 or later) and `vue` (3.3 or later) are peer dependencies. Everything is imported from `@qnx/composables`.

The package ships ES modules only; `require()` loads them on Node 20.19 or later.

## ⚡ Quick start

Give the composables your axios instance once, at startup. What happens on a 401, such as sending the user to the login page, is up to your app: add a response interceptor.

```ts
// main.ts
import axios from 'axios'
import { setAxiosInstance } from '@qnx/composables'
import router from './router'

const api = axios.create({ baseURL: '/api' })

api.interceptors.response.use(undefined, (error) => {
  if (axios.isAxiosError(error) && error.response?.status === 401) void router.push('/login')
  return Promise.reject(error)
})

setAxiosInstance(api)
```

Then fetch in any component:

```vue
<script setup lang="ts">
import { useAxios } from '@qnx/composables'

const { data: users, isLoading, error } = useAxios<User[]>('/users')
</script>

<template>
  <p v-if="isLoading">Loading…</p>
  <p v-else-if="error">Couldn't load the users.</p>
  <ul v-else>
    <li v-for="user in users" :key="user.id">{{ user.name }}</li>
  </ul>
</template>
```

## 🔌 API

| To | Use | A failure |
| --- | --- | --- |
| Show data, or a form's loading and error state, in a component | [`useAxios`](#useaxios) | Sets `error`, and `errorData` when there is a body to show |
| Await a result in a store, a router guard or a handler | [`useAsyncAxios`](#useasyncaxios) | Rejects; read it with [`readErrorResponse`](#readerrorresponse) |

### setAxiosInstance

```ts
setAxiosInstance(instance: AxiosInstance): void
```

Sets the axios instance every composable sends through, with your `baseURL`, headers and interceptors. Until you call it, they use axios itself. Requests read it when they are sent, so a later call applies to the next request.

### useAxios

```ts
useAxios<T = unknown, E = ApiResponseValue>(
  url: MaybeRefOrGetter<string>,
  options?: UseAxiosOptions // axios's request config without url and signal, plus { immediate?: boolean }
): {
  data: ShallowRef<T | undefined>
  error: ShallowRef<(Error & { response?: AxiosResponse<unknown> }) | undefined>
  errorData: ShallowRef<E | undefined>
  isLoading: Readonly<Ref<boolean>>
  execute: (config?: UseAxiosConfig) => Promise<T | undefined>
  abort: () => void
}
```

Sends a request and keeps its state in refs.

| Returns | |
| --- | --- |
| `data` | The body of the latest successful response. It keeps its value while the next request loads. |
| `error` | Set by every failure. If the server answered, `error.value.response` has the `status`: `v-if="error?.response?.status === 404"`. |
| `errorData` | Set along with `error` when the failure has a body the user can act on: a 400 or 422 with a body, or a `@qnx/response` error at any status (see [`readErrorResponse`](#readerrorresponse)). |
| `isLoading` | `true` while a request is in flight. |
| `execute(config?)` | Sends the request, with `config` merged over the options: a `params` or `headers` here replaces the one in the options, it isn't combined with it. Resolves with the body, or `undefined` if it failed or was aborted; it never rejects. A success without a body, such as a 204, resolves with `""`, so compare with `undefined`. |
| `abort()` | Aborts the request in flight. |

- By default the request is sent right away. When the URL is a ref or a getter, it is sent again whenever the URL changes. With `immediate: false`, nothing is sent until you call `execute()`: use it for a save, or the `POST` is sent when the component is set up.
- Destructure the result, as in these examples. Vue doesn't unwrap refs inside a plain object in a template, so in `const users = useAxios(…)`, `v-if="users.isLoading"` is always true.
- In a template, write `@click="execute()"` with the parentheses. Without them, the click event is passed as the config.
- A URL getter that throws sets `error` and sends nothing; the request is sent once the getter returns a URL. To wait for a value without showing an error, see [Waiting for a value](#waiting-for-a-value).
- `error` and `errorData` are cleared when the next request is sent. `data` isn't, so check `error` before showing it: after a failure it still holds the previous record.
- Only the latest request writes the refs: a new request aborts the one in flight.
- In a component, a request still in flight is aborted when the component unmounts. Call `useAxios` before any `await` in a function; after one, Vue no longer knows the component, so the request isn't aborted or sent again. A top-level `await` in `<script setup>` is fine.
- Inside `<KeepAlive>`, a hidden page's watchers keep running, so a URL that reads `useRoute()` is requested again when the user goes elsewhere, as `/users/undefined`. Use a prop instead, such as `props.id` with the route's `props: true`.

```ts
// Loads now, and again whenever props.id changes
const { data: user, isLoading } = useAxios<User>(() => `/users/${props.id}`)

// Sent on submit; a 422's field errors land in errorData
const form = reactive({ name: '', email: '' })
const { execute, errorData, isLoading: saving } = useAxios<User>('/users', {
  method: 'POST',
  immediate: false
})
const save = async () => {
  const user = await execute({ data: form })
  if (user !== undefined) router.push(`/users/${user.id}`)
}
```

If the form is a `ref`, send its value: `execute({ data: form.value })`. axios can't turn a `ref` into JSON, so nothing would be sent and `error` would be set.

A form shows the field errors from `errorData.errors`, and a general message for any other failure. That includes a 403 or 409, whose body has a message in `errorData.error` but no field errors:

```vue
<p v-if="errorData?.errors?.email">{{ errorData.errors.email[0] }}</p>
<p v-if="error && !errorData?.errors">{{ errorData?.error ?? "Couldn't save. Try again." }}</p>
```

`data` is a shallow ref: assign a new object to change it (`data.value = { ...data.value, name }`).

**Filtered lists.** Only the URL is watched, so changing an object passed as `params` doesn't send the request again. Put the filters in the URL:

```ts
const filters = reactive({ search: '', page: 1 })
const { data: users, isLoading } = useAxios<User[]>(() => `/users?${objectToQueryString(filters)}`)
```

`users` keeps the old list while the new one loads. Show the loading text with `v-if="isLoading && !users"`, so the list doesn't disappear each time a filter changes.

<a id="waiting-for-a-value"></a>**Waiting for a value.** When the URL needs something that loads later, such as the signed-in user, send the request once it's there. `` `/users/${user.value?.id}` `` would request `/users/undefined`, and an empty URL requests the `baseURL`:

```ts
const { data: orders, execute } = useAxios<Order[]>(() => `/users/${user.value!.id}/orders`, { immediate: false })
watch(user, (value) => value && void execute(), { immediate: true })
```

**Saving.** Disable the button while a save is in flight: a second click aborts the first request, but the server may already have handled it, so the record can be saved twice. Leaving the page aborts the save too. When a save must finish, send it with [`useAsyncAxios`](#useasyncaxios), which isn't aborted.

```vue
<button :disabled="saving" @click="save">Save</button>
```

<a id="a-global-loader"></a>**A global loader.** To show an app-wide loader, copy `isLoading` to your store, and turn it off when the component unmounts: Vue stops the watcher before the request is aborted.

```ts
watch(isLoading, (value) => (store.loading = value), { immediate: true })
onScopeDispose(() => (store.loading = false))
```

**Server rendering.** `useAxios` sends on the server too, but the server doesn't wait for the answer. Fetch there with `useAsyncAxios` in `onServerPrefetch`, or only in the browser with `immediate: false` and `execute()` in `onMounted`. The instance given to `setAxiosInstance` is shared by every visitor the server renders for, so don't put one user's token or cookies in its defaults.

### useAsyncAxios

```ts
useAsyncAxios<T = unknown>(url: string, config?: AxiosRequestConfig): Promise<T>
```

Sends a request and resolves with the response body, for code that awaits a result, such as a submit handler or a store action. Rejects with axios's error. To cancel it, pass an `AbortController`'s `signal`.

```ts
import { readErrorResponse, useAsyncAxios } from '@qnx/composables'

try {
  const user = await useAsyncAxios<User>('/users', { method: 'POST', data: form })
} catch (e) {
  const { data } = readErrorResponse(e) // throws again if there is no body to show, as for a lost connection
  if (data.errors) fieldErrors.value = data.errors
  else message.value = data.error // such as a 403 or 409
}
```

### readErrorResponse

```ts
readErrorResponse<T = ApiResponseValue>(error: unknown): { status: number; statusText: string; data: T }
```

Reads the status and body of a failed request the user can act on, and throws anything else again as is:

| Failure | Result |
| --- | --- |
| 400 or 422 with a body | Returns the body, whatever its shape |
| 400 or 422 with an empty body | Throws the error again |
| Any other status with a `@qnx/response` error body (one with a string `errorCode`), such as 401, 403, 404 or 409 | Returns the body |
| Any other status, a network failure, or anything that isn't an axios error | Throws the error again |

So a 500 page or a lost connection isn't mistaken for a validation error. `data` is typed as a `@qnx/response` body with every field optional, `errorCode` included, as a 400 or 422 from something else may not have one. Pass a type argument for an API whose error body has another shape: `readErrorResponse<{ detail: string }>(e)`.

### objectToFormData, objectToQueryString

```ts
objectToFormData(obj: object): FormData
objectToQueryString(obj: object): string // without a leading "?"
```

Turn an object, such as a form's values or a list's filters, into `FormData` (for a file upload) or a URL-encoded query string. They treat empty values differently:

| Value | `objectToFormData` | `objectToQueryString` |
| --- | --- | --- |
| `""`, `null` | Sent as an empty string, so the server sees that the user cleared the field | Left out, so an unset filter isn't in the URL |

In both:

- nested objects and arrays use bracketed keys: `address[city]`, `tags[0]`
- `0` and `false` are sent; `undefined`, `NaN`, an invalid `Date` and functions are left out
- a `Date` is sent as its ISO string
- a `File` or `Blob` goes into `FormData` as is; a query string leaves it out
- pass a plain or `reactive()` object; for a `ref`, pass its `.value`, as in `objectToFormData(form.value)`. A `ref` itself, or one inside the object, isn't unwrapped, and a `Map` or `Set` is left out

`FormData` has no `null` and no empty array. A file field that is `null` is sent as an empty string too: set it to `undefined` to leave it out. An empty array isn't sent, so when the user can remove every item, tell the server yourself: `if (!form.tags.length) formData.append('tags', '')`.

```ts
objectToFormData({ name: 'Ann', avatar: file, tags: ['a'] })
// name=Ann, avatar=<file>, tags[0]=a

objectToQueryString({ search: 'jo', filter: { status: 0 } })
// "search=jo&filter%5Bstatus%5D=0", that is search=jo&filter[status]=0
```

### Response classes

[`@qnx/client`](https://github.com/yatendra121/qnx/tree/main/packages/client)'s `ApiResponse`, `ApiSuccessResponse`, `ApiErrorResponse` and `isApiErrorResponse`, and its body types (`ApiResponseValue`, `ApiSuccessResponseValue`, `ApiErrorResponseValue`, `ApiResponseErrors`, `ApiErrorCode`), are re-exported, so you install one package:

```ts
import { ApiErrorResponse, isApiErrorResponse, useAxios } from '@qnx/composables'

const { errorData } = useAxios('/users')

if (isApiErrorResponse(errorData.value)) {
  const response = new ApiErrorResponse(errorData.value)
  response.getErrorCode() // 'validation_failed'
  response.getErrors() // { email: ['The email is invalid.'] }, or {} when there are none
}
```

See its readme for the full API.

## ⬆️ Upgrading from 0.8

Everything is imported from `@qnx/composables`.

| 0.8 | 1.0 |
| --- | --- |
| `import { … } from '@qnx/composables/axios'` | `import { … } from '@qnx/composables'` |
| `AxiosPlugin.setInstance(i)` | `setAxiosInstance(i)` |
| `AxiosPlugin.getInstance()` | Keep your own reference to the instance you set |
| `useAxios`: `response`, `loading`, `cancel()` | `data`, `isLoading`, `abort()` |
| `useAxios`: `errorResponse` | `errorData`, typed `ApiResponseValue`; every failure also sets `error` |
| `useAxios`: `finished`, `aborted`, `canceled` | Removed; use `isLoading` |
| `useAxios(url, config, { immediate })` | `useAxios(url, { ...config, immediate })` |
| `useAxios`: aborting on unmount was optional | Always aborted on unmount |
| `useAxios`: `data.value.field = x` re-renders (deep ref) | `data` is shallow: assign a new object |
| `useAxios`: writing `loading` | `isLoading` is read-only; to show it in a store, see [A global loader](#a-global-loader) |
| `T` defaults to `any` | `T` defaults to `unknown`: pass the body type, as in `useAxios<User>()` |
| `const { eResponse } = await useErrorResponse().getErrorResponse(e)` | `const { data } = readErrorResponse(e)`, which throws other failures again |
| A 400 or 422 with an empty body fills `errorResponse` with it | It sets only `error`, and `readErrorResponse` throws it again |
| Error bodies only for 400 and 422 | Also for any status whose body is a `@qnx/response` error, such as 404 or 409 |
| `setHandleUnauthenticated(fn)` | Removed: add a response interceptor to your axios instance, as in [Quick start](#-quick-start) |
| `useAsyncAxios(url, config, { cancelToken })` | `useAsyncAxios(url, { ...config, signal })` |
| `cancelToken` export | Use an `AbortController` |
| `objectToFormData(obj, form, namespace)` | `objectToFormData(obj)`; to add to an existing `FormData`, append the entries yourself. `""` and `null` are sent as empty strings instead of being left out |
| `objectToQueryString(obj, prefix)` | `objectToQueryString(obj)`; dates are sent as ISO strings, and `null` and `""` are left out instead of sent empty |
| CommonJS build, Node 18 | ES modules only; `require()` loads them on Node 20.19+ / 22.12+ |

Coming from a 1.0 beta? See the [changelog](CHANGELOG.md).

`@qnx/client` 1.0 changes the re-exported response classes too: see its [upgrade notes](https://github.com/yatendra121/qnx/tree/main/packages/client#%EF%B8%8F-upgrading-from-0x).

## 🤝 Contributing

Pull requests are welcome. For major changes, please open an issue first
to discuss what you would like to change.
Please make sure to update tests as appropriate.

## 📄 License

[MIT License](https://github.com/yatendra121/composables/blob/main/LICENSE.md) © 2023-PRESENT [Yatendra Kushwaha](https://github.com/yatendra121)
