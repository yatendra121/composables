export { setAxiosInstance } from "./instance";
export { useAxios } from "./useAxios";
export type { UseAxiosConfig, UseAxiosOptions, UseAxiosReturn } from "./useAxios";
export { useAsyncAxios } from "./useAsyncAxios";
export { readErrorResponse } from "./readErrorResponse";
export type { ErrorResponse } from "./readErrorResponse";
export { objectToFormData, objectToQueryString } from "./form";

// The response classes the composables' bodies are read with, so an app installs one package.
export { ApiErrorResponse, ApiResponse, ApiSuccessResponse, isApiErrorResponse } from "@qnx/client";
export type {
    ApiErrorCode,
    ApiErrorResponseValue,
    ApiResponseErrors,
    ApiResponseValue,
    ApiSuccessResponseValue
} from "@qnx/client";
