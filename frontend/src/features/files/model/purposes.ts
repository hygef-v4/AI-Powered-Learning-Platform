import { msg } from "@/i18n/msg";
import { formatNumber } from "@/i18n/number";

/** {@code ASSIGNMENT_IMPORT}: ảnh/PDF đề cũ nhập thành khung đề, máy chủ chỉ kiểm, không lưu (BR-U03-99). */
export type ArtifactPurpose = "MATERIAL" | "DOCUMENT_IMAGE" | "ASSIGNMENT_SOURCE" | "ASSIGNMENT_IMPORT";

export type PurposePolicy = {
  purpose: ArtifactPurpose;
  maxSizeMb: number;
  allowedTypes: string[];
  extensions: string[];
  mediaTypes: string[];
};

export type UploadResult = {
  fileRef: { value: string };
  mediaType: string;
  byteSize: number;
  originalFileName: string;
  expiresAt: string;
};

/** Thuộc tính accept cho ô chọn tệp. */
export function acceptAttribute(policy: PurposePolicy): string {
  return policy.extensions.map((ext) => `.${ext}`).join(",");
}

/** Kiểm sơ bộ đuôi và dung lượng; backend vẫn kiểm nội dung thật (BR-U03-02, 03). */
export function checkFile(file: { name: string; size: number }, policy: PurposePolicy): string | null {
  if (policy.purpose === "MATERIAL" && file.size === 0) {
    return msg("shared.api.errorMessages.fileEmpty");
  }
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  if (!policy.extensions.includes(ext)) {
    return msg("files.model.purposes.onlyFilesAreAccepted", { value: String(policy.allowedTypes.join(", ")) });
  }
  return checkFileSize(file, policy);
}

export function checkFileSize(file: { size: number }, policy: PurposePolicy): string | null {
  return file.size > policy.maxSizeMb * 1024 * 1024
    ? msg("files.model.purposes.theFileExceedsMb", { maxSizeMb: formatNumber(policy.maxSizeMb) })
    : null;
}
