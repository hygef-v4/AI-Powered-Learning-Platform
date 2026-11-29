import { msg } from "@/i18n/msg";
import { buildDraftsFrom } from "./groupDrafts";
import type { Draft, GroupSetView, Person } from "./types";

/**
 * Nhập nhóm từ Excel (BR-U12-99…103): mẫu sinh theo lớp, đọc file ở trình duyệt, ghép các dòng cùng tên nhóm. Tên trùng nhóm
 * đang có thì thêm vào nhóm đó, tên mới thì tạo nhóm; sinh viên đã có nhóm khác thì chuyển sang nhóm ghi trong file.
 * Server vẫn kiểm lại cả bộ nhóm khi lưu (BR-U12-02, 04).
 */

export const MAX_FILE_BYTES = 200 * 1024;
export const MAX_ROWS = 500;
export const MAX_GROUP_NAME = 100;

/** Một dòng có dữ liệu của sheet đầu; `row` là số dòng trong Excel (dòng tiêu đề là 1). */
export type GroupImportRow = { row: number; studentCode: string; email: string; groupName: string; leader: boolean };

export type RowIssueCode =
  | "MISSING_STUDENT"
  | "NOT_IN_CLASS"
  | "DUPLICATE_STUDENT"
  | "NAME_TOO_LONG"
  | "SOURCE_GROUP_IN_USE";

/** `groupName` của SOURCE_GROUP_IN_USE là nhóm cũ không thể để trống. */
export type RowIssue = { row: number; code: RowIssueCode; student: string; groupName: string };

export type SizeWarning = "BELOW_MIN" | "ABOVE_MAX";

/**
 * Nhóm file đụng tới: nhóm mới (`id` rỗng) hoặc nhóm đang có được thêm người / đổi trưởng nhóm. `memberIds` là thành viên sau
 * khi lưu; `added` là người mới vào nhóm, kèm nhóm cũ nếu được chuyển sang. `leaderId` rỗng khi chưa rõ trưởng nhóm (file
 * không đánh dấu ở nhóm mới, đánh dấu nhiều người — `leaderCount` — hoặc trưởng nhóm cũ đã chuyển đi).
 */
export type ImportGroup = {
  key: string;
  id: string | null;
  name: string;
  memberIds: string[];
  added: { accountId: string; fromGroup: string | null }[];
  leaderId: string | null;
  leaderCount: number;
  sizeWarning: SizeWarning | null;
  /** Thành viên mới đang ở đề xuất nhóm; lưu thì họ rời đề xuất (BR-U12-88). */
  inProposal: { accountId: string; proposalName: string }[];
};

/**
 * `drafts` là cả bộ nhóm sẽ lưu (trưởng nhóm của nhóm trong `groups` có thể còn rỗng, chọn ở popup); `shrunk` là nhóm đang có
 * chỉ mất người, `removed` là nhóm không còn ai nên bị xóa khi lưu.
 */
export type GroupImportPreview = {
  groups: ImportGroup[];
  issues: RowIssue[];
  drafts: Draft[];
  shrunk: string[];
  removed: string[];
};

type Column = "studentCode" | "email" | "name" | "groupName" | "leader";

const HEADER_ALIASES: Record<string, Column> = {
  mssv: "studentCode",
  masv: "studentCode",
  masinhvien: "studentCode",
  studentcode: "studentCode",
  studentid: "studentCode",
  email: "email",
  hoten: "name",
  fullname: "name",
  name: "name",
  tennhom: "groupName",
  nhom: "groupName",
  group: "groupName",
  groupname: "groupName",
  truongnhom: "leader",
  leader: "leader",
  groupleader: "leader",
};

