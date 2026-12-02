import { expect, it, vi } from "vitest";
import { describeSourceReason } from "@/shared/ai/format";

vi.mock("@/i18n/msg", async (importOriginal) => {
  const messages = await importOriginal<typeof import("@/i18n/msg")>();
  return { ...messages, LOCALE: "en", msg: messages.buildTranslator("en") };
});

it("translates the server's AI source reasons and falls back for unknown ones", () => {
  expect(describeSourceReason("Chưa lưu khóa API cho nhà cung cấp này")).toBe("No API key is saved for this provider");
  expect(describeSourceReason("Đã hết hạn mức hôm nay")).toBe("Today's quota is used up");
  expect(describeSourceReason("lý do mới chưa có trong bảng")).toBe("This source is not available right now");
  expect(describeSourceReason(null)).toBeNull();
});
