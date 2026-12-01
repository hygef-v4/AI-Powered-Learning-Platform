// Gọi API backend cùng origin (/api/v1/...). Phiên nằm trong cookie HttpOnly do U01 cấp.
// Request đổi trạng thái gửi kèm header CSRF đọc từ cookie XSRF-TOKEN (U01, Q16).
// Gặp 401 thì thử refresh phiên rồi gửi lại; phiên hết hẳn thì gọi handler do U01 đặt (chuyển về đăng nhập).
// Backend bận (503, mất mạng) khi refresh thì báo "hệ thống tạm bận", không coi là hết phiên.

import { CSRF_HEADER, readCsrfToken } from "./csrf";
import { msg } from "@/i18n/msg";
import { describeApiProblem } from "./errorMessages";

export type ApiProblem = {
  status: number;
  title?: string;
  /** Câu báo lỗi theo ngôn ngữ giao diện ({@link describeApiProblem}). */
  detail?: string;
  code?: string;
  /** `detail` gốc của server (tiếng Việt), giữ để ghi log hoặc test. */
  serverDetail?: string;
};

export class ApiError extends Error {
  readonly problem: ApiProblem;

  constructor(problem: ApiProblem) {
    super(problem.detail ?? problem.title ?? `HTTP ${problem.status}`);
    this.name = "ApiError";
    this.problem = problem;
  }
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const AUTH_PREFIX = "/api/v1/auth/";
/** Chờ response refresh của tab kia đặt cookie mới trước khi gửi lại (refresh trả 409). */
export const CONCURRENT_REFRESH_WAIT_MS = 500;
const SYSTEM_BUSY: ApiProblem = { status: 503, code: "SYSTEM_BUSY", detail: msg("shared.api.client.theSystemIsBusyPlease") };

/** `concurrent`: tab khác vừa xoay cùng refresh token (409), phiên vẫn còn; cookie mới do response của tab kia đặt. */
export type RefreshOutcome = "refreshed" | "concurrent" | "expired" | "unavailable";

let refreshing: Promise<RefreshOutcome> | null = null;
let onUnauthenticated: (() => void) | null = null;

/** U01 đặt hành động khi phiên hết hạn hẳn (refresh cũng lỗi), ví dụ chuyển về /login. */
export function setUnauthenticatedHandler(handler: (() => void) | null) {
  onUnauthenticated = handler;
}

function waitDelay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveOutcome(response: Response): RefreshOutcome {
  if (response.ok) return "refreshed";
  if (response.status === 409) return "concurrent";
  return response.status >= 500 ? "unavailable" : "expired";
}

/**
 * Xoay refresh token; nhiều request cùng gặp 401 trong một tab dùng chung một lần refresh. 409 nghĩa là tab khác vừa
 * xoay cùng token và cookie mới có thể chưa về: chờ một chút rồi mới cho gửi lại.
 */
export function refreshSession(): Promise<RefreshOutcome> {
  refreshing ??= fetch(`${AUTH_PREFIX}refresh`, { method: "POST", credentials: "include" })
    .then(async (response) => {
      const outcome = resolveOutcome(response);
      if (outcome === "concurrent") await waitDelay(CONCURRENT_REFRESH_WAIT_MS);
      return outcome;
    })
    .catch((): RefreshOutcome => "unavailable")
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** Refresh rồi gửi lại request bị 401; trả response cuối (vẫn 401 nếu phiên đã hết hẳn). */
async function resendAfterRefresh(path: string, init: RequestInit, unauthorized: Response): Promise<Response> {
  let response = unauthorized;
  let outcome = await refreshSession();
  if (outcome !== "expired" && outcome !== "unavailable") {
    response = await sendRequest(path, init);
    if (response.status === 401 && outcome === "concurrent") {
      // Cookie mới của tab kia về muộn hơn thời gian chờ: refresh lại bằng cookie hiện có.
      outcome = await refreshSession();
      if (outcome === "refreshed") response = await sendRequest(path, init);
    }
  }
  if (outcome === "unavailable") throw new ApiError(SYSTEM_BUSY);
  return response;
}

async function sendRequest(path: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (!headers.has("Accept")) headers.set("Accept", "application/json");
  const method = (init.method ?? "GET").toUpperCase();
  const csrf = readCsrfToken();
  if (!SAFE_METHODS.has(method) && csrf && !headers.has(CSRF_HEADER)) {
    headers.set(CSRF_HEADER, csrf);
  }
  try {
    return await fetch(path, { ...init, headers, credentials: "include" });
  } catch (error) {
    if (error instanceof TypeError && !init.signal?.aborted) {
      throw new TypeError(msg("shared.api.client.networkRequestFailed"), { cause: error });
    }
    throw error;
  }
}

async function fetchResponse(path: string, init: RequestInit = {}): Promise<Response> {
  let response = await sendRequest(path, init);
  if (response.status === 401 && !path.startsWith(AUTH_PREFIX)) {
    response = await resendAfterRefresh(path, init, response);
    if (response.status === 401) onUnauthenticated?.();
  }
  if (!response.ok) {
    let problem: ApiProblem = { status: response.status };
    try {
      problem = { ...(await response.json()), status: response.status };
    } catch {
      // Body không phải JSON (ví dụ trang 413 của nginx): giữ mã HTTP.
    }
    throw new ApiError({ ...problem, serverDetail: problem.detail, detail: describeApiProblem(problem) });
  }
  return response;
}

export async function fetchApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetchResponse(path, init);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** Binary downloads share the same authentication, refresh, CSRF and error handling as JSON requests. */
export async function downloadApi(path: string, init: RequestInit = {}): Promise<Blob> {
  const headers = new Headers(init.headers);
  if (!headers.has("Accept")) headers.set("Accept", "application/octet-stream");
  return (await fetchResponse(path, { ...init, headers })).blob();
}

/**
 * Tải DOCX kèm ảnh PNG của các sơ đồ chưa có ảnh lưu sẵn (yêu cầu 2026-11-27): trình duyệt dựng ảnh bằng Draw.io ẩn rồi
 * gửi POST cùng đường dẫn; không có sơ đồ nào cần dựng thì vẫn POST với thân trống.
 */
export function buildDiagramPngsRequest(diagramPngs: Record<string, string>): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ diagramPngs }) };
}

/** Keeps the server's Unicode filename together with the authenticated download. */
export async function downloadApiFile(path: string, init: RequestInit = {}): Promise<{ blob: Blob; filename: string | null }> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/octet-stream");
  const response = await fetchResponse(path, { ...init, headers });
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const encodedName = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const plainName = /filename="([^"]*)"/i.exec(disposition)?.[1];
  let filename = plainName ?? null;
  if (encodedName) {
    try {
      filename = decodeURIComponent(encodedName);
    } catch {
      // Keep the fallback when an upstream server sends malformed encoding.
    }
  }
  return { blob: await response.blob(), filename };
}

export async function downloadApiFileToDisk(path: string, fallbackName: string, init: RequestInit = {}): Promise<void> {
  const { blob, filename } = await downloadApiFile(path, init);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename ?? fallbackName;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