/** Tiêu đề so sánh không dấu, không khoảng trắng, không phân biệt hoa thường. */
function normalizeHeader(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

const normalizeCode = (value: string) => value.trim().toUpperCase();
const normalizeEmail = (value: string) => value.trim().toLowerCase();
const normalizeGroupName = (value: string) => value.trim().replace(/\s+/g, " ");

/** Giá trị phủ định rõ ràng ở cột Trưởng nhóm ("Không", "0", FALSE…) không tính là trưởng nhóm (BR-U12-100). */
const NOT_LEADER = new Set(["khong", "k", "no", "n", "0", "false", "-"]);

function isLeaderMark(value: string): boolean {
  return value !== "" && !NOT_LEADER.has(normalizeHeader(value) || value.trim());
}

/** Một dòng của file mẫu: sinh viên kèm nhóm hiện tại (rỗng khi chưa có nhóm). */
export type TemplateRow = { person: Person; groupName: string; leader: boolean };

/** Các dòng mẫu: mọi sinh viên đang học, theo nhóm hiện tại (người chưa có nhóm ở cuối) rồi theo tên. */
export function buildTemplateRows(set: GroupSetView, people: Person[]): TemplateRow[] {
  const drafts = buildDraftsFrom(set);
  const label = (p: Person) => p.name || p.email || "";
  return people
    .map((person) => {
      const group = drafts.find((d) => d.memberIds.includes(person.accountId));
      return { person, groupName: group?.name ?? "", leader: !!group && group.leaderId === person.accountId };
    })
    .sort((a, b) =>
      Number(!a.groupName) - Number(!b.groupName)
      || a.groupName.localeCompare(b.groupName, "vi", { numeric: true })
      || Number(b.leader) - Number(a.leader)
      || label(a.person).localeCompare(label(b.person), "vi"));
}

/** Tải mẫu điền sẵn sinh viên của lớp (MSSV, email, họ tên, nhóm và trưởng nhóm hiện tại); sheet thứ hai là hướng dẫn. */
export async function downloadGroupTemplate(templateRows: TemplateRow[], fileName: string): Promise<void> {
  const XLSX = await import("xlsx");
  const header = [
    msg("groups.model.groupWorkbook.headerStudentCode"),
    "Email",
    msg("groups.model.groupWorkbook.headerFullName"),
    msg("groups.model.groupWorkbook.headerGroupName"),
    msg("groups.model.groupWorkbook.headerLeader"),
  ];
  const rows = templateRows.map(({ person: p, groupName, leader }) =>
    [p.studentCode ?? "", p.email ?? "", p.name ?? "", groupName, leader ? "x" : ""]);
  const sheet = XLSX.utils.aoa_to_sheet([header, ...rows]);
  sheet["!cols"] = [{ wch: 14 }, { wch: 30 }, { wch: 28 }, { wch: 24 }, { wch: 14 }];
  const guide = XLSX.utils.aoa_to_sheet([
    [msg("groups.model.groupWorkbook.guideTitle")],
    [msg("groups.model.groupWorkbook.guideRows")],
    [msg("groups.model.groupWorkbook.guideLeader")],
    [msg("groups.model.groupWorkbook.guideBlank")],
    [msg("groups.model.groupWorkbook.guideIdentity")],
    [msg("groups.model.groupWorkbook.guideExisting")],
  ]);
  guide["!cols"] = [{ wch: 110 }];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, msg("groups.model.groupWorkbook.sheetGroups"));
  XLSX.utils.book_append_sheet(workbook, guide, msg("groups.model.groupWorkbook.sheetGuide"));
  XLSX.writeFile(workbook, fileName);
}

/** Đọc sheet đầu: kiểm loại, cỡ, số dòng, tiêu đề, công thức; trả các dòng có dữ liệu (BR-U12-101). */
export async function readGroupWorkbook(file: File): Promise<GroupImportRow[]> {
  if (file.size > MAX_FILE_BYTES) throw new Error(msg("groups.model.groupWorkbook.fileTooLarge"));
  if (!file.name.toLowerCase().endsWith(".xlsx")) throw new Error(msg("groups.model.groupWorkbook.onlyXlsx"));
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error(msg("groups.model.groupWorkbook.notXlsx"));
  const XLSX = await import("xlsx");
  let workbook;
  try {
    workbook = XLSX.read(bytes, { type: "array", sheetRows: MAX_ROWS + 2 });
  } catch {
    throw new Error(msg("groups.model.groupWorkbook.couldNotRead"));
  }
  const sheet = workbook.Sheets[workbook.SheetNames[0] ?? ""];
  if (!sheet?.["!ref"]) throw new Error(msg("groups.model.groupWorkbook.emptyFile"));
  const range = XLSX.utils.decode_range(sheet["!fullref"] ?? sheet["!ref"]);
  if (range.e.r > MAX_ROWS) {
    throw new Error(msg("groups.model.groupWorkbook.tooManyRows", { max: String(MAX_ROWS) }));
  }

  const columns = new Map<Column, number>();
  for (let c = range.s.c; c <= range.e.c; c++) {
    const cell = sheet[XLSX.utils.encode_cell({ r: 0, c })];
    const column = HEADER_ALIASES[normalizeHeader(String(cell?.v ?? ""))];
    if (column && !columns.has(column)) columns.set(column, c);
  }
  if (!columns.has("groupName") || (!columns.has("studentCode") && !columns.has("email"))) {
    throw new Error(msg("groups.model.groupWorkbook.missingHeaders"));
  }

  const readCell = (r: number, column: Column): string => {
    const c = columns.get(column);
    if (c === undefined) return "";
    const cell = sheet[XLSX.utils.encode_cell({ r, c })];
    if (!cell) return "";
    if (cell.f || cell.t === "e") {
      throw new Error(msg("groups.model.groupWorkbook.formulaNotAllowed", { row: String(r + 1) }));
    }
    const text = String(cell.w ?? cell.v ?? "").trim();
    if (/[\r\n]/.test(text)) {
      throw new Error(msg("groups.model.groupWorkbook.formulaNotAllowed", { row: String(r + 1) }));
    }
    return text;
  };

  const rows: GroupImportRow[] = [];
  for (let r = 1; r <= range.e.r; r++) {
    const row = {
      row: r + 1,
      studentCode: readCell(r, "studentCode"),
      email: readCell(r, "email"),
      groupName: normalizeGroupName(readCell(r, "groupName")),
      leader: isLeaderMark(readCell(r, "leader")),
    };
    if (row.studentCode || row.email || row.groupName) rows.push(row);
  }
  return rows;
}

