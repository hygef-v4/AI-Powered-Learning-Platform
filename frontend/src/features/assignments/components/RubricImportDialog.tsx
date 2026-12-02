"use client";

import { useId, useRef, useState } from "react";
import { sumRubricTotal, type RubricCriterion } from "@/shared/document";
import { Alert, Button, Dialog, Icon, IconButton, cx, matchesAccept } from "@/shared/ui";
import { msg } from "@/i18n/msg";
import { assignmentsApi } from "../api";
import { describeError, readProblemCode } from "../model/format";
import type { RubricImport, RubricImportWarning } from "../model/types";

/** Một thẻ rubric trên trang soạn: tên như trên thẻ, mục chấm đang có, đã khóa (đã phát hành) thì không nhập đè. */
export type RubricImportTarget = { partId: string; title: string; criteria: RubricCriterion[]; locked: boolean };

const MAX_BYTES = 20 * 1024 * 1024;
const ACCEPT = ".docx";

const formatPoints = (value: number) => String(Math.round(value * 100) / 100);
const countItems = (criteria: RubricCriterion[]) => criteria.reduce((sum, c) => sum + c.items.length, 0);
const formatSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const hasFiles = (types: readonly string[] | DOMStringList) => Array.from(types).includes("Files");

export function describeRubricImportWarning(warning: RubricImportWarning): string {
  const params = { section: warning.section ?? "", row: String(warning.row ?? ""), value: warning.value ?? "" };
  switch (warning.code) {
    case "UNMATCHED_SECTION": return msg("assignments.components.RubricImportDialog.warnUnmatched", params);
    case "DUPLICATE_SECTION": return msg("assignments.components.RubricImportDialog.warnDuplicate", params);
    case "MISSING_POINTS": return msg("assignments.components.RubricImportDialog.warnMissingPoints", params);
    case "INVALID_POINTS": return msg("assignments.components.RubricImportDialog.warnInvalidPoints", params);
    case "MISSING_TEXT": return msg("assignments.components.RubricImportDialog.warnMissingText", params);
    default: return msg("assignments.components.RubricImportDialog.warnNoSections");
  }
}

/**
 * Nhập rubric từ tệp DOCX theo mẫu "Tải rubric" (yêu cầu 2026-11-29), cùng kiểu popup Nhập DOCX: kéo thả hoặc bấm chọn tệp,
 * thẻ tệp, số liệu, danh sách phần khớp với đề. Đọc tệp thì lưu bản đang sửa trước, máy chủ ghép từng bảng với phần theo tiêu
 * đề; Nhập thì thay rubric các phần đó trên trang (tự lưu như sửa tay). Phần đã khóa và phần không có trong tệp giữ nguyên.
 */
