import { describe, expect, it, vi } from "vitest";
import { shortenTestResult } from "@/features/ai/model/labels";

describe("kết quả kiểm tra kết nối AI", () => {
  it.each([
    ["Đạt", "Đạt"],
    ["AI đã đạt giới hạn token của lần gọi nên phản hồi chưa hoàn chỉnh.", "Giới hạn token"],
    ["Nhà cung cấp AI đang giới hạn tần suất gọi. Vui lòng chờ rồi thử lại.", "Giới hạn tần suất"],
    ["Tài khoản API đã hết hạn mức hoặc số dư.", "Hết hạn mức"],
    ["Nhà cung cấp AI báo vượt giới hạn tần suất hoặc hết hạn mức (HTTP 429)", "Tần suất / hạn mức"],
    ["Lỗi HTTP 429", "Tần suất / hạn mức"],
    ["Key API không hợp lệ hoặc không có quyền (HTTP 401)", "Sai khóa"],
    ["Model không tồn tại (HTTP 404)", "Sai model"],
    ["Nhà cung cấp AI không trả lời kịp", "Quá giờ"],
    ["Mất kết nối với nhà cung cấp AI", "Mất kết nối"],
    [null, "Không đạt"],
  ])("%s → %s", (message, label) => {
    expect(shortenTestResult(message)).toBe(label);
  });
});

describe("kết quả kiểm tra khi giao diện tiếng Anh", () => {
  // Backend luôn lưu "Đạt"; giao diện tiếng Anh từng so với nhãn đã dịch nên báo Failed (2026-12-01).
  it("khóa đạt hiện Passed", async () => {
    vi.resetModules();
    document.cookie = "locale=en; path=/";
    try {
      const labels = await import("@/features/ai/model/labels");
      expect(labels.shortenTestResult("Đạt")).toBe("Passed");
      expect(labels.isTestPassed("Đạt")).toBe(true);
    } finally {
      document.cookie = "locale=vi; path=/";
      vi.resetModules();
    }
  });
});
