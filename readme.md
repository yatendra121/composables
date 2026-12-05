# @qnx/composables

Vue composables for calling an API with axios, plus helpers to turn objects into `FormData` or query strings. Requests keep their state in refs, cancel themselves when a component unmounts, and read [`@qnx/response`](https://github.com/yatendra121/qnx) error bodies for you.

## 📑 Table of Contents

- [Features](#-features)
- [Installation](#-installation)
- [Quick start](#-quick-start)
- [Axios composables](#-axios-composables)
  - [useAxios](#useaxios)
  - [useAsyncAxios](#useasyncaxios)
  - [useAsyncAxiosGenerator](#useasyncaxiosgenerator)
  - [readErrorResponse](#readerrorresponse)
  - [onUnauthenticated](#onunauthenticated)
  - [setAxiosInstance, provideAxiosInstance, getAxiosInstance](#setaxiosinstance-provideaxiosinstance-getaxiosinstance)
- [Form helpers](#-form-helpers)
  - [objectToFormData](#objecttoformdata)
  - [objectToQueryString](#objecttoquerystring)
- [Response helpers](#-response-helpers)
- [TypeScript](#-typescript)
- [Server-side rendering and other environments](#-server-side-rendering-and-other-environments)
  - [One copy of Vue](#one-copy-of-vue)
- [Upgrading from 0.8](#-upgrading-from-08)
- [Contributing](#-contributing)
- [License](#-license)

## 🚀 Features

| Feature | Description |
| --- | --- |
| ⚡ Reactive requests | `useAxios` keeps the body, errors and loading state in refs, and refetches when a reactive URL changes |
| 🧹 Cleans up after itself | A request still in flight is aborted when its component unmounts or its URL changes |
| 🔄 Promise requests | `useAsyncAxios` for a one-off request you `await` |
| 📄 Pagination | `useAsyncAxiosGenerator` walks a paged list one page at a time |
| 🚫 Error handling | Field errors from 400/422 and `@qnx/response` error bodies land in `errorData`; a 401 runs your `onUnauthenticated` handler |
| 📦 Form helpers | Convert objects, including `reactive()` forms, to `FormData` or a query string |
| 🧠 Typed | Typed bodies and errors, with `unknown` instead of `any` by default |

## 📦 Installation

```bash
npm install @qnx/composables
# or: yarn add / pnpm add / bun add @qnx/composables
```

#### Peer dependencies

Both are optional, depending on the features you use:

```bash
# For the composables in @qnx/composables/axios (axios 1.2.3 or later, Vue 3.3 or later)
npm install axios vue
```

The form helpers and response helpers in `@qnx/composables` need neither, so they also work in an app without Vue. Vue 3.3 through 3.6 is supported, including components in Vue 3.6's Vapor mode.

#### Imports

There are two entry points: `@qnx/composables` for the form and response helpers, and `@qnx/composables/axios` for the composables. Import what you use by name, and your bundler leaves out the rest:

```ts
import { objectToFormData } from '@qnx/composables'
import { useAxios } from '@qnx/composables/axios'
```

The package ships ES modules only. `require()` loads them too on Node 20.19 or later, so a CommonJS app or test runner can use it, and gets the same copy `import` does: an instance set through one is the one the other uses. In a CommonJS TypeScript project, set `"module": "nodenext"` (TypeScript 5.8+) or `"node20"` (TypeScript 5.9+); `"node16"` assumes a Node that can't `require()` ES modules and reports an error.

## ⚡ Quick start

Point the composables at your API once, at startup:

```ts
// main.ts
import { createApp } from 'vue'
import { onUnauthenticated, setAxiosInstance } from '@qnx/composables/axios'
import App from './App.vue'
import router from './router'

setAxiosInstance({ baseURL: '/api' })
onUnauthenticated(() => router.push('/login'))

createApp(App).use(router).mount('#app')
```

Then fetch in any component:

```vue
<script setup lang="ts">
import { useAxios } from '@qnx/composables/axios'

interface User {
  id: number
  name: string
}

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

## 🔌 Axios composables

All of these are imported from `@qnx/composables/axios`. Each takes the URL first, then a config: axios's own request config (`method`, `data`, `params`, `headers`, `signal`, …), without `url`, plus any options of the composable's own.

### useAxios

Sends a request and keeps its state in refs. Use it in a component's `setup` for data the component shows.

```ts
useAxios<T = unknown, E = ApiErrorResponseValue>(
  url: MaybeRefOrGetter<string>,
  options?: UseAxiosOptions
): UseAxiosReturn<T, E>
```

**Parameters**

| Parameter | Description |
| --- | --- |
| `url` | A string, or a ref or getter returning one, such as `` () => `/users/${props.id}` ``. A ref or getter is watched: when it changes, the request is sent again |
| `options.immediate` | Default `true`: send the request right away. With `false`, nothing is sent until you call `execute()` |
| `options.abortOnUnmount` | Default `true`: abort a request still in flight when the component unmounts. Set `false` for a save that should finish after the user leaves the page |
| `options.*` | Any other axios request config, such as `method`, `data`, `params` or `headers`, sent with every request |

**Returns** an object of refs and functions. Destructure it, as in the examples: refs inside a plain object aren't unwrapped in templates, so `v-if="req.isLoading"` would always be true.

| Name | Type | Description |
| --- | --- | --- |
| `data` | `ShallowRef<T \| undefined>` | The response body of the last successful request |
| `errorData` | `ShallowRef<E \| undefined>` | The error body of a 400 or 422, or of any status when it is a `@qnx/response` error body (see [`readErrorResponse`](#readerrorresponse)) |
| `error` | `ShallowRef<Error \| undefined>` | Any other failure, such as a network error or a 500 page. The axios error is its `cause` |
| `isLoading` | `Readonly<Ref<boolean>>` | `true` while a request is in flight |
| `isFinished` | `Readonly<Ref<boolean>>` | `true` once a request has completed, failed or been aborted |
| `isAborted` | `Readonly<Ref<boolean>>` | `true` if the last request was aborted |
| `execute(config?)` | `(config?) => Promise<T \| undefined>` | Sends the request (again). `config` is merged over `options`. Resolves with the body, or `undefined` if the request failed or was aborted; it never rejects |
| `abort(message?)` | `(message?: string) => void` | Aborts the request in flight |

When a request starts, `error` and `errorData` are cleared; `data` keeps the previous body until the new one arrives.

#### Load data

```vue
<script setup lang="ts">
import { useAxios } from '@qnx/composables/axios'

interface User {
  id: number
  name: string
}

const { data: user, isLoading, error, execute } = useAxios<User>('/me')
</script>

<template>
  <p v-if="isLoading">Loading…</p>
  <p v-else-if="error">
    Something went wrong. <button @click="execute()">Try again</button>
  </p>
  <h1 v-else>Hello {{ user?.name }}</h1>
</template>
```

#### Refetch when something changes

Pass a getter (or a ref) as the URL, and the request is sent again whenever what it reads changes. The request for the old URL is aborted, so a slow answer can't replace a newer one:

```vue
<script setup lang="ts">
import { useAxios } from '@qnx/composables/axios'

interface User {
  id: number
  name: string
}

const props = defineProps<{ id: number }>()

const { data: user } = useAxios<User>(() => `/users/${props.id}`)
</script>

<template>
  <h1>{{ user?.name }}</h1>
</template>
```

Only the URL is watched; `params` and the rest of the config are read once. Put values that change into the URL, which [`objectToQueryString`](#objecttoquerystring) makes easy:

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { objectToQueryString } from '@qnx/composables'
import { useAxios } from '@qnx/composables/axios'

interface User {
  id: number
  name: string
}

const search = ref('')
const page = ref(1)

const { data: users } = useAxios<User[]>(
  () => `/users?${objectToQueryString({ search: search.value, page: page.value })}`
)
</script>

<template>
  <input v-model="search" placeholder="Search" />
  <ul>
    <li v-for="user in users" :key="user.id">{{ user.name }}</li>
  </ul>
  <button @click="page++">Next page</button>
</template>
```

Each change sends a request, so with a text box you may want to debounce `search` first (VueUse's `refDebounced`, for example).

The watching stops when the component unmounts. Outside a component (in a store or a plain module) a ref or getter URL is read each time a request is sent, but not watched.

#### Submit a form

For a request a user action sends, pass `immediate: false` and call `execute()`. Field errors from a 422 arrive in `errorData`:

```vue
<script setup lang="ts">
import { reactive } from 'vue'
import { useAxios } from '@qnx/composables/axios'

interface User {
  id: number
  name: string
  email: string
}

const form = reactive({ name: '', email: '' })

const { execute, isLoading, errorData } = useAxios<User>('/users', {
  method: 'POST',
  immediate: false
})

const save = async () => {
  const user = await execute({ data: form })
  if (user) alert(`Created user #${user.id}`)
}
</script>

<template>
  <form @submit.prevent="save">
    <input v-model="form.name" />
    <small>{{ errorData?.errors?.name?.[0] }}</small>

    <input v-model="form.email" />
    <small>{{ errorData?.errors?.email?.[0] }}</small>

    <button :disabled="isLoading">Save</button>
  </form>
</template>
```

#### Cancel a request

`abort()` cancels the request in flight; `isAborted` becomes `true` and `data` keeps its previous value. You don't need it for unmounting or URL changes, which abort on their own.

```ts
const { abort, isLoading } = useAxios('/reports/yearly')

// e.g. from a Cancel button
const cancel = () => abort()
```

#### Edit the response

`data` is a shallow ref: a new response replaces it, but changing a field inside it doesn't update the page. To edit the data, copy it into your own state, or assign a new object:

```ts
const { data: user } = useAxios<User>('/me')

const rename = (name: string) => {
  if (user.value) user.value = { ...user.value, name }
}
```

#### TypeScript

The first type argument is the response body, and the second the error body in `errorData`. Without them, `data` is `unknown` and `errorData` is the [`@qnx/response`](https://github.com/yatendra121/qnx) error body (`ApiErrorResponseValue`: `message`, `errorCode`, `errors`, …):

```ts
const { data } = useAxios<User>('/me') // data: ShallowRef<User | undefined>

// An API that sends its own error shape
const { errorData } = useAxios<User, { detail: string }>('/me')
errorData.value?.detail // string | undefined
```

To wrap it in a composable of your own, type the result with `UseAxiosReturn`:

```ts
import { toValue } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import { useAxios } from '@qnx/composables/axios'
import type { UseAxiosReturn } from '@qnx/composables/axios'

export function useUser(id: MaybeRefOrGetter<number>): UseAxiosReturn<User> {
  return useAxios<User>(() => `/users/${toValue(id)}`)
}
```

### useAsyncAxios

Sends one request and returns a promise of the response body. Use it where you want to `await` the result: a store action, a route guard, a button handler, or an async `setup`.

```ts
useAsyncAxios<T = unknown>(url: string, config?: RequestConfig): Promise<T>
```

**Parameters**

| Parameter | Description |
| --- | --- |
| `url` | The URL, a plain string |
| `config` | The axios request config: `method`, `data`, `params`, `headers`, `signal`, … |

**Returns** a promise that resolves with the response body and rejects with axios's error. Read the error with [`readErrorResponse`](#readerrorresponse).

Unlike `useAxios`, it holds no state and isn't tied to a component: nothing is reactive, and nothing is aborted on unmount unless you pass a `signal`.

```ts
import { readErrorResponse, useAsyncAxios } from '@qnx/composables/axios'

interface User {
  id: number
  name: string
}

export async function createUser(name: string) {
  try {
    const user = await useAsyncAxios<User>('/users', { method: 'POST', data: { name } })
    return user.id
  } catch (e) {
    const { status, data } = readErrorResponse(e)
    console.log(status, data?.errors) // 422 { name: ['The name is required.'] }
  }
}
```

In a Pinia store:

```ts
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { useAsyncAxios } from '@qnx/composables/axios'

export const useUserStore = defineStore('user', () => {
  const user = ref<User>()

  async function load() {
    user.value = await useAsyncAxios<User>('/me')
  }

  return { user, load }
})
```

To cancel it, pass an `AbortController`'s `signal`; the promise then rejects with axios's `CanceledError` (`axios.isCancel(e)` is `true`):

```ts
const controller = new AbortController()
const report = useAsyncAxios('/reports/yearly', { signal: controller.signal })

controller.abort()
```

### useAsyncAxiosGenerator

Walks a paged list one page at a time. It returns an async generator: each `for await` turn, or each `.next()`, requests the next page.

```ts
useAsyncAxiosGenerator<T = unknown>(
  url: string,
  options?: UseAsyncAxiosGeneratorOptions<T>
): AsyncGenerator<T, void, number | undefined>
```

**Parameters**

| Parameter | Default | Description |
| --- | --- | --- |
| `url` | | The URL, a plain string |
| `options.pageSize` | `10` | Records per page, sent as the `page_size` query param |
| `options.page` | `1` | The page to start from, sent as `page` |
| `options.params` | | Other query params sent with every page, such as `{ search: 'jo' }` |
| `options.delay` | `0` | Milliseconds to wait between pages |
| `options.getTotalCount` | | Reads the total record count from a page; see below |
| `options.*` | | Any other axios request config, such as `headers` or `signal` |

**Returns** an async generator. Each page is yielded as the response body (`T`), and nothing is requested until you ask for the first page.

It stops by itself after the page that reaches the total record count, or after a page with no records. By default it reads the total from `body.total`, then `body.data.total`, which fits a `@qnx/response` list such as `{ data: [...], total: 42 }`. For another shape, pass `getTotalCount`; without a total, it stops only at an empty page.

#### Load every page

```ts
import { useAsyncAxiosGenerator } from '@qnx/composables/axios'

interface UserPage {
  data: User[]
  total: number
}

const users: User[] = []

for await (const page of useAsyncAxiosGenerator<UserPage>('/users', { pageSize: 50 })) {
  users.push(...page.data)
}
```

`break` out of the loop to stop early; no further page is requested.

#### A "Load more" button

Call `.next()` yourself to fetch one page per click:

```vue
<script setup lang="ts">
import { computed, ref } from 'vue'
import { useAsyncAxiosGenerator } from '@qnx/composables/axios'

interface User {
  id: number
  name: string
}
interface UserPage {
  data: User[]
  total: number
}

const pages = useAsyncAxiosGenerator<UserPage>('/users', { pageSize: 20 })
const users = ref<User[]>([])
const total = ref<number>()
const isLoading = ref(false)
const hasMore = computed(() => total.value === undefined || users.value.length < total.value)

const loadMore = async () => {
  isLoading.value = true
  const { value: page } = await pages.next()
  if (page) {
    users.value = [...users.value, ...page.data]
    total.value = page.total
  }
  isLoading.value = false
}

loadMore()
</script>

<template>
  <ul>
    <li v-for="user in users" :key="user.id">{{ user.name }}</li>
  </ul>
  <button v-if="hasMore" :disabled="isLoading" @click="loadMore">Load more</button>
</template>
```

`.next(n)` jumps to page `n` instead of the next one.

#### Stop when the component unmounts

The generator isn't tied to a component. To stop it on unmount, pass a `signal` and abort it; the page in flight rejects with axios's `CanceledError`:

```ts
import axios from 'axios'
import { onUnmounted } from 'vue'
import { useAsyncAxiosGenerator } from '@qnx/composables/axios'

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

#### A different response shape

`getTotalCount` is typed with your page type:

```ts
interface OrderPage {
  items: Order[]
  meta: { count: number }
}

const orders = useAsyncAxiosGenerator<OrderPage>('/orders', {
  getTotalCount: (page) => page.meta.count
})
```

### readErrorResponse

Reads a failed request's status and error body. `useAxios` uses it to fill `errorData`; call it yourself in the `catch` of `useAsyncAxios` or of your own axios call.

```ts
readErrorResponse<T = ApiErrorResponseValue>(error: unknown): ErrorResponse<T>
// ErrorResponse<T> = { status: number; statusText: string; data: T | undefined }
```

**Parameters:** `error`, what the request rejected with.

**Returns** `{ status, statusText, data }`, or throws, depending on the response:

| Response | Result |
| --- | --- |
| 401 | Runs the [`onUnauthenticated`](#onunauthenticated) handler; `data` is `undefined` |
| 400 or 422 | `data` is the body, whatever its shape |
| Any other status with a `@qnx/response` error body (one with a string `errorCode`), such as 403, 404 or 409 | `data` is the body |
| Anything else, or no response at all | Throws an `Error` whose `cause` is the original error |

Because it throws for errors it can't read, a network failure or a 500 page isn't mistaken for a validation error.

```ts
import { readErrorResponse, useAsyncAxios } from '@qnx/composables/axios'

try {
  await useAsyncAxios('/users', { method: 'POST', data: form })
} catch (e) {
  const { status, data } = readErrorResponse(e)
  if (status === 422) fieldErrors.value = data?.errors ?? {}
  else alert(data?.message)
}
```

`data` is typed as the `@qnx/response` error body by default. Pass a type argument for another shape, or pass a typed `AxiosError<Body>` and it is inferred:

```ts
const { data } = readErrorResponse<{ detail: string }>(e)
data?.detail // string | undefined
```

### onUnauthenticated

Sets what happens when a request gets a 401, typically sending the user to the login page.

```ts
onUnauthenticated(handler: () => unknown): () => void
```

**Parameters:** `handler`, called with no arguments; what it returns is ignored.

**Returns** a function that removes the handler.

Set it once for the whole app, at startup:

```ts
import { onUnauthenticated } from '@qnx/composables/axios'

onUnauthenticated(() => router.push('/login'))
```

Calling it again replaces the app-wide handler. If several requests get a 401 at once, a handler that returns a promise runs once, not once per request:

```ts
onUnauthenticated(async () => {
  await auth.logout()
  await router.push('/login')
})
```

Called in a component's `setup`, the handler applies only while that component is mounted, in place of the app-wide one, and is removed when it unmounts:

```ts
// In a checkout page: keep the cart and show a login dialog instead of leaving
onUnauthenticated(() => {
  showLoginDialog.value = true
})
```

Until you set a handler, a 401 logs a warning.

### setAxiosInstance, provideAxiosInstance, getAxiosInstance

The composables send requests through one axios instance. These set and read it.

```ts
setAxiosInstance(instanceOrConfig: AxiosInstance | CreateAxiosDefaults): AxiosInstance
provideAxiosInstance(app: App, instanceOrConfig: AxiosInstance | CreateAxiosDefaults): AxiosInstance
getAxiosInstance(): AxiosInstance
axiosInstanceKey: InjectionKey<AxiosInstance>
```

`setAxiosInstance` sets the instance for the whole app. Pass a config to have one created, or an instance you made. It returns the instance, so you can add interceptors:

```ts
import { setAxiosInstance } from '@qnx/composables/axios'

const api = setAxiosInstance({ baseURL: '/api' })

api.interceptors.request.use((config) => {
  config.headers.Authorization = `Bearer ${auth.token}`
  return config
})
```

Without it, the composables use a plain `axios.create()`.

`provideAxiosInstance` gives one app its own instance, which its components use instead. On a server, where each request creates its own app, this gives each request its own instance, such as one that forwards the visitor's cookies:

```ts
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { provideAxiosInstance } from '@qnx/composables/axios'

// In the server's request handler
const app = createSSRApp(App)
provideAxiosInstance(app, { baseURL: 'http://api.internal', headers: { cookie: req.headers.cookie } })
const html = await renderToString(app)
```

To give part of an app its own instance, provide it in a component; that component and its children use it:

```ts
import axios from 'axios'
import { provide } from 'vue'
import { axiosInstanceKey } from '@qnx/composables/axios'

provide(axiosInstanceKey, axios.create({ baseURL: '/admin-api' }))
```

A provided instance is found where `inject()` works: in `setup`, a lifecycle hook, or `app.runWithContext()`. `useAxios` and `useAsyncAxiosGenerator` find it when they are called and keep it, so a later `execute()` from a click handler uses it too. `useAsyncAxios` looks when it is called, so in an async `setup` call it before the first `await`.

A click handler, a watcher or a `.then()` callback is not such a place: `useAsyncAxios` called there uses the app-wide instance, even in an app that provided its own. This matters most in reusable components, which can't know whether the app provides one. Get the instance in `setup` and send later requests through it:

```ts
// in setup
const api = getAxiosInstance() // the provided instance, otherwise the app-wide one

const save = async (form: Form) => {
  const { data } = await api.post<User>('/users', form) // from a click handler
  return data
}
```

Or use `useAxios(url, { immediate: false })` in `setup` and call `execute()` from the handler.

`getAxiosInstance()` returns the instance the composables would use where you call it: the provided one, otherwise the app-wide one. Use it when you call axios yourself and want the same base URL and interceptors as the composables.

## 📦 Form helpers

Imported from `@qnx/composables`. Both take an object, and an optional `prefix` that nests its keys (`user[name]`), and follow the same rules:

- Nested objects and arrays become bracketed keys: `user[address][city]`, `tags[0]`.
- `0` and `false` are sent; `null`, `undefined`, `""`, `NaN` and invalid dates are left out, as are functions and symbols.
- A `Date` becomes an ISO string.
- A `File` or `Blob` is appended to `FormData` as a file, and left out of a query string.
- Refs are read through, so a `reactive()` form, a `ref()` holding one, or an object of refs all work.
- `null` or `undefined` as the whole object gives an empty result, so a form that hasn't loaded yet doesn't throw.

### objectToFormData

```ts
objectToFormData(obj: object | null | undefined, prefix?: string): FormData
```

Use it to upload files:

```ts
import { reactive } from 'vue'
import { objectToFormData } from '@qnx/composables'
import { useAsyncAxios } from '@qnx/composables/axios'

const form = reactive({
  name: 'Ann',
  avatar: null as File | null,
  address: { city: 'Pune' },
  tags: ['admin', 'staff']
})

const onFileChange = (event: Event) => {
  form.avatar = (event.target as HTMLInputElement).files?.[0] ?? null
}

const save = () => useAsyncAxios('/profile', { method: 'POST', data: objectToFormData(form) })
// name=Ann, avatar=<the file>, address[city]=Pune, tags[0]=admin, tags[1]=staff
```

With a prefix:

```ts
objectToFormData({ name: 'Ann' }, 'user') // user[name]=Ann
```

### objectToQueryString

```ts
objectToQueryString(obj: object | null | undefined, prefix?: string): string
```

Returns a URL-encoded query string, without a leading `?`:

```ts
import { objectToQueryString } from '@qnx/composables'

objectToQueryString({ search: 'jo', page: 2 })
// => "search=jo&page=2"

objectToQueryString({ filter: { status: 'active' }, tags: ['a', 'b'] })
// => "filter%5Bstatus%5D=active&tags%5B0%5D=a&tags%5B1%5D=b"  (filter[status]=active&tags[0]=a&tags[1]=b)

objectToQueryString({ search: '', page: 1 })
// => "page=1"  (empty values are left out)
```

Called in a getter or `computed`, it tracks the reactive values it reads, which makes it a good fit for a [reactive `useAxios` URL](#refetch-when-something-changes):

```ts
const filters = reactive({ search: '', status: 'active' })

const { data } = useAxios<User[]>(() => `/users?${objectToQueryString(filters)}`)
// changing filters.search or filters.status sends the request again
```

## 🧾 Response helpers

[`@qnx/client`](https://github.com/yatendra121/qnx/tree/main/packages/client) 1.0 is re-exported from `@qnx/composables`: the classes `ApiResponse`, `ApiSuccessResponse` and `ApiErrorResponse`, the type guard `isApiErrorResponse`, and the body types. They read a `@qnx/response` body without optional chaining everywhere:

```ts
import { ApiErrorResponse, isApiErrorResponse } from '@qnx/composables'
import { useAxios } from '@qnx/composables/axios'

const { errorData } = useAxios('/users')

if (isApiErrorResponse(errorData.value)) {
  const response = new ApiErrorResponse(errorData.value)
  response.getErrorCode() // 'validation_failed'
  response.getErrors() // { email: ['The email is invalid.'] }, or {} when there are none
}
```

See its readme for the full API.

## 🧠 TypeScript

Everything is typed, and a body you don't describe is `unknown`, never `any`. Pass the body type as the first type argument: `useAxios<User>()`, `useAsyncAxios<User>()`, `useAsyncAxiosGenerator<UserPage>()`.

These types are exported too, for wrappers and helpers of your own:

| Type | From | Description |
| --- | --- | --- |
| `UseAxiosReturn<T, E>` | `@qnx/composables/axios` | What `useAxios` returns |
| `UseAxiosOptions` | `@qnx/composables/axios` | `useAxios`'s second argument |
| `UseAsyncAxiosGeneratorOptions<T>` | `@qnx/composables/axios` | `useAsyncAxiosGenerator`'s second argument |
| `RequestConfig` | `@qnx/composables/axios` | The axios request config without `url`, as the composables take it |
| `ErrorResponse<T>` | `@qnx/composables/axios` | What `readErrorResponse` returns |
| `ApiErrorResponseValue`, `ApiResponseValue<T>`, `ApiSuccessResponseValue<T>`, `ApiResponseErrors`, `ApiErrorCode` | `@qnx/composables` | `@qnx/response` body types, from `@qnx/client` |

The URL belongs in the first argument: a `url` in the config is a type error, so it can't be silently ignored.

## 🖥️ Server-side rendering and other environments

The composables use no `window`, `document` or storage. They need `setTimeout` and `AbortController`, and `objectToFormData` needs a global `FormData`: browsers, Node 20.19+, Deno, Bun and edge workers all have them.

While Vue renders on the server (`renderToString` or a stream):

- **`useAxios` doesn't send its request.** The render doesn't wait for it, so its body would be thrown away, and a relative `baseURL` such as `/api` fails on the server. It renders the loading state (`isLoading` is `true`), which is what the client renders first, so hydration matches, and the client then sends the request. A request you send yourself, with `execute()` or `useAsyncAxios` (as in `onServerPrefetch`), is still sent.
- **No state is carried from server to client.** If the server renders data that `useAxios` fetched, the client's first render shows the loading state and hydration won't match. To render fetched data on the server, use your framework's tools for it, such as Nuxt's `useFetch` or `useAsyncData`, or Pinia state transfer.
- **`onUnauthenticated` in a component does nothing.** The server never unmounts components, so the handler would never be removed and each page rendered would add one.
- **`setAxiosInstance` and an app-wide `onUnauthenticated` are shared by every request the server handles.** Call them once at startup. For an instance per request, such as one that forwards the visitor's cookies, use [`provideAxiosInstance`](#setaxiosinstance-provideaxiosinstance-getaxiosinstance) on each request's app; with `setAxiosInstance`, concurrent requests would use each other's.

Outside a server render, as in a Node script or a test, `useAxios` sends its request as usual.

### One copy of Vue

The composables must run on the same copy of Vue as your app: with a second copy, a component's refs don't update what it renders, and unmounting doesn't abort its request. That happens when the package resolves its own `vue`, as a package linked from a monorepo workspace does (`"@qnx/composables": "workspace:*"`). In development Vite dedupes `vue` for you, so it only shows in a production build. Tell your bundler to use one copy:

```ts
// vite.config.ts
export default defineConfig({
  resolve: { dedupe: ['vue'] }
})
```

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
