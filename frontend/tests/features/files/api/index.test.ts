import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { uploadFile } from "@/features/files/api";

class UploadRequest {
  static latest: UploadRequest;
  status = 201;
  response: unknown = {
    fileRef: { value: "qa-file" }, mediaType: "application/pdf", byteSize: 3,
    originalFileName: "qa.pdf", expiresAt: "2026-10-24T00:00:00Z",
  };
  withCredentials = false;
  responseType = "";
  upload = { onprogress: null as ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  open = vi.fn();
  setRequestHeader = vi.fn<(name: string, value: string) => void>();
  send = vi.fn<(body: FormData) => void>();
  abort = vi.fn(() => this.onabort?.());
  constructor() { UploadRequest.latest = this; }
}

describe("multipart upload", () => {
  beforeEach(() => {
    document.cookie = "XSRF-TOKEN=; max-age=0";
    vi.stubGlobal("XMLHttpRequest", UploadRequest);
  });
  afterEach(() => { document.cookie = "XSRF-TOKEN=; max-age=0"; vi.unstubAllGlobals(); });

  it("rejects an empty document image before making any upload request", async () => {
    const fetchPolicies = vi.fn();
    vi.stubGlobal("fetch", fetchPolicies);
    const previous = UploadRequest.latest;

    await expect(uploadFile(new File([], "empty.png"), "DOCUMENT_IMAGE", vi.fn()).promise)
      .rejects.toThrow("Tệp rỗng. Hãy chọn tệp có nội dung.");

    expect(fetchPolicies).not.toHaveBeenCalled();
    expect(UploadRequest.latest).toBe(previous);
  });

  it("rejects a document image over the configured limit before sending multipart data", async () => {
    const fetchPolicies = vi.fn().mockResolvedValue(Response.json([
      { purpose: "DOCUMENT_IMAGE", maxSizeMb: 3, extensions: ["png"], allowedTypes: ["PNG"] },
    ]));
    vi.stubGlobal("fetch", fetchPolicies);
    const previous = UploadRequest.latest;
    const file = new File(["image"], "large.png", { type: "image/png" });
    Object.defineProperty(file, "size", { value: 55 * 1024 * 1024 });

    await expect(uploadFile(file, "DOCUMENT_IMAGE", vi.fn()).promise).rejects.toThrow("3 MB");

    expect(fetchPolicies).toHaveBeenCalledWith("/api/v1/files/policies", expect.anything());
    expect(UploadRequest.latest).toBe(previous);
  });

  it("sends the decoded CSRF cookie with credentials without overriding the multipart boundary", async () => {
    document.cookie = "XSRF-TOKEN=encoded%2Btoken";
    const file = new File(["pdf"], "qa.pdf", { type: "application/pdf" });
    const progress = vi.fn();
    const upload = uploadFile(file, "MATERIAL", progress);
    const xhr = UploadRequest.latest;
    expect(xhr.open).toHaveBeenCalledWith("POST", "/api/v1/files");
    expect(xhr.setRequestHeader).toHaveBeenCalledWith("X-XSRF-TOKEN", "encoded+token");
    expect(xhr.withCredentials).toBe(true);
    expect(xhr.setRequestHeader.mock.calls.some(([name]) => name.toLowerCase() === "content-type")).toBe(false);
    const form = xhr.send.mock.calls[0]![0];
    expect(form.get("purpose")).toBe("MATERIAL");
    expect(form.get("file")).toBe(file);
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 });
    expect(progress).toHaveBeenCalledWith(50);
    xhr.onload?.();
    await expect(upload.promise).resolves.toEqual(xhr.response);
  });

  it("does not invent a CSRF token when no cookie exists", async () => {
    const upload = uploadFile(new File(["pdf"], "qa.pdf"), "MATERIAL", vi.fn());
    const xhr = UploadRequest.latest;
    expect(xhr.setRequestHeader).not.toHaveBeenCalled();
    xhr.status = 403; xhr.response = { detail: "Phiên làm việc không hợp lệ" }; xhr.onload?.();
    await expect(upload.promise).rejects.toThrow("Phiên làm việc không hợp lệ");
    expect(xhr.send).toHaveBeenCalledOnce();
  });

  it("refreshes an expired session once and resends the upload", async () => {
    const refresh = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", refresh);
    const upload = uploadFile(new File(["pdf"], "qa.pdf"), "MATERIAL", vi.fn());
    const first = UploadRequest.latest;
    first.status = 401; first.response = { detail: "Bạn cần đăng nhập" }; first.onload?.();
    await vi.waitFor(() => expect(UploadRequest.latest).not.toBe(first));
    const second = UploadRequest.latest;
    expect(refresh).toHaveBeenCalledWith("/api/v1/auth/refresh", expect.objectContaining({ method: "POST" }));
    second.onload?.();
    await expect(upload.promise).resolves.toEqual(second.response);
    expect(first.send).toHaveBeenCalledOnce();
    expect(second.send).toHaveBeenCalledOnce();
  });

  it("keeps cancellation terminal and reports network failure without replaying the upload", async () => {
    const upload = uploadFile(new File(["pdf"], "qa.pdf"), "MATERIAL", vi.fn());
    const xhr = UploadRequest.latest;
    upload.abort();
    await expect(upload.promise).rejects.toThrow("Đã hủy");
    expect(xhr.send).toHaveBeenCalledOnce();
    const failed = uploadFile(new File(["pdf"], "qa.pdf"), "MATERIAL", vi.fn());
    UploadRequest.latest.onerror?.();
    await expect(failed.promise).rejects.toThrow("Mất kết nối");
    expect(UploadRequest.latest.send).toHaveBeenCalledOnce();
  });
});
