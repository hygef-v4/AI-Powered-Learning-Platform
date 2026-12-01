"use client";
import Link from "next/link";
import { BackLink } from "@/shared/navigation/BackLink";
import { useUrlState } from "@/shared/navigation/useUrlState";
import { useCallback, useState } from "react";
import { gradingApi } from "../api";
import { useResource } from "../hooks/useResource";
import { formatPoints, GRADE_STATUS_LABELS } from "../model/types";
import { Pagination } from "@/shared/ui/Pagination";
import { BatchActionDialog } from "../components/BatchActionDialog";
import { buildGradeActionItems } from "../model/gradeActions";
import { formatDateTime } from "@/shared/dateTime";
import { Alert, Button, EmptyState, Icon, Pill, Select, type Tone } from "@/shared/ui";
import { useSubmissionContext } from "../hooks/useSubmissionContext";
import { buildEvaluationHref } from "../model/navigation";
import { PersonSubline } from "@/shared/ui/PersonSubline";
import { msg } from "@/i18n/msg";
import { describeGradingReadOnlyReason } from "../model/format";

const STATUS_TONES: Record<string, Tone> = {
  PENDING: "warning",
  DRAFT: "info",
  FINALIZED: "primary",
  PUBLISHED: "success",
  SUPERSEDED: "neutral",
  NOT_SUBMITTED: "neutral",
  IN_PROGRESS: "neutral",
};

// Hiện nút chấm mới, chấm tiếp hoặc xem dựa trên trạng thái hàng.
function describeRowAction(status: string): string {
  if (status === "PENDING") return msg("grading.pages.SubmissionDetailPage.grade");
  if (status === "DRAFT") return msg("grading.pages.SubmissionDetailPage.continueGrading");
  if (status === "FINALIZED" || status === "PUBLISHED" || status === "SUPERSEDED") return msg("grading.pages.SubmissionDetailPage.viewGrade");
  return msg("grading.pages.SubmissionDetailPage.gradeView");
}

const CELL = "border-b border-line px-3 py-3 align-middle first:pl-1 last:pr-1";
const HEAD = "border-b border-line px-3 pb-2.5 text-left text-xs font-semibold tracking-[.08em] whitespace-nowrap text-muted uppercase first:pl-1 last:pr-1";

