import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, fetchApi, downloadApiFile, CONCURRENT_REFRESH_WAIT_MS, setUnauthenticatedHandler } from "@/shared/api/client";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

describe("fetchApi", () => {
  it.each([
    ["attachment; filename=\"fallback.xlsx\"; filename*=UTF-8''B%C3%A0i%20t%E1%BA%ADp.xlsx", "Bài tập.xlsx"],
    ["attachment; filename=\"gradebook.csv\"", "gradebook.csv"],
    ["attachment; filename=\"fallback.xlsx\"; filename*=UTF-8''bad%ZZ", "fallback.xlsx"],
    ["", null],
  ])("keeps download filename from %s", async (disposition, filename) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("workbook", {
      headers: { "Content-Disposition": disposition },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await downloadApiFile("/api/v1/export");
    expect(result.filename).toBe(filename);
    expect(result.blob.size).toBe(8);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ credentials: "include" });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    setUnauthenticatedHandler(null);
    document.cookie = "XSRF-TOKEN=; max-age=0";
  });

  it("gửi cookie và trả JSON", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchApi<{ ok: boolean }>("/api/v1/x")).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ credentials: "include" });
  });

  it("ném ApiError kèm problem detail khi lỗi", async () => {
    const body = JSON.stringify({ title: "Conflict", detail: "Version lệch" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 409 })));

    const error = await fetchApi("/api/v1/x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).problem).toMatchObject({ status: 409, detail: "Version lệch" });
  });

  it("gives localized recovery instructions when the browser cannot send an AI request", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchApi("/api/v1/assignments/a/ai-drafts", { method: "POST" }))
      .rejects.toThrow("Không thể kết nối. Hãy kiểm tra mạng và thử lại.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gửi header CSRF cho request đổi trạng thái, không gửi cho GET", async () => {
    document.cookie = "XSRF-TOKEN=abc";
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(json({})));
    vi.stubGlobal("fetch", fetchMock);

    await fetchApi("/api/v1/x", { method: "PATCH", body: "{}" });
    await fetchApi("/api/v1/x");

    expect(new Headers(fetchMock.mock.calls[0]?.[1].headers).get("X-XSRF-TOKEN")).toBe("abc");
    expect(new Headers(fetchMock.mock.calls[1]?.[1].headers).get("X-XSRF-TOKEN")).toBeNull();
  });

  it("gặp 401 thì refresh một lần rồi gửi lại", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchApi("/api/v1/me/profile")).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/v1/auth/refresh");
  });

  it("refresh trả 409 (tab khác vừa refresh) thì chờ cookie mới rồi gửi lại, không về đăng nhập", async () => {
    const handler = vi.fn();
    setUnauthenticatedHandler(handler);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    const started = Date.now();
    await expect(fetchApi("/api/v1/me/profile")).resolves.toEqual({ ok: true });
    expect(Date.now() - started).toBeGreaterThanOrEqual(CONCURRENT_REFRESH_WAIT_MS - 50);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(handler).not.toHaveBeenCalled();
  });

  it("sau 409 mà cookie mới về muộn (vẫn 401) thì refresh lại bằng cookie hiện có", async () => {
    const handler = vi.fn();
    setUnauthenticatedHandler(handler);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchApi("/api/v1/me/profile")).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls[3]?.[0]).toBe("/api/v1/auth/refresh");
    expect(handler).not.toHaveBeenCalled();
  });

  it("backend bận khi refresh thì báo 503, không coi là hết phiên", async () => {
    const handler = vi.fn();
    setUnauthenticatedHandler(handler);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 401 }))
        .mockResolvedValueOnce(new Response(null, { status: 503 })),
    );

    const error = await fetchApi("/api/v1/me/profile").catch((e: unknown) => e);
    expect((error as ApiError).problem).toMatchObject({ status: 503, code: "SYSTEM_BUSY" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("refresh lỗi thì gọi handler hết phiên và ném 401", async () => {
    const handler = vi.fn();
    setUnauthenticatedHandler(handler);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => Promise.resolve(new Response(null, { status: 401 }))),
    );

    const error = await fetchApi("/api/v1/me/profile").catch((e: unknown) => e);
    expect((error as ApiError).problem.status).toBe(401);
    expect(handler).toHaveBeenCalledOnce();
  });

  it("không refresh cho endpoint đăng nhập", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ code: "AUTH_FAILED" }, 401));
    vi.stubGlobal("fetch", fetchMock);

    await fetchApi("/api/v1/auth/login", { method: "POST", body: "{}" }).catch(() => undefined);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
