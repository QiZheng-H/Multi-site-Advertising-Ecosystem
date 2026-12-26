import type { Context } from '../types';

const TOKEN_PREFIX = 'zhitou_token_';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function tokenKey(context: Context): string {
  return `${TOKEN_PREFIX}${context}`;
}

export function readToken(context: Context | null): string | null {
  if (!context) return null;
  try {
    return window.localStorage.getItem(tokenKey(context));
  } catch {
    return null;
  }
}

export function writeToken(context: Context, token: string): void {
  try {
    window.localStorage.setItem(tokenKey(context), token);
  } catch {
    // Local storage can be unavailable in private mode; the in-memory store still works this session.
  }
}

export function clearStoredToken(context: Context): void {
  try {
    window.localStorage.removeItem(tokenKey(context));
  } catch {
    // ignore
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  context?: Context | null;
  token?: string | null;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

export async function request<T = any>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, context = null, signal, headers = {} } = options;
  const token = options.token !== undefined ? options.token : readToken(context);
  const response = await fetch(path, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });
  const text = await response.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!response.ok) {
    const error = data?.error || {};
    throw new ApiError(
      response.status,
      error.code || 'REQUEST_FAILED',
      error.message || `请求失败（${response.status}）`,
      error.details,
    );
  }
  return data as T;
}

export function apiGet<T = any>(context: Context | null, path: string, signal?: AbortSignal): Promise<T> {
  return request<T>(path, { context, signal });
}

export function apiPost<T = any>(context: Context | null, path: string, body: unknown = {}): Promise<T> {
  return request<T>(path, { context, method: 'POST', body });
}

export function apiPut<T = any>(context: Context | null, path: string, body: unknown = {}): Promise<T> {
  return request<T>(path, { context, method: 'PUT', body });
}

export function apiPatch<T = any>(context: Context | null, path: string, body: unknown = {}): Promise<T> {
  return request<T>(path, { context, method: 'PATCH', body });
}

export function queryString(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return '操作失败，请稍后重试';
}

export function newEventId(prefix = 'evt'): string {
  try {
    return `${prefix}-${crypto.randomUUID()}`;
  } catch {
    return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
}
