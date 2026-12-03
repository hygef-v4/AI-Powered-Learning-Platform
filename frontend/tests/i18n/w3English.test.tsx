import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { msg } from "@/i18n/msg";
import { Pagination } from "@/shared/ui/Pagination";
import { describeGradingReadOnlyReason } from "@/features/grading/model/format";

vi.mock("@/i18n/msg", async (importOriginal) => {
  const messages = await importOriginal<typeof import("@/i18n/msg")>();
  return { ...messages, LOCALE: "en", msg: messages.buildTranslator("en") };
});

it("names every type of pagination control in the current language", () => {
  render(<Pagination page={0} pageSize={10} total={20} onPageChange={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Previous page" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Page 2" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Next page" })).toBeEnabled();
});

it("translates the grading banner received from the server and the member navigation label", () => {
  expect(describeGradingReadOnlyReason(
    "Bài còn nhận bài nộp. Chỉ được chấm và công bố điểm sau khi đóng nhận bài.",
  )).toBe("This assignment is still accepting submissions. You can grade and publish scores once submissions close.");
  expect(msg("grading.components.MemberContributionPanel.next")).toBe("Next");
  expect(msg("groupdocs.pages.GroupSectionEditorPage.completeSection")).toBe("Complete section");
});

it.each([["1", "Add 1 student"], ["2", "Add 2 students"]])("uses the right noun form for %s student(s)", (valid, text) => {
  expect(msg("academics.components.EnrollmentPanel.addStudents2", { valid })).toBe(text);
});
