import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildGroupImport, buildTemplateRows, readGroupWorkbook, type GroupImportRow } from "@/features/groups/model/groupWorkbook";
import type { GroupSetView, Person } from "@/features/groups/model/types";

function createFile(rows: unknown[][], name = "groups.xlsx") {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "Nhóm");
  const bytes = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  const file = new File([bytes], name);
  Object.defineProperty(file, "arrayBuffer", { value: async () => bytes });
  return file;
}

const people: Person[] = [
  { accountId: "a", name: "An", email: "an@fpt.edu.vn", studentCode: "SE180001" },
  { accountId: "b", name: "Bình", email: "binh@fpt.edu.vn", studentCode: "SE180002" },
  { accountId: "c", name: "Chi", email: "chi@fpt.edu.vn", studentCode: null },
  { accountId: "d", name: "Dũng", email: "dung@fpt.edu.vn", studentCode: "SE180004" },
  { accountId: "e", name: "Em", email: "em@fpt.edu.vn", studentCode: "SE180005" },
];

const set: GroupSetView = {
  classId: "c1",
  classStatus: "OPEN",
  version: 3,
  groups: [{
    id: "g1",
    name: "Nhóm 1",
    leaderId: "e",
    members: [{ accountId: "e", name: "Em", email: "em@fpt.edu.vn", active: true, leader: true }],
    used: false,
  }],
  ungrouped: people.slice(0, 4),
  pendingRequests: [],
};

const row = (n: number, studentCode: string, groupName: string, leader = false, email = ""): GroupImportRow =>
  ({ row: n, studentCode, email, groupName, leader });

describe("readGroupWorkbook", () => {
  it("reads the template columns in any order, with Vietnamese or English headers", async () => {
    const rows = await readGroupWorkbook(createFile([
      ["Tên nhóm", "Họ tên", "MSSV", "Email", "Trưởng nhóm"],
      ["  Nhóm  A ", "An", "SE180001", "", "x"],
      ["", "Bình", "SE180002", "", ""],
      ["", "", "", "", ""],
    ]));
    expect(rows).toEqual([
      { row: 2, studentCode: "SE180001", email: "", groupName: "Nhóm A", leader: true },
      { row: 3, studentCode: "SE180002", email: "", groupName: "", leader: false },
    ]);
    const english = await readGroupWorkbook(createFile([["Email", "Group name", "Leader"], ["chi@fpt.edu.vn", "Team", ""]]));
    expect(english).toEqual([{ row: 2, studentCode: "", email: "chi@fpt.edu.vn", groupName: "Team", leader: false }]);
  });

  it("does not treat explicit no values in the leader column as leaders", async () => {
    const rows = await readGroupWorkbook(createFile([
      ["MSSV", "Tên nhóm", "Trưởng nhóm"],
      ["SE1", "A", "Không"],
      ["SE2", "A", "0"],
      ["SE3", "A", false],
      ["SE4", "A", "no"],
      ["SE5", "A", "-"],
      ["SE6", "A", "X"],
      ["SE7", "A", "Có"],
    ]));
    expect(rows.map((r) => r.leader)).toEqual([false, false, false, false, false, true, true]);
  });

  it("rejects files without the needed headers, with formulas, too many rows or not xlsx", async () => {
    await expect(readGroupWorkbook(createFile([["MSSV", "Họ tên"], ["SE1", "A"]]))).rejects.toThrow();
    await expect(readGroupWorkbook(createFile([["MSSV", "Tên nhóm"], [{ t: "s", v: "SE1", f: '"SE1"' }, "N"]])))
      .rejects.toThrow("2");
    const many = Array.from({ length: 501 }, (_, i) => [`SE${i}`, "N"]);
    await expect(readGroupWorkbook(createFile([["MSSV", "Tên nhóm"], ...many]))).rejects.toThrow("500");
    await expect(readGroupWorkbook(new File(["MSSV,Tên nhóm"], "groups.csv"))).rejects.toThrow();
    await expect(readGroupWorkbook(new File([new Uint8Array(200 * 1024 + 1)], "big.xlsx"))).rejects.toThrow("200 KB");
  });
});