/** Bài nộp của một bài tập: số liệu nhanh, lọc, chọn nhiều để công bố/AI, bảng dạng tài liệu. */
export function SubmissionDetailPage({
  classId,
  assignmentId,
}: {
  classId: string;
  assignmentId: string;
}) {
  const context = useSubmissionContext(classId, assignmentId);
  const [filter, setFilter] = useUrlState<string>("status", "ALL", ["ALL", "PENDING", "DRAFT", "FINALIZED", "PUBLISHED", "IN_PROGRESS", "NOT_SUBMITTED"]);
  const [late, setLate] = useUrlState<string>("late", "", ["", "false", "true"]);
  const [pageValue, setPageValue] = useUrlState<string>("page", "1", undefined, "replace");
  const page = /^[1-9]\d{0,4}$/.test(pageValue) ? Number(pageValue) : 1;
  // Lưu chỉ số trang mới vào URL để giữ bộ lọc của danh sách bài nộp.
  const setPage = (next: number) => setPageValue(String(next));
  const [selected, setSelected] = useState<string[]>([]);
  const [action, setAction] = useState<"ai" | "publish" | null>(null);
  // Tải trang bài nộp của lớp và bài theo bộ lọc hiện tại.
  const load = useCallback(
    () => gradingApi.listSubmissions(classId, assignmentId, filter, page, late),
    [classId, assignmentId, filter, page, late],
  );
  const resource = useResource(load);
  const data = resource.value;
  const readOnly = data?.editable === false;
  const selectedRows = data?.rows.filter((row) => row.evaluationId && selected.includes(row.evaluationId)) ?? [];
  const selectable = readOnly ? [] : data?.rows.filter((r) => r.evaluationId) ?? [];
  return (
    <main className="flex min-w-0 flex-col gap-6">
      <header className="flex flex-col gap-2.5">
        <BackLink className="inline-flex w-fit items-center gap-1.5 text-[12.5px] font-semibold text-muted transition-colors hover:text-ink" href={`/teaching/classes/${classId}`}>
          <Icon name="arrow_back" size={14} />{msg("grading.pages.SubmissionDetailPage.backToClass")}</BackLink>
        <h1 className="font-display text-[28px] leading-[1.1] tracking-[-0.025em] break-words text-ink [overflow-wrap:anywhere] sm:text-[32px]">
          {context.value ? msg("grading.pages.SubmissionDetailPage.submissions", { value: String(context.value.title.trim() || msg("grading.pages.SubmissionDetailPage.untitledAssignment")) }) : msg("grading.pages.SubmissionDetailPage.submissions2")}
        </h1>
        {context.value ? (
          <p className="text-[13.5px] break-words text-muted [overflow-wrap:anywhere]">
            {context.value.ownerName.trim() ? msg("grading.pages.SubmissionDetailPage.class", { ownerName: String(context.value.ownerName) }) : msg("grading.pages.SubmissionDetailPage.noClassInformationYet")}
          </p>
        ) : context.error ? (
          <div role="alert" className="flex items-center gap-3 text-[13.5px] text-muted">
            <p>{context.error}</p>
            <button
              type="button"
              className="font-semibold text-primary-ink"
              data-testid="submissions-context-retry"
              aria-label={msg("grading.pages.SubmissionDetailPage.tryReloadingTheAssignmentClass")}
              onClick={() => void context.refresh()}
            >
              {msg("grading.pages.SubmissionDetailPage.retry")}</button>
          </div>
        ) : (
          <p role="status" className="text-[13.5px] text-muted">{msg("grading.pages.SubmissionDetailPage.loadingAssignmentClassInformation")}</p>
        )}
      </header>
      {resource.error && (
        <Alert tone="danger" role="alert" action={<Button size="sm" onClick={() => void resource.refresh().catch(() => {})}>{msg("grading.pages.SubmissionDetailPage.retry")}</Button>}>
          {resource.error}
        </Alert>
      )}
      {!data && !resource.error && <p role="status" className="text-sm text-muted">{msg("grading.pages.SubmissionDetailPage.loadingSubmissions")}</p>}
      {readOnly && <Alert tone="info">{describeGradingReadOnlyReason(data?.readOnlyReason)}</Alert>}
      {data && (
        <>
          <div className="flex flex-wrap gap-x-10 gap-y-4 border-b border-line pb-5">
            {[
              ["submitted", msg("grading.pages.SubmissionDetailPage.submitted")],
              ["inProgress", msg("grading.pages.SubmissionDetailPage.inProgress")],
              ["notSubmitted", msg("grading.pages.SubmissionDetailPage.notSubmitted")],
              ["late", msg("grading.pages.SubmissionDetailPage.submittedLate")],
            ].map(([key, label]) => (
              <section key={key} className="flex flex-col gap-1">
                <strong className="font-display text-[28px] leading-none text-ink tabular-nums">{data.summary[key!] ?? 0}</strong>
                <p className="text-xs font-semibold tracking-[.08em] text-muted uppercase">{label}</p>
              </section>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label={msg("grading.pages.SubmissionDetailPage.status")}
              data-testid="submissions-status-filter"
              wrapperClassName="w-48"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPage(1);
                setSelected([]);
              }}
            >
              <option value="ALL">{msg("grading.pages.SubmissionDetailPage.allStatuses")}</option>
              {["PENDING", "DRAFT", "FINALIZED", "PUBLISHED", "IN_PROGRESS", "NOT_SUBMITTED"].map((s) => (
                <option key={s} value={s}>
                  {GRADE_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
            <Select
              aria-label={msg("grading.pages.SubmissionDetailPage.submission")}
              data-testid="submissions-late-filter"
              wrapperClassName="w-40"
              value={late}
              onChange={(e) => {
                setLate(e.target.value);
                setPage(1);
                setSelected([]);
              }}
            >
              <option value="">{msg("grading.pages.SubmissionDetailPage.onTimeAndLate")}</option>
              <option value="false">{msg("grading.pages.SubmissionDetailPage.onTime")}</option>
              <option value="true">{msg("grading.pages.SubmissionDetailPage.submittedLate")}</option>
            </Select>
            {selectedRows.length > 0 && (
              <div className="ml-auto flex animate-pop flex-wrap items-center gap-2 rounded-lg bg-primary-soft py-1 pr-1 pl-3">
                <span className="text-[13px] font-semibold text-ink">{msg("grading.pages.SubmissionDetailPage.selected")}{selectedRows.length} {msg("grading.pages.SubmissionDetailPage.submissions3")}</span>
                {(["ai", "publish"] as const).map((a) => (
                  <Button key={a} size="sm" variant={a === "publish" ? "primary" : "secondary"}
                    disabled={readOnly || !buildGradeActionItems(selectedRows, a).length} onClick={() => setAction(a)}>
                    {a === "ai" ? msg("grading.pages.SubmissionDetailPage.aiProposal") : msg("grading.pages.SubmissionDetailPage.publishGrades")}
                  </Button>
                ))}
                <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
                  {msg("grading.pages.SubmissionDetailPage.deselect")}</Button>
              </div>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] table-fixed border-collapse text-left text-[13.5px] [&_tbody_tr:last-child>td]:border-b-0">
              <colgroup><col className="w-[44px]" /><col /><col className="w-[150px]" /><col className="w-[70px]" /><col className="w-[150px]" /><col className="w-[100px]" /><col className="w-[120px]" /></colgroup><thead>
                <tr>
                  <th className={HEAD}>
                    <input
                      aria-label={msg("grading.pages.SubmissionDetailPage.selectAllSubmissionsOnThe")}
                      type="checkbox"
                      disabled={readOnly || !selectable.length}
                      className="accent-[var(--c-primary)]"
                      checked={selectable.length > 0 && selectable.every((r) => selected.includes(r.evaluationId!))}
                      onChange={(e) => setSelected(e.target.checked ? selectable.map((r) => r.evaluationId!) : [])}
                    />
                  </th>
                  {[msg("grading.pages.SubmissionDetailPage.studentGroup"), msg("grading.pages.SubmissionDetailPage.submittedAt"), msg("grading.pages.SubmissionDetailPage.status"), msg("grading.pages.SubmissionDetailPage.score"), ""].map((s, i) => (
                    <th key={i} className={HEAD}>
                      {s}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.student.accountId} className="transition-colors duration-200 hover:bg-surface">
                    <td className={CELL}>
                      <input
                        aria-label={msg("grading.pages.SubmissionDetailPage.select", { name: String(r.student.name) })}
                        disabled={readOnly || !r.evaluationId}
                        type="checkbox"
                        className="accent-[var(--c-primary)]"
                        checked={!!r.evaluationId && selected.includes(r.evaluationId)}
                        onChange={(e) =>
                          setSelected(
                            e.target.checked
                              ? [...selected, r.evaluationId!]
                              : selected.filter((id) => id !== r.evaluationId),
                          )
                        }
                      />
                    </td>
                    <td className={CELL}>
                      <strong className="font-semibold break-words text-ink">{r.student.name}</strong>
                      <PersonSubline className="font-mono" studentCode={r.student.studentCode} email={r.student.email} />
                    </td>
                    <td className={`${CELL} font-mono text-xs whitespace-nowrap text-body`}>
                      {formatDateTime(r.submittedAt)}
                      {r.late && <span className="ml-2 font-sans font-semibold text-danger">{msg("grading.pages.SubmissionDetailPage.late")}</span>}
                    </td>
                    <td className={CELL}>
                      <Pill tone={STATUS_TONES[r.status] ?? "neutral"}>{GRADE_STATUS_LABELS[r.status] ?? r.status}</Pill>
                    </td>
                    <td className={`${CELL} font-semibold whitespace-nowrap tabular-nums`}>{formatPoints(r.score, r.maxScore)}</td>
                    <td className={`${CELL} text-right whitespace-nowrap`}>
                      {r.evaluationId ? (
                        <Link
                          className="inline-flex items-center gap-1 font-semibold text-primary-ink transition-colors hover:text-ink"
                          href={buildEvaluationHref(r.evaluationId!, { status: filter, late })}
                        >
                          {readOnly ? msg("grading.pages.SubmissionDetailPage.viewWork") : describeRowAction(r.status)}
                          <Icon name="chevron_right" size={13} />
                        </Link>
                      ) : r.submittedAt ? (
                        <span className="text-xs text-muted">{msg("grading.pages.SubmissionDetailPage.assessmentNotReady")}</span>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.rows.length && <EmptyState title={msg("grading.pages.SubmissionDetailPage.noMatchingSubmissions")} />}
          </div>
          <Pagination
            page={page - 1}
            pageSize={20}
            total={data.total}
            onPageChange={(n) => {
              setPage(n + 1);
              setSelected([]);
            }}
          />
        </>
      )}
      {action && !readOnly && (
        <BatchActionDialog
          action={action}
          items={buildGradeActionItems(selectedRows, action)}
          onClose={() => setAction(null)}
          onDone={() => void resource.refresh().catch(() => {})}
        />
      )}
    </main>
  );
}