/**
 * Ghép dòng thành bộ nhóm sẽ lưu (BR-U12-102). Tên nhóm trùng nhóm đang có (không phân biệt hoa thường) thì thêm sinh viên
 * vào nhóm đó, tên mới thì tạo nhóm; sinh viên đang ở nhóm khác được chuyển sang nhóm ghi trong file. Dòng để trống Tên nhóm
 * giữ nguyên sinh viên đó; nhóm không có trong file giữ nguyên trừ người chuyển đi. Dòng lỗi bị bỏ qua và báo theo số dòng.
 * Không chuyển người nếu việc đó làm trống một nhóm đã có tài liệu hoặc bản nộp (server không cho xóa nhóm đó).
 * `people` là sinh viên đang học của lớp; `proposalOf` cho biết sinh viên đang ở đề xuất nào.
 */
export function buildGroupImport(
  rows: GroupImportRow[],
  options: {
    set: GroupSetView;
    people: Person[];
    sizes?: { minSize: number; maxSize: number } | null;
    proposalOf?: Map<string, string>;
  },
): GroupImportPreview {
  const { set, people, sizes, proposalOf } = options;
  const byCode = new Map<string, Person>();
  const byEmail = new Map<string, Person>();
  for (const p of people) {
    if (p.studentCode) byCode.set(normalizeCode(p.studentCode), p);
    if (p.email) byEmail.set(normalizeEmail(p.email), p);
  }
  const nameKeyOf = (name: string) => normalizeGroupName(name).toLocaleLowerCase("vi");
  const current = buildDraftsFrom(set);
  const currentByName = new Map(current.map((d) => [nameKeyOf(d.name), d]));
  const groupOf = new Map<string, Draft>();
  for (const d of current) for (const id of d.memberIds) groupOf.set(id, d);
  const usedIds = new Set(set.groups.filter((g) => g.used).map((g) => g.id));

  type Placement = { row: GroupImportRow; person: Person; nameKey: string };
  const issues: RowIssue[] = [];
  const seen = new Set<string>();
  const placements: Placement[] = [];

  for (const row of rows) {
    if (!row.groupName) continue;
    const student = row.studentCode || row.email;
    const fail = (code: RowIssueCode) => issues.push({ row: row.row, code, student, groupName: row.groupName });
    if (!student) {
      fail("MISSING_STUDENT");
      continue;
    }
    if (row.groupName.length > MAX_GROUP_NAME) {
      fail("NAME_TOO_LONG");
      continue;
    }
    // BR-U12-101: nhận theo MSSV; chỉ dòng không có MSSV mới nhận theo email (MSSV sai không tự lấy người theo email).
    const person = (row.studentCode
      ? byCode.get(normalizeCode(row.studentCode))
      : byEmail.get(normalizeEmail(row.email))) ?? null;
    if (!person) {
      fail("NOT_IN_CLASS");
      continue;
    }
    if (seen.has(person.accountId)) {
      fail("DUPLICATE_STUDENT");
      continue;
    }
    seen.add(person.accountId);
    placements.push({ row, person, nameKey: nameKeyOf(row.groupName) });
  }

  // Người rời nhóm cũ; nhóm đã có tài liệu hoặc bản nộp mà mất hết người thì giữ người lại (server không xóa được nhóm đó).
  const isMove = (p: Placement) => {
    const from = groupOf.get(p.person.accountId);
    return !!from && nameKeyOf(from.name) !== p.nameKey;
  };
  const blocked = new Set<Placement>();
  const targetKeys = new Set(placements.map((p) => p.nameKey));
  for (const d of current) {
    if (!d.id || !usedIds.has(d.id) || targetKeys.has(nameKeyOf(d.name))) continue;
    const leaving = placements.filter((p) => isMove(p) && groupOf.get(p.person.accountId) === d);
    if (leaving.length > 0 && leaving.length === d.memberIds.length) leaving.forEach((p) => blocked.add(p));
  }
  for (const p of blocked) {
    issues.push({ row: p.row.row, code: "SOURCE_GROUP_IN_USE", student: p.row.studentCode || p.row.email,
      groupName: groupOf.get(p.person.accountId)!.name });
  }
  issues.sort((a, b) => a.row - b.row);
  const accepted = placements.filter((p) => !blocked.has(p));
  const movingOut = new Set(accepted.filter(isMove).map((p) => p.person.accountId));

  // Gom theo nhóm đích, giữ thứ tự xuất hiện trong file.
  type Target = { name: string; existing: Draft | null; placements: Placement[] };
  const targets = new Map<string, Target>();
  for (const p of accepted) {
    const target = targets.get(p.nameKey)
      ?? { name: p.row.groupName, existing: currentByName.get(p.nameKey) ?? null, placements: [] };
    target.placements.push(p);
    targets.set(p.nameKey, target);
  }

  const groups: ImportGroup[] = [];
  const shrunk: string[] = [];
  const removed: string[] = [];
  const drafts: Draft[] = [];
  const sizeWarningOf = (size: number): SizeWarning | null =>
    !sizes ? null : size < sizes.minSize ? "BELOW_MIN" : size > sizes.maxSize ? "ABOVE_MAX" : null;

  const describe = (key: string, id: string | null, name: string, before: string[], target: Target): ImportGroup | null => {
    const incoming = target.placements.map((p) => p.person.accountId).filter((id) => !before.includes(id));
    const memberIds = [...before, ...incoming];
    const marked = target.placements.filter((p) => p.row.leader).map((p) => p.person.accountId);
    const oldLeader = target.existing?.leaderId ?? null;
    const leaderId = marked.length === 1 ? marked[0]!
      : marked.length > 1 ? null
      : oldLeader && memberIds.includes(oldLeader) ? oldLeader : null;
    drafts.push({ key, id, name, leaderId, memberIds });
    if (target.existing && incoming.length === 0 && leaderId === oldLeader) return null;
    return {
      key,
      id,
      name,
      memberIds,
      added: incoming.map((accountId) => ({ accountId, fromGroup: groupOf.get(accountId)?.name ?? null })),
      leaderId,
      leaderCount: marked.length,
      sizeWarning: sizeWarningOf(memberIds.length),
      inProposal: incoming.flatMap((accountId) => {
        const proposalName = groupOf.has(accountId) ? undefined : proposalOf?.get(accountId);
        return proposalName ? [{ accountId, proposalName }] : [];
      }),
    };
  };

  for (const d of current) {
    const before = d.memberIds.filter((id) => !movingOut.has(id));
    const target = targets.get(nameKeyOf(d.name));
    if (target) {
      const group = describe(d.key, d.id, d.name, before, target);
      if (group) groups.push(group);
      continue;
    }
    if (before.length === d.memberIds.length) {
      drafts.push(d);
    } else if (before.length === 0) {
      removed.push(d.name);
    } else {
      // Mất trưởng nhóm thì người đầu tiên còn lại thay (BR-U12-04), như khi chuyển người bằng tay.
      const leaderId = d.leaderId && before.includes(d.leaderId) ? d.leaderId : before[0]!;
      drafts.push({ ...d, memberIds: before, leaderId });
      shrunk.push(d.name);
    }
  }
  let index = 0;
  for (const [nameKey, target] of targets) {
    if (currentByName.has(nameKey)) continue;
    groups.push(describe(`import-${++index}`, null, target.name, [], target)!);
  }
  return { groups, issues, drafts, shrunk, removed };
}

export function describeRowIssue(issue: RowIssue): string {
  const params = { row: String(issue.row), student: issue.student, name: issue.groupName };
  switch (issue.code) {
    case "MISSING_STUDENT":
      return msg("groups.model.groupWorkbook.issueMissingStudent", params);
    case "NOT_IN_CLASS":
      return msg("groups.model.groupWorkbook.issueNotInClass", params);
    case "DUPLICATE_STUDENT":
      return msg("groups.model.groupWorkbook.issueDuplicateStudent", params);
    case "NAME_TOO_LONG":
      return msg("groups.model.groupWorkbook.issueNameTooLong", params);
    case "SOURCE_GROUP_IN_USE":
      return msg("groups.model.groupWorkbook.issueSourceGroupInUse", params);
  }
}