describe("buildGroupImport", () => {
  it("groups rows by name case-insensitively and takes the single marked leader", () => {
    const preview = buildGroupImport([
      row(2, "SE180001", "Nhóm A", true),
      row(3, "se180002", "nhóm a"),
      row(4, "", "Nhóm B", false, "CHI@fpt.edu.vn"),
      row(5, "SE180004", ""),
    ], { set, people });
    expect(preview.issues).toEqual([]);
    expect(preview.groups.map((g) => [g.name, g.memberIds, g.leaderId, g.leaderCount])).toEqual([
      ["Nhóm A", ["a", "b"], "a", 1],
      ["Nhóm B", ["c"], null, 0],
    ]);
  });

  it("skips rows outside the class, duplicated, too long or without a student", () => {
    const preview = buildGroupImport([
      row(2, "SE999999", "Nhóm A"),
      row(4, "SE180001", "Nhóm A", true),
      row(5, "SE180001", "Nhóm B"),
      row(6, "SE180002", "x".repeat(101)),
      row(8, "", "Nhóm C"),
    ], { set, people });
    expect(preview.issues.map((i) => [i.row, i.code])).toEqual([
      [2, "NOT_IN_CLASS"],
      [5, "DUPLICATE_STUDENT"],
      [6, "NAME_TOO_LONG"],
      [8, "MISSING_STUDENT"],
    ]);
    expect(preview.groups.map((g) => g.memberIds)).toEqual([["a"]]);
  });

  it("adds students to an existing group whose name matches, keeping its leader", () => {
    const preview = buildGroupImport([
      row(2, "SE180001", "NHÓM 1"),
      row(3, "SE180002", "nhóm  1"),
    ], { set, people });
    expect(preview.issues).toEqual([]);
    expect(preview.groups).toMatchObject([{
      key: "g1", id: "g1", name: "Nhóm 1", memberIds: ["e", "a", "b"], leaderId: "e",
      added: [{ accountId: "a", fromGroup: null }, { accountId: "b", fromGroup: null }],
    }]);
    expect(preview.drafts).toEqual([{ key: "g1", id: "g1", name: "Nhóm 1", leaderId: "e", memberIds: ["e", "a", "b"] }]);
  });

  it("moves grouped students to the group in the file and drops groups left empty", () => {
    const twoGroups: GroupSetView = {
      ...set,
      groups: [
        ...set.groups,
        {
          id: "g2", name: "Nhóm 2", leaderId: "a", used: false,
          members: [
            { accountId: "a", name: "An", email: null, active: true, leader: true },
            { accountId: "b", name: "Bình", email: null, active: true, leader: false },
          ],
        },
      ],
    };
    const preview = buildGroupImport([
      row(2, "SE180005", "Nhóm 2"),
      row(3, "SE180001", "Nhóm Mới", true),
    ], { set: twoGroups, people });
    expect(preview.issues).toEqual([]);
    expect(preview.removed).toEqual(["Nhóm 1"]);
    expect(preview.shrunk).toEqual([]);
    expect(preview.groups.map((g) => [g.name, g.memberIds, g.leaderId, g.added])).toEqual([
      ["Nhóm 2", ["b", "e"], null, [{ accountId: "e", fromGroup: "Nhóm 1" }]],
      ["Nhóm Mới", ["a"], "a", [{ accountId: "a", fromGroup: "Nhóm 2" }]],
    ]);
    expect(preview.drafts.map((d) => [d.key, d.memberIds])).toEqual([["g2", ["b", "e"]], ["import-1", ["a"]]]);
  });

  it("keeps the first remaining member as leader of a group that only loses people", () => {
    const big: GroupSetView = {
      ...set,
      groups: [{
        id: "g1", name: "Nhóm 1", leaderId: "a", used: false,
        members: ["a", "b", "c"].map((accountId) => ({ accountId, name: null, email: null, active: true, leader: accountId === "a" })),
      }],
    };
    const preview = buildGroupImport([row(2, "SE180001", "Nhóm 9", true)], { set: big, people });
    expect(preview.shrunk).toEqual(["Nhóm 1"]);
    expect(preview.drafts[0]).toEqual({ key: "g1", id: "g1", name: "Nhóm 1", leaderId: "b", memberIds: ["b", "c"] });
  });

  it("ignores rows that keep students in their current group and does not empty a group in use", () => {
    const used: GroupSetView = { ...set, groups: [{ ...set.groups[0]!, used: true }] };
    const preview = buildGroupImport([
      row(2, "SE180005", "Nhóm 1"),
      row(3, "SE180005", "Nhóm 2"),
    ], { set: used, people });
    expect(preview.issues.map((i) => [i.row, i.code])).toEqual([[3, "DUPLICATE_STUDENT"]]);
    expect(preview.groups).toEqual([]);

    const blocked = buildGroupImport([row(2, "SE180005", "Nhóm 2")], { set: used, people });
    expect(blocked.issues.map((i) => [i.row, i.code, i.groupName])).toEqual([[2, "SOURCE_GROUP_IN_USE", "Nhóm 1"]]);
    expect(blocked.groups).toEqual([]);
    expect(blocked.removed).toEqual([]);
  });

  it("matches by student ID when present and uses email only for rows without one", () => {
    const preview = buildGroupImport([
      row(2, "SE999999", "Nhóm A", false, "an@fpt.edu.vn"),
      row(3, "", "Nhóm A", false, "chi@fpt.edu.vn"),
    ], { set, people });
    expect(preview.issues.map((i) => [i.row, i.code])).toEqual([[2, "NOT_IN_CLASS"]]);
    expect(preview.groups.map((g) => g.memberIds)).toEqual([["c"]]);
  });

  it("flags several leaders, sizes outside the self-grouping range and students in proposals", () => {
    const preview = buildGroupImport([
      row(2, "SE180001", "Nhóm A", true),
      row(3, "SE180002", "Nhóm A", true),
      row(4, "SE180004", "Nhóm A"),
      row(5, "", "Nhóm B", true, "chi@fpt.edu.vn"),
    ], { set, people, sizes: { minSize: 2, maxSize: 2 }, proposalOf: new Map([["b", "Đề xuất X"]]) });
    const [a, b] = preview.groups;
    expect(a).toMatchObject({ leaderId: null, leaderCount: 2, sizeWarning: "ABOVE_MAX", inProposal: [{ accountId: "b", proposalName: "Đề xuất X" }] });
    expect(b).toMatchObject({ leaderId: "c", sizeWarning: "BELOW_MIN", inProposal: [] });
  });
});

describe("buildTemplateRows", () => {
  it("lists every student with their current group, grouped students first", () => {
    const rows = buildTemplateRows(set, people);
    expect(rows.map((r) => [r.person.accountId, r.groupName, r.leader])).toEqual([
      ["e", "Nhóm 1", true],
      ["a", "", false],
      ["b", "", false],
      ["c", "", false],
      ["d", "", false],
    ]);
  });
});
