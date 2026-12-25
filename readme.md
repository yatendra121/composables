# @qnx/composables

Call your API from Vue 3 with axios, without writing the loading, error and cancel code each time.

```ts
const { data, error, isLoading } = useAxios<User>(() => `/users/${props.id}`)
```

This loads the user, loads again when `props.id` changes, and cancels the request when the component unmounts.

| | |
| --- | --- |
| [`useAxios`](#useaxios) | Sends a request and keeps its data, error and loading state in refs |
| [`useAsyncAxios`](#useasyncaxios) | Sends a request and resolves with the body, for stores and other code outside components |
| [`readErrorResponse`](#readerrorresponse) | Reads the error body of a failed request, such as field errors |
| [`objectToFormData`, `objectToQueryString`](#objecttoformdata-objecttoquerystring) | Turn a form into an upload, or filters into a query string |
| [`setAxiosInstance`](#setaxiosinstance) | Sets the axios instance they all use |

## 📑 Table of Contents

- [Installation](#-installation)
- [Quick start](#-quick-start)
- [Guide](#-guide)
- [API](#-api)
- [Good to know](#-good-to-know)
- [Upgrading from 0.8](#%EF%B8%8F-upgrading-from-08)
- [Contributing](#-contributing)
- [License](#-license)

## 📦 Installation

```bash
npm install @qnx/composables@next axios vue
```

1.0 is in beta: without `@next` you get 0.8, which this readme doesn't describe. You need Vue 3.3 or later and axios 1.2.4 or later. Keep axios up to date: older versions have known security issues.

## ⚡ Quick start

Pass your axios instance once, at startup:

```ts
// main.ts
import axios from 'axios'
import { setAxiosInstance } from '@qnx/composables'

setAxiosInstance(axios.create({ baseURL: '/api' }))
```

Then load data in any component:

```vue
<script setup lang="ts">
import { useAxios } from '@qnx/composables'

interface User { id: number; name: string }

const { data: users, error, isLoading, execute } = useAxios<User[]>('/users')
</script>

<template>
  <p v-if="isLoading">Loading…</p>
  <p v-else-if="error">Couldn't load the users. <button @click="execute()">Try again</button></p>
  <ul v-else>
    <li v-for="user in users" :key="user.id">{{ user.name }}</li>
  </ul>
</template>
```

## 📖 Guide

### Load a record

Pass the URL as a function, and the request is sent again whenever the URL changes:

```vue
<script setup lang="ts">
import { useAxios } from '@qnx/composables'

interface User { id: number; name: string }

const props = defineProps<{ id: number }>()
const { data: user, error } = useAxios<User>(() => `/users/${props.id}`)
</script>

<template>
  <p v-if="error?.response?.status === 404">This user doesn't exist.</p>
  <p v-else-if="error">Couldn't load the user.</p>
  <h1 v-else>{{ user?.name }}</h1>
</template>
```

Check `error` before showing `data`: after a failure, `data` still holds the previous record.

### Filter a list

Put the filters in the URL. Changing an object passed as `params` doesn't send the request again.

```vue
<script setup lang="ts">
import { reactive } from 'vue'
import { objectToQueryString, useAxios } from '@qnx/composables'

interface User { id: number; name: string }

const filters = reactive({ search: '', page: 1 })
const { data: users, isLoading } = useAxios<User[]>(() => `/users?${objectToQueryString(filters)}`)
</script>

<template>
  <input v-model="filters.search" placeholder="Search">
  <p v-if="isLoading && !users">Loading…</p>
  <ul>
    <li v-for="user in users" :key="user.id">{{ user.name }}</li>
  </ul>
</template>
```

The old list stays on screen while the new one loads. If the user types quickly, only the last answer is shown.

### Save a form

Use `immediate: false` so that nothing is sent until you call `execute()`:

```vue
<script setup lang="ts">
import { reactive } from 'vue'
import { useAxios } from '@qnx/composables'

interface User { id: number; name: string }

const emit = defineEmits<{ saved: [user: User] }>()
const form = reactive({ name: '', email: '' })

const { execute, error, errorData, isLoading } = useAxios<User>('/users', {
  method: 'POST',
  immediate: false
})

const save = async () => {
  const user = await execute({ data: form })
  if (user !== undefined) emit('saved', user)
}
</script>

<template>
  <form @submit.prevent="save">
    <input v-model="form.name">
    <input v-model="form.email">
    <p v-if="errorData?.errors?.email">{{ errorData.errors.email[0] }}</p>
    <p v-if="error && !errorData?.errors">{{ errorData?.error ?? "Couldn't save. Try again." }}</p>
    <button :disabled="isLoading">Save</button>
  </form>
</template>
```

- `execute()` never rejects. It resolves with `undefined` when the request failed, and when the user has left the page. To see whether it failed, check `error`.
- `errorData` is the error body: `errors` has the field errors, and `error` a message, as [`@qnx/response`](https://github.com/yatendra121/qnx) sends them. Your API sends something else? See [TypeScript](#typescript).
- Disable the button while saving, or a second click can save twice.
- If the form is a `ref`, pass `form.value`.
- Opening another page of your app doesn't cancel the save, but code after `execute()` that needs the body, such as a redirect, doesn't run. For code that must run even then, use [`useAsyncAxios`](#useasyncaxios). Closing the tab can still cancel the save.

To upload files, convert the form: `execute({ data: objectToFormData(form) })`.

### Send a request from a store

`useAsyncAxios` works anywhere, and rejects when the request fails:

```ts
import { ref } from 'vue'
import { readErrorResponse, useAsyncAxios } from '@qnx/composables'

interface User { id: number; name: string }

export const currentUser = ref<User>()
export const loginError = ref<string>()

export async function login(email: string, password: string) {
  loginError.value = undefined
  try {
    currentUser.value = await useAsyncAxios<User>('/login', { method: 'POST', data: { email, password } })
  } catch (e) {
    // Throws again if there is no error body to read, such as a lost connection
    loginError.value = readErrorResponse(e).data.error ?? "Couldn't sign in."
  }
}
```

### Wait for a value

Nothing is sent while the URL is empty, so put what it needs in front of it:

```ts
const storeId = ref<number>()
const { data: stock } = useAxios<Item[]>(() => storeId.value && `/stores/${storeId.value}/stock`)
```

The request is sent once there is a store, and again when it changes. When there is none any more, a request in flight is cancelled and `data` is cleared.

### Wrap it for your API

If your API wraps every body, such as the `{ data, message }` that `@qnx/response` sends, unwrap it in one place instead of on every page:

```ts
// useApi.ts
import { computed } from 'vue'
import { useAxios } from '@qnx/composables'

export function useApi<T>(url: Parameters<typeof useAxios>[0]) {
  const { data: body, error, errorData, isLoading, execute } = useAxios<{ data: T }>(url)
  return {
    data: computed(() => body.value?.data),
    error: computed(() => error.value && (errorData.value?.error ?? "Couldn't load this. Try again.")),
    isLoading,
    reload: () => execute()
  }
}
```

```ts
const { data: user, error, isLoading, reload } = useApi<User>(() => `/users/${props.id}`)
```

### Show a global loader

Copy `isLoading` to your store, and turn the loader off when the component unmounts:

```ts
watch(isLoading, (value) => (store.loading = value), { immediate: true })
onScopeDispose(() => (store.loading = false))
```

### Send users to the login page

Handle a 401 for every request with an axios interceptor:

```ts
api.interceptors.response.use(undefined, (error) => {
  if (axios.isAxiosError(error) && error.response?.status === 401) void router.push('/login')
  return Promise.reject(error)
})
```

### TypeScript

Pass the type of the body. Without one, `data` is `unknown`.

```ts
// The body is the user
useAxios<User>('/users/1').data.value?.name

// The body is what @qnx/response sends: { data: user, message: '…' }
useAxios<ApiSuccessResponseValue<User>>('/users/1').data.value?.data?.name

// The API's error bodies have another shape
useAxios<User, { detail: string }>('/users/1').errorData.value?.detail
```

If your interceptors read an option of your own, declare it once and every request accepts it:

```ts
declare module 'axios' {
  interface AxiosRequestConfig { skipErrorToast?: boolean }
}
```

The types `UseAxiosOptions`, `UseAxiosConfig` (what `execute()` takes), `UseAxiosReturn` and `ErrorResponse` are exported too.

## 🔌 API

### useAxios

```ts
useAxios<T = unknown, E = ApiResponseValue>(
  url: MaybeRefOrGetter<string | false | 0 | null | undefined>,
  options?: UseAxiosOptions
): UseAxiosReturn<T, E>
```

| Parameter | |
| --- | --- |
| `url` | A string, or a ref or function that returns one. When it changes, the request is sent again. While it's empty (`undefined`, `null`, `false`, `0` or `""`), nothing is sent |
| `options` | axios's [request config](https://axios-http.com/docs/req_config), without `url` and `signal`, plus `immediate` |
| `options.immediate` | `true` by default. With `false`, nothing is sent until you call `execute()` |

| Returns | |
| --- | --- |
| `data` | A ref with the body of the last successful response. Cleared while the URL is empty |
| `error` | A ref with the error, set by every failure. `error.value.response` is there if the server answered |
| `errorData` | A ref with the error body, when there is one [`readErrorResponse`](#readerrorresponse) can read |
| `isLoading` | A read-only ref, `true` while a request is in flight |
| `execute(config?)` | Sends the request. `config` replaces options of the same name for this request. Resolves with the body, or `undefined` if the request failed, was cancelled, has no URL, or its component unmounted meanwhile |
| `abort()` | Cancels the request in flight |

When the component unmounts, a GET in flight is cancelled. Any other request, such as a save, goes on.

### useAsyncAxios

```ts
useAsyncAxios<T = unknown>(url: string, config?: AxiosRequestConfig): Promise<T>
```

Resolves with the body, or rejects with axios's error. It isn't cancelled when a component unmounts; to cancel it, pass an `AbortController`'s `signal`.

### readErrorResponse

```ts
readErrorResponse<T = ApiResponseValue>(error: unknown): { status: number; statusText: string; data: T }
```

Returns the error body of a failed request if it's one you can show to the user. Otherwise it throws the error again.

| Failure | |
| --- | --- |
| A 400 or 422 with a body | Returned |
| Any status with a [`@qnx/response`](https://github.com/yatendra121/qnx) error body (it has an `errorCode`) | Returned |
| Anything else, such as a 500 page or a lost connection | Thrown again |

### objectToFormData, objectToQueryString

```ts
objectToFormData(obj: object): FormData
objectToQueryString(obj: object): string
```

```ts
objectToFormData({ name: 'Ann', avatar: file, tags: ['a'] })
// name=Ann, avatar=<file>, tags[0]=a

objectToQueryString({ search: 'jo', filter: { status: 0 } })
// search=jo&filter[status]=0, URL-encoded and without a leading "?"
```

| Value | `objectToFormData` | `objectToQueryString` |
| --- | --- | --- |
| `""` and `null` | Sent empty, so the user can clear a field | Left out |
| `File`, `Blob` | Sent | Left out |
| `Date` | Sent as an ISO string | Sent as an ISO string |
| `undefined`, `NaN`, functions, empty arrays | Left out | Left out |

Pass a plain or `reactive()` object. For a `ref`, pass its `.value`.

### setAxiosInstance

```ts
setAxiosInstance(instance: AxiosInstance): void
```

Sets the axios instance used by every request sent after it. Without it, requests go through axios itself.

### Response classes

`ApiResponse`, `ApiSuccessResponse`, `ApiErrorResponse`, `isApiErrorResponse` and their types come from [`@qnx/client`](https://github.com/yatendra121/qnx/tree/main/packages/client), which describes them. You don't need to install it.

## 💡 Good to know

- **Destructure the result.** In a template, `users.isLoading` from `const users = useAxios(…)` is a ref, not its value, so `v-if` is always true.
- **`data` is a shallow ref.** To change it, assign a new object: `data.value = { ...data.value, name }`.
- **An empty success isn't a failure.** A 204 resolves with `""`, so compare the result of `execute()` with `undefined`.
- **Encode text in a URL path,** such as an id from the route: `` `/users/${encodeURIComponent(id)}` ``. Otherwise `../admin` requests a different endpoint, with the user's token.
- **Don't log or send `error` whole.** It's axios's error, and can hold the request's token and body, such as a password. Use `error.value.message` and `error.value.response?.status`.
- **Keep the parentheses in `@saved="execute()"`.** With `@saved="execute"`, the event's value would be used as the request's config.
- **Call `useAxios` before any `await`** in a function. After one, the request isn't cancelled on unmount or sent again. A top-level `await` in `<script setup>` is fine.
- **In `<KeepAlive>`, build the URL from props,** not `useRoute()`. A hidden page still sees the route change, and would request `/users/undefined`.
- **On a server,** `useAxios` sends the request but the page doesn't wait for it. Load the data with `useAsyncAxios` in `onServerPrefetch`, or use `immediate: false` and call `execute()` in `onMounted`. All visitors share the axios instance, so don't put a user's token in it.
- **ES modules only.** `require()` works on Node 20.19 or later.

## ⬆️ Upgrading from 0.8

| 0.8 | 1.0 |
| --- | --- |
| `import { … } from '@qnx/composables/axios'` | `import { … } from '@qnx/composables'` |
| `AxiosPlugin.setInstance(i)` | `setAxiosInstance(i)` |
| `AxiosPlugin.getInstance()` | Keep your own reference to the instance you set |
| `useAxios`: `response`, `loading`, `cancel()` | `data`, `isLoading`, `abort()` |
| `useAxios`: `errorResponse` | `errorData`, typed `ApiResponseValue`; every failure also sets `error` |
| `useAxios`: `error.value.cause` | `error.value`, which is axios's own error with its `response` |
| `useAxios`: `finished`, `isFinished`, `aborted`, `canceled` | Removed; use `isLoading` |
| `useAxios`: a GET goes on after its component unmounts | It's cancelled on unmount |
| `useAsyncAxiosGenerator` | Removed: request each page with `useAsyncAxios` |
| `useAxios`: `data.value.field = x` re-renders (deep ref) | `data` is shallow: assign a new object |
| `useAxios`: writing `loading` | `isLoading` is read-only; to show it in a store, see [Show a global loader](#show-a-global-loader) |
| `T` defaults to `any` | `T` defaults to `unknown`: pass the body type, as in `useAxios<User>()` |
| `const { eResponse } = await useErrorResponse().getErrorResponse(e)` | `const { data } = readErrorResponse(e)`, which throws other failures again |
| A 400 or 422 with an empty body fills `errorResponse` with it | It sets only `error`, and `readErrorResponse` throws it again |
| Error bodies only for 400 and 422 | Also for any status whose body is a `@qnx/response` error, such as 404 or 409 |
| `setHandleUnauthenticated(fn)` | Removed: add a response interceptor to your axios instance, as in [Send users to the login page](#send-users-to-the-login-page) |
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
