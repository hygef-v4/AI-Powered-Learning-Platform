import { expect, it } from "vitest";
import { parseEnrollmentList } from "@/features/academics/model/enrollmentList";

it("rejects punctuation and emoji, while keeping valid codes and case-insensitive email duplicates", () => {
  const rows = parseEnrollmentList("mssv\n---\n🧪\nse012345\nstudent@school.test\nSTUDENT@school.test");
  expect(rows.map(({ email, error }) => [email, error])).toEqual([
    ["---", "INVALID_IDENTIFIER"],
    ["🧪", "INVALID_IDENTIFIER"],
    ["SE012345", null],
    ["student@school.test", null],
    ["student@school.test", "DUPLICATE_IN_LIST"],
  ]);
});
