import { fetchApi, refreshSession } from "@/shared/api/client";
import { CSRF_HEADER, readCsrfToken } from "@/shared/api/csrf";
import type { ArtifactPurpose, PurposePolicy, UploadResult } from "../model/purposes";
import { checkFileSize } from "../model/purposes";
import { msg } from "@/i18n/msg";
import { describeApiProblem } from "@/shared/api/errorMessages";

export function getPolicies(): Promise<PurposePolicy[]> {
  return fetchApi<PurposePolicy[]>("/api/v1/files/policies");
}

export type UploadHandle = {
  promise: Promise<UploadResult>;
  abort: () => void;
};

/**
 * Upload multipart có tiến trình và hủy được (XMLHttpRequest vì fetch chưa báo tiến trình gửi). Access token hết hạn
 * (401) thì làm mới phiên rồi gửi lại một lần như `apiFetch`; phiên hết hẳn thì báo như các request khác.
 */
export function uploadFile(file: File, purpose: ArtifactPurpose, onProgress: (percent: number) => void): UploadHandle {
  let current: XMLHttpRequest | null = null;
  let aborted = false;
  const sendRequest = () => new Promise<XMLHttpRequest>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    current = xhr;
    xhr.open("POST", "/api/v1/files");
    xhr.withCredentials = true;
    xhr.responseType = "json";
    const csrf = readCsrfToken();
    if (csrf) xhr.setRequestHeader(CSRF_HEADER, csrf);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => resolve(xhr);
    xhr.onerror = () => reject(new Error(msg("files.api.index.connectionLostWhileUploadingThe")));
    xhr.onabort = () => reject(new Error(msg("files.api.index.cancelled")));
    const form = new FormData();
    form.append("purpose", purpose);
    form.append("file", file);
    xhr.send(form);
  });
  const promise = (async () => {
    if (purpose === "DOCUMENT_IMAGE") {
      if (file.size === 0) throw new Error(describeApiProblem({ status: 400, code: "FILE_EMPTY" }));
      const policies = await getPolicies();
      if (aborted) throw new Error(msg("files.api.index.cancelled"));
      const policy = policies.find((item) => item.purpose === purpose);
      if (!policy) throw new Error(msg("files.hooks.useFileUpload.couldNotLoadTheFile"));
      const sizeError = checkFileSize(file, policy);
      if (sizeError) throw new Error(sizeError);
    }
    let xhr = await sendRequest();
    if (xhr.status === 401) {
      const outcome = await refreshSession();
      if (aborted) throw new Error(msg("files.api.index.cancelled"));
      if (outcome === "unavailable") throw new Error(msg("files.api.index.theSystemIsBusyPlease"));
      if (outcome !== "expired") xhr = await sendRequest();
    }
    if (xhr.status >= 200 && xhr.status < 300) return xhr.response as UploadResult;
    const problem = xhr.response as { code?: string; detail?: string } | null;
    throw new Error(describeApiProblem({ status: xhr.status, code: problem?.code, detail: problem?.detail }));
  })();
  return {
    promise,
    abort: () => {
      aborted = true;
      (current as XMLHttpRequest | null)?.abort();
    },
  };
}