export function RubricImportDialog({ assignmentId, targets, prepare, onApply, onClose }: {
  assignmentId: string;
  targets: RubricImportTarget[];
  prepare: () => Promise<unknown>;
  onApply: (parts: { partId: string; criteria: RubricCriterion[] }[]) => void;
  onClose: () => void;
}) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<RubricImport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const depth = useRef(0);

  async function readFile(next: File) {
    setFile(next);
    setResult(null);
    setError(null);
    if (!matchesAccept(next, ACCEPT)) {
      setError(msg("shared.document.DocxImportDialog.onlyDocxFiles"));
      return;
    }
    if (next.size > MAX_BYTES) {
      setError(msg("shared.document.DocxImportDialog.docxFilesCanBeAt"));
      return;
    }
    setBusy(true);
    try {
      await prepare();
      setResult(await assignmentsApi.importRubric(assignmentId, next));
    } catch (cause) {
      setError(readProblemCode(cause) === "DOCX_INVALID"
        ? msg("assignments.components.RubricImportDialog.invalidDocx")
        : describeError(cause));
    } finally {
      setBusy(false);
    }
  }

  const byPart = new Map((result?.parts ?? []).map((part) => [part.partId, part]));
  const rows = targets.filter((target) => byPart.has(target.partId));
  const applicable = rows.filter((target) => !target.locked);
  const incoming = applicable.flatMap((target) => byPart.get(target.partId)!.criteria);

  const apply = () => {
    onApply(applicable.map((target) => ({ partId: target.partId, criteria: byPart.get(target.partId)!.criteria })));
  };

  const fileInput = (
    <input ref={input} id={inputId} type="file" accept={ACCEPT} className="sr-only" data-testid="rubric-import-input" disabled={busy}
      aria-label={msg("shared.document.DocxImportDialog.chooseFile")}
      onChange={(event) => { const next = event.target.files?.[0]; if (next) void readFile(next); event.target.value = ""; }} />
  );

  return (
    <Dialog open size="lg" icon="upload_file" title={msg("assignments.components.RubricImportDialog.title")} onClose={onClose} dismissible={!busy}
      footer={
        <Button variant="primary" icon="upload_file" disabled={busy || !result || applicable.length === 0} onClick={apply}
          data-testid="rubric-import-apply">{msg("shared.document.DocxImportDialog.import")}</Button>
      }>
      <div className="flex flex-col gap-4"
        onDragEnter={(event) => { if (busy || !hasFiles(event.dataTransfer.types)) return; event.preventDefault(); depth.current += 1; setOver(true); }}
        onDragOver={(event) => { if (busy || !hasFiles(event.dataTransfer.types)) return; event.preventDefault(); event.dataTransfer.dropEffect = "copy"; }}
        onDragLeave={() => { depth.current = Math.max(0, depth.current - 1); if (depth.current === 0) setOver(false); }}
        onDrop={(event) => {
          if (busy || !hasFiles(event.dataTransfer.types)) return;
          event.preventDefault();
          depth.current = 0;
          setOver(false);
          const next = event.dataTransfer.files[0];
          if (next) void readFile(next);
        }}>
        {error && <Alert tone="danger" role="alert">{error}</Alert>}

        {!file ? (
          // Chưa có tệp: một vùng lớn để kéo tệp vào hoặc bấm để chọn, như Nhập DOCX.
          <label htmlFor={inputId} data-testid="rubric-import-drop"
            className={cx("flex cursor-pointer flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors duration-200",
              over ? "border-primary bg-primary-soft" : "border-line-strong bg-sunken/60 hover:border-primary hover:bg-primary-soft/60")}>
            <span className={cx("flex size-14 items-center justify-center rounded-2xl bg-surface text-primary-ink shadow-[var(--shadow-lift)] transition-transform duration-200",
              over && "-translate-y-1 scale-105")}>
              <Icon name="upload_file" size={28} />
            </span>
            <span className="flex flex-col gap-1">
              <span className="text-[15px] font-semibold text-ink">
                {over ? msg("shared.document.DocxImportDialog.dropToRead") : msg("shared.document.DocxImportDialog.dragADocxFileHere")}
              </span>
              <span className="text-[13px] text-muted">
                {msg("shared.document.DocxImportDialog.or")}{" "}
                <span className="font-semibold text-primary-ink underline-offset-2 hover:underline">{msg("shared.document.DocxImportDialog.chooseFromComputer")}</span>
              </span>
            </span>
            <span className="max-w-md text-xs text-muted">{msg("assignments.components.RubricImportDialog.intro")}</span>
            {fileInput}
          </label>
        ) : (
          // Đã có tệp: thẻ tệp; kéo tệp khác vào cả hộp thoại hoặc bấm Chọn tệp khác để đọc lại.
          <div className={cx("flex items-center gap-3 rounded-xl border px-4 py-3 transition-colors",
            over ? "border-primary border-dashed bg-primary-soft" : "border-line bg-surface")} data-testid="rubric-import-file-card">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-ink">
              <Icon name="description" size={20} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[13.5px] font-semibold text-ink" title={file.name}>{file.name}</span>
              <span className="text-xs text-muted" role={busy && !result ? "status" : undefined}>
                {busy && !result ? msg("shared.document.DocxImportDialog.readingFile") : formatSize(file.size)}
              </span>
            </span>
            <Button size="sm" disabled={busy} onClick={() => input.current?.click()}>{msg("shared.document.DocxImportDialog.chooseAnotherFile")}</Button>
            <IconButton icon="close" size={30} label={msg("shared.document.DocxImportDialog.removeFile")} disabled={busy}
              onClick={() => { setFile(null); setResult(null); setError(null); }} />
            {fileInput}
          </div>
        )}

        {result && (
          <div className="flex flex-col gap-3" data-testid="rubric-import-preview">
            <dl className="grid grid-cols-3 gap-2">
              {[
                { label: msg("assignments.components.RubricImportDialog.partsLabel"), value: String(applicable.length) },
                { label: msg("assignments.components.RubricImportDialog.itemsLabel"), value: String(countItems(incoming)) },
                { label: msg("assignments.components.RubricImportDialog.pointsLabel"), value: formatPoints(sumRubricTotal(incoming)) },
              ].map((stat) => (
                <div key={stat.label} className="flex flex-col gap-0.5 rounded-lg bg-sunken px-3 py-2">
                  <dt className="text-xs text-muted">{stat.label}</dt>
                  <dd className="font-display text-lg leading-tight font-bold text-ink tabular-nums">{stat.value}</dd>
                </div>
              ))}
            </dl>
            {rows.length === 0 ? (
              <p className="text-[13px] text-muted">{msg("assignments.components.RubricImportDialog.nothingMatched")}</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                <p className="text-xs font-semibold text-muted">{msg("shared.document.DocxImportDialog.section")} ({rows.length})</p>
                <ol className="flex max-h-56 flex-col overflow-y-auto rounded-xl border border-line">
                  {rows.map((target, index) => (
                    <li key={target.partId} data-testid={`rubric-import-row-${target.partId}`}
                      className="flex items-center gap-3 border-b border-line px-3 py-2 text-[13px] last:border-b-0">
                      <span className="w-6 shrink-0 text-right text-xs text-muted tabular-nums">{index + 1}</span>
                      <span className="min-w-0 flex-1 truncate text-ink" title={target.title}>{target.title}</span>
                      <span className="shrink-0 text-xs text-muted tabular-nums">
                        {target.locked
                          ? msg("assignments.components.RubricImportDialog.locked")
                          : <>{describeCount(target.criteria)} → <span className="font-semibold text-ink">{describeCount(byPart.get(target.partId)!.criteria)}</span></>}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {result.warnings.map((warning, index) => <Alert key={index} tone="warning">{describeRubricImportWarning(warning)}</Alert>)}
            <p className="text-xs text-muted">{msg("assignments.components.RubricImportDialog.replaceNote")}</p>
          </div>
        )}
      </div>
    </Dialog>
  );
}

function describeCount(criteria: RubricCriterion[]): string {
  const items = countItems(criteria);
  return items === 0
    ? msg("assignments.components.RubricImportDialog.empty")
    : msg("assignments.components.RubricImportDialog.itemsAndPoints", { items: String(items), points: formatPoints(sumRubricTotal(criteria)) });
}
