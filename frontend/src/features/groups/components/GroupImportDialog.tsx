"use client";

import { useId, useRef, useState } from "react";
import { Alert, Button, Dialog, Pill, Select, TableFrame, Td, Th, showToast } from "@/shared/ui";
import { formatStudentLabel } from "@/shared/studentCode";
import { saveGroups } from "../api";
import { compareGroupName, formatPersonLabel, saveErrorText, type StudentRow } from "../model/groupDrafts";
import {
  buildGroupImport,
  buildTemplateRows,
  describeRowIssue,
  downloadGroupTemplate,
  readGroupWorkbook,
  type GroupImportPreview,
  type ImportGroup,
} from "../model/groupWorkbook";
import type { Draft, GroupSetView } from "../model/types";
import { msg } from "@/i18n/msg";

/**
 * Popup Nhập từ Excel (BR-U12-99…103): tải mẫu điền sẵn sinh viên của lớp cùng nhóm hiện tại, chọn file, xem trước các nhóm
 * được tạo hoặc thêm/chuyển người kèm lỗi từng dòng và cảnh báo, chọn trưởng nhóm còn thiếu, rồi lưu cả bộ nhóm một lần.
 */
export function GroupImportDialog({ classId, set, people, sizes, proposalOf, onClose, onSaved }: {
  classId: string;
  set: GroupSetView;
  people: StudentRow[];
  sizes?: { minSize: number; maxSize: number } | null;
  proposalOf?: Map<string, string>;
  onClose: () => void;
  onSaved: (next: GroupSetView) => void;
}) {
  const inputId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<GroupImportPreview | null>(null);
  const [leaders, setLeaders] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const findPerson = (accountId: string) => people.find((p) => p.accountId === accountId);

  const downloadTemplate = async () => {
    setError(null);
    try {
      await downloadGroupTemplate(buildTemplateRows(set, people), msg("groups.components.GroupImportDialog.templateFileName"));
    } catch {
      setError(msg("groups.components.GroupImportDialog.couldNotCreateTemplate"));
    }
  };

  const chooseFile = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = "";
    if (!file) return;
    setBusy(true);
    setError(null);
    setPreview(null);
    setLeaders({});
    try {
      const rows = await readGroupWorkbook(file);
      setFileName(file.name);
      setPreview(buildGroupImport(rows, { set, people, sizes, proposalOf }));
    } catch (cause) {
      setFileName("");
      setError(cause instanceof Error ? cause.message : msg("groups.model.groupWorkbook.couldNotRead"));
    } finally {
      setBusy(false);
    }
  };

  const leaderOf = (group: ImportGroup) => leaders[group.key] ?? group.leaderId;
  const changedGroups = [...(preview?.groups ?? [])].sort(compareGroupName);
  const createdCount = changedGroups.filter((g) => !g.id).length;
  const placedCount = changedGroups.reduce((sum, g) => sum + g.added.length, 0);
  const missingLeader = changedGroups.some((g) => !leaderOf(g));
  const hasChanges = changedGroups.length > 0;

  const saveImport = async () => {
    if (!preview || !hasChanges || missingLeader) return;
    const chosen = new Map(changedGroups.map((g) => [g.key, leaderOf(g)]));
    const next: Draft[] = preview.drafts.map((d) => (chosen.has(d.key) ? { ...d, leaderId: chosen.get(d.key) ?? null } : d));
    setBusy(true);
    setError(null);
    try {
      onSaved(await saveGroups(classId, set.version, next));
      showToast(msg("groups.components.GroupImportDialog.imported", { count: String(changedGroups.length) }));
    } catch (cause) {
      setError(saveErrorText(cause, next));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open title={msg("groups.components.GroupImportDialog.title")} size="lg" onClose={onClose} dismissible={!busy}
      footer={<>
        <Button icon="upload_file" disabled={busy} onClick={() => fileInput.current?.click()}>
          {preview ? msg("groups.components.GroupImportDialog.chooseAnotherFile") : msg("groups.components.GroupImportDialog.chooseFile")}
        </Button>
        {preview && (
          <Button variant="primary" icon="save" disabled={busy || !hasChanges || missingLeader}
            onClick={() => void saveImport()} data-testid="group-import-save">
            {msg("groups.components.GroupImportDialog.saveGroups", { count: String(changedGroups.length) })}
          </Button>
        )}
      </>}>
      <input ref={fileInput} id={inputId} type="file" accept=".xlsx" className="sr-only" disabled={busy}
        aria-label={msg("groups.components.GroupImportDialog.chooseFile")} data-testid="group-import-input"
        onChange={(event) => void chooseFile(event.target.files?.[0])} />
      {error && <Alert tone="danger" role="alert">{error}</Alert>}

      {!preview && (
        <div className="flex flex-col gap-3 text-[13.5px] text-body">
          <p>{msg("groups.components.GroupImportDialog.intro")}</p>
          <ol className="flex list-decimal flex-col gap-1 pl-5">
            <li>{msg("groups.components.GroupImportDialog.stepDownload", { count: String(people.length) })}</li>
            <li>{msg("groups.components.GroupImportDialog.stepFill")}</li>
            <li>{msg("groups.components.GroupImportDialog.stepUpload")}</li>
          </ol>
          <p className="text-xs text-muted">{msg("groups.components.GroupImportDialog.onlyNewGroups")}</p>
          <div>
            <Button size="sm" icon="download" onClick={() => void downloadTemplate()} data-testid="group-import-template">
              {msg("groups.components.GroupImportDialog.downloadTemplate")}
            </Button>
          </div>
        </div>
      )}

      {preview && (
        <div className="flex flex-col gap-3">
          <p className="text-[13px] text-muted">
            {msg("groups.components.GroupImportDialog.summary", {
              file: fileName,
              groups: String(changedGroups.length),
              created: String(createdCount),
              students: String(placedCount),
            })}
          </p>
          {preview.issues.length > 0 && (
            <Alert tone="warning" role="status">
              <p className="font-semibold">{msg("groups.components.GroupImportDialog.skippedRows", { count: String(preview.issues.length) })}</p>
              <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-5">
                {preview.issues.map((issue) => <li key={`${issue.row}-${issue.code}`}>{describeRowIssue(issue)}</li>)}
              </ul>
            </Alert>
          )}
          {(preview.shrunk.length > 0 || preview.removed.length > 0) && (
            <Alert tone="info" role="status">
              {preview.shrunk.length > 0 && (
                <p>{msg("groups.components.GroupImportDialog.shrunkGroups", { names: preview.shrunk.join(", ") })}</p>
              )}
              {preview.removed.length > 0 && (
                <p>{msg("groups.components.GroupImportDialog.removedGroups", { names: preview.removed.join(", ") })}</p>
              )}
            </Alert>
          )}
          {!hasChanges ? (
            <p className="text-[13px] text-muted">{msg("groups.components.GroupImportDialog.noGroupsInFile")}</p>
          ) : (
            <div className="max-h-96 overflow-y-auto [scrollbar-color:var(--c-muted)_transparent]">
              <TableFrame filledHead className="[&_table]:table-fixed">
                <colgroup><col className="w-[160px]" /><col /><col className="w-[220px]" /></colgroup>
                <thead><tr>
                  <Th>{msg("groups.components.GroupImportDialog.group")}</Th>
                  <Th>{msg("groups.components.GroupImportDialog.members")}</Th>
                  <Th>{msg("groups.components.GroupImportDialog.leader")}</Th>
                </tr></thead>
                <tbody>
                  {changedGroups.map((g) => {
                    const leaderId = leaderOf(g);
                    return (
                      <tr key={g.key}>
                        <Td className="align-top">
                          <span className="block truncate font-semibold" title={g.name}>{g.name}</span>
                          <Pill tone={g.id ? "neutral" : "success"}>
                            {g.id ? msg("groups.components.GroupImportDialog.existingGroup") : msg("groups.components.GroupImportDialog.newGroup")}
                          </Pill>
                          {g.sizeWarning && sizes && (
                            <Pill tone="warning">
                              {g.sizeWarning === "BELOW_MIN"
                                ? msg("groups.components.GroupImportDialog.belowMin", { min: String(sizes.minSize) })
                                : msg("groups.components.GroupImportDialog.aboveMax", { max: String(sizes.maxSize) })}
                            </Pill>
                          )}
                        </Td>
                        <Td className="align-top text-body">
                          <ul className="flex flex-col gap-0.5">
                            {g.memberIds.map((id) => {
                              const proposal = g.inProposal.find((p) => p.accountId === id);
                              const added = g.added.find((a) => a.accountId === id);
                              // Nhóm mới thì ai cũng là người mới, chỉ ghi chú người chuyển từ nhóm khác.
                              const note = added?.fromGroup
                                ? msg("groups.components.GroupImportDialog.movedFrom", { name: added.fromGroup })
                                : added && g.id ? msg("groups.components.GroupImportDialog.addedToGroup") : null;
                              return (
                                <li key={id} className="flex flex-wrap items-center gap-1.5">
                                  <span>{formatStudentLabel(findPerson(id) ?? { name: null, email: null })}</span>
                                  {id === leaderId && <Pill tone="warning">{msg("groups.components.GroupImportDialog.leader")}</Pill>}
                                  {note && <span className="text-xs text-muted">{note}</span>}
                                  {proposal && (
                                    <span className="text-xs text-muted">
                                      {msg("groups.components.GroupImportDialog.inProposal", { name: proposal.proposalName })}
                                    </span>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </Td>
                        <Td className="align-top">
                          <Select aria-label={msg("groups.components.GroupImportDialog.leaderOf", { name: g.name })}
                            invalid={!leaderId} value={leaderId ?? ""} disabled={busy}
                            onChange={(event) => setLeaders((current) => ({ ...current, [g.key]: event.target.value }))}>
                            <option value="" disabled>{msg("groups.components.GroupImportDialog.chooseLeader")}</option>
                            {g.memberIds.map((id) => <option key={id} value={id}>{formatPersonLabel(findPerson(id))}</option>)}
                          </Select>
                          {!leaderId && (
                            <p className="mt-1 text-xs text-danger">
                              {g.leaderCount > 1
                                ? msg("groups.components.GroupImportDialog.multipleLeaders")
                                : g.id
                                  ? msg("groups.components.GroupImportDialog.leaderMovedOut")
                                  : msg("groups.components.GroupImportDialog.noLeader")}
                            </p>
                          )}
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableFrame>
            </div>
          )}
          {changedGroups.some((g) => g.inProposal.length > 0) && (
            <p className="text-xs text-muted">{msg("groups.components.GroupImportDialog.proposalNote")}</p>
          )}
        </div>
      )}
    </Dialog>
  );
}
