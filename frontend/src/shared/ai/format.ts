import type { AiProvider } from "./types";
import { formatNumber } from "@/i18n/number";
import { msg } from "@/i18n/msg";

// Backend trả lý do nguồn AI bằng câu tiếng Việt cố định, không có code: dịch theo câu đó.
const SOURCE_REASON_KEYS: Record<string, string> = {
  "Chưa lưu khóa API cho nhà cung cấp này": "shared.ai.AiSourcePicker.noPersonalKey",
  "API của trường chưa được bật": "shared.ai.AiSourcePicker.schoolApiOff",
  "API của trường chưa được cấu hình hạn mức": "shared.ai.AiSourcePicker.schoolQuotaMissing",
  "Bạn không được dùng API của trường": "shared.ai.AiSourcePicker.schoolApiNotAllowed",
  "Đã hết hạn mức hôm nay": "shared.ai.AiSourcePicker.quotaUsedUp",
};

/** Lý do một nguồn AI không dùng được, theo ngôn ngữ giao diện. */
export function describeSourceReason(reason: string | null | undefined): string | null {
  if (!reason) return null;
  const key = SOURCE_REASON_KEYS[reason];
  return key ? msg(key) : msg("shared.ai.AiSourcePicker.sourceUnavailable");
}

export const PROVIDERS: AiProvider[] = ["GEMINI", "OPENAI", "CLAUDE"];

export const PROVIDER_LABEL: Record<AiProvider, string> = {
  GEMINI: "Gemini",
  OPENAI: "OpenAI",
  CLAUDE: "Claude",
};

/** Số token theo cách viết số của ngôn ngữ giao diện ("12,500" hoặc "12.500"). */
export function formatTokens(value: number): string {
  return formatNumber(value);
}

/** Token có thể không có số liệu: hiện "—", không bao giờ đổi thành 0 (BR-U06-40). */
export function formatMaybeTokens(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : formatTokens(value);
}

/** Ngày giờ hiển thị dùng chung từ shared/dateTime (giờ Việt Nam). */
export { formatDate, formatDateTime, formatShort } from "@/shared/dateTime";

/** "••••3kQf": chỉ 4 ký tự cuối của khóa hoặc token. */
export function maskHint(hint: string | null | undefined): string {
  return hint ? `••••${hint}` : "—";
}
