export { setAxiosInstance } from "./instance.js";
export { useAxios } from "./useAxios.js";
export type { UseAxiosConfig, UseAxiosOptions, UseAxiosReturn } from "./useAxios.js";
export { useAsyncAxios } from "./useAsyncAxios.js";
export { readErrorResponse } from "./readErrorResponse.js";
export type { ErrorResponse } from "./readErrorResponse.js";
export { objectToFormData, objectToQueryString } from "./form.js";

// The response classes the composables' bodies are read with, so an app installs one package.
export { ApiErrorResponse, ApiResponse, ApiSuccessResponse, isApiErrorResponse } from "@qnx/client";
export type {
    ApiErrorCode,
    ApiErrorResponseValue,
    ApiResponseErrors,
    ApiResponseValue,
    ApiSuccessResponseValue
} from "@qnx/client";
