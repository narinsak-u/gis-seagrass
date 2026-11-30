import axios, { type AxiosRequestConfig } from "axios";


export interface ApiErrorPayload {
  code: string;
  message: string;
  details: Record<string, unknown>;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}


function extractApiError(payload: unknown, fallbackStatus: number): ApiErrorPayload {
  if (payload && typeof payload === "object" && "error" in payload) {
    const inner = (payload as { error?: unknown }).error;
    if (inner && typeof inner === "object") {
      const record = inner as Record<string, unknown>;
      const code =
        typeof record.code === "string" && record.code.trim()
          ? record.code
          : `HTTP_${fallbackStatus}`;
      const message =
        typeof record.message === "string" && record.message.trim()
          ? record.message
          : `Request failed with status ${fallbackStatus}`;
      const details =
        record.details && typeof record.details === "object" && !Array.isArray(record.details)
          ? (record.details as Record<string, unknown>)
          : {};
      return { code, message, details };
    }
  }

  return {
    code: `HTTP_${fallbackStatus}`,
    message: `Request failed with status ${fallbackStatus}`,
    details: {},
  };
}

export interface ApiRequestOptions {
  method?: AxiosRequestConfig["method"];
  params?: AxiosRequestConfig["params"];
  data?: AxiosRequestConfig["data"];
  signal?: AbortSignal;
  token?: string | null;
}

export interface ApiDownloadOptions {
  params?: AxiosRequestConfig["params"];
  signal?: AbortSignal;
  token?: string | null;
  accept?: string;
}

export interface ApiDownloadResult {
  blob: Blob;
  contentDisposition: string | null;
  contentType: string | null;
}

function readHeader(headers: unknown, name: string): string | null {
  if (!headers || typeof headers !== "object") return null;
  if ("get" in headers && typeof (headers as { get?: unknown }).get === "function") {
    const value = (headers as { get: (key: string) => unknown }).get(name);
    return typeof value === "string" ? value : null;
  }
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
    if (key.toLowerCase() === target && typeof value === "string") {
      return value;
    }
  }
  return null;
}

async function resolveErrorPayload(data: unknown): Promise<unknown> {
  if (typeof Blob !== "undefined" && data instanceof Blob) {
    try {
      const text = await data.text();
      return text ? (JSON.parse(text) as unknown) : null;
    } catch {
      return null;
    }
  }
  return data;
}

async function toApiClientError(error: unknown, signal?: AbortSignal): Promise<never> {
  if (axios.isCancel(error) || signal?.aborted) {
    throw new DOMException("The operation was aborted", "AbortError");
  }
  if (axios.isAxiosError(error)) {
    const status = error.response?.status ?? 0;
    if (!error.response) {
      throw new ApiClientError(0, "NETWORK_ERROR", error.message || "Network request failed");
    }
    const payload = await resolveErrorPayload(error.response.data);
    const apiError = extractApiError(payload, status);
    throw new ApiClientError(status, apiError.code, apiError.message, apiError.details);
  }
  throw new ApiClientError(0, "NETWORK_ERROR", "Network request failed");
}

export const apiClient = axios.create({
  baseURL: "/api",
  timeout: 10_000,
  headers: { Accept: "application/json" },
});

export async function apiRequest<T>(
  path: string,
  { token, ...options }: ApiRequestOptions = {},
): Promise<T> {
  try {
    const response = await apiClient.request<T>({
      url: path,
      ...options,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    return (response.status === 204 ? undefined : response.data) as T;
  } catch (error) {
    return toApiClientError(error, options.signal);
  }
}

/** Downloads a binary/text Blob via the shared `/api` Axios client and parses JSON error blobs. */
export async function apiDownloadBlob(
  path: string,
  { params, signal, token, accept }: ApiDownloadOptions = {},
): Promise<ApiDownloadResult> {
  const headers: Record<string, string> = {
    Accept: accept ?? "*/*",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const response = await apiClient.request<Blob>({
      url: path,
      method: "GET",
      params,
      signal,
      responseType: "blob",
      headers,
    });
    const contentType = readHeader(response.headers, "content-type");
    const blob =
      response.data instanceof Blob
        ? response.data
        : new Blob([typeof response.data === "string" ? response.data : JSON.stringify(response.data)], {
            type: contentType ?? "application/octet-stream",
          });
    return {
      blob,
      contentDisposition: readHeader(response.headers, "content-disposition"),
      contentType,
    };
  } catch (error) {
    return toApiClientError(error, signal);
  }
}

