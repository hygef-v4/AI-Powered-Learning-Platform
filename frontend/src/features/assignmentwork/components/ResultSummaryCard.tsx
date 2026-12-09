"use client";

import { useEffect, useState } from "react";
import type { DocumentPart } from "@/shared/document";
import { ButtonLink, Section } from "@/shared/ui";
import { workApi } from "../api";
import type { Feedback } from "../model/types";
import { calculateAdjustment, formatPoints, groupResultByPart, useAttemptResult, type ResultPart } from "../model/attemptResult";
import { PublishedAdjustment } from "./PublishedFeedback";
import type { AttemptResultItem } from "../slots";
import { msg } from "@/i18n/msg";

/**
 * Thẻ Kết quả trên Assignment Detail: chỉ điểm tổng và điểm từng bài (nhánh con trực tiếp của gốc tài liệu); nhận xét chi
 * tiết mở trên bài nộp đã được chấm, kể cả khi có bản đang sửa mới hơn.
 */
/** Các phần của lượt làm, để gom điểm theo bài như trong tài liệu. */
function useAttemptParts(attemptId: string | null) {
  const [parts, setParts] = useState<{ attemptId: string; parts: DocumentPart[] } | null>(null);
  useEffect(() => {
    if (!attemptId) return;
    const controller = new AbortController();
    workApi.attempt(attemptId, controller.signal).then(
      (attempt) => { if (!controller.signal.aborted) setParts({ attemptId, parts: attempt.parts }); },
      () => {},
    );
    return () => controller.abort();
  }, [attemptId]);
  return parts?.attemptId === attemptId ? parts.parts : undefined;
}

export function ResultSummaryCard({ attemptId, detailsHref }: { attemptId: string; detailsHref: string }) {
  const { result, failed, loading } = useAttemptResult(attemptId);
  const parts = useAttemptParts(attemptId);
  const groups = result ? groupResultByPart(result.items, parts) : [];

  return (
    <Section title={msg("assignmentwork.components.ResultSummaryCard.result")}>
      {failed ? <p role="alert" className="text-[13px] text-danger">{msg("assignmentwork.components.ResultSummaryCard.couldNotLoadTheResult")}</p>
        : loading ? <p role="status" className="text-[13px] text-muted">{msg("assignmentwork.components.ResultSummaryCard.loadingResult")}</p>
        : result?.score == null ? <p className="text-[13px] text-muted">{msg("assignmentwork.components.ResultSummaryCard.noPublishedGradeYet")}</p>
        : <ResultScores score={result.score} maxScore={result.maxScore} groups={groups}
          adjustment={calculateAdjustment(result.score, result.items, result.memberOverride)} detailsHref={detailsHref} />}
    </Section>
  );
}

/**
 * Thẻ Kết quả của bài Luyện tập (yêu cầu 2026-11-30): cùng kiểu thẻ Kết quả của bài có chấm, điểm lấy từ góp ý AI gần nhất
 * có điểm của lượt; mỗi phần một dòng điểm, gom theo bài như bài có chấm.
 */
export function PracticeResultCard({ attemptId, detailsHref }: { attemptId: string; detailsHref: string }) {
  const [state, setState] = useState<{ attemptId: string; feedback: Feedback | null; failed: boolean } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    workApi.feedback(attemptId, controller.signal).then(
      (list) => {
        if (controller.signal.aborted) return;
        const scored = list.filter((f) => f.status === "READY" && f.feedback?.score != null && f.feedback?.maxScore != null)
          .sort((a, b) => (b.completedAt ?? b.createdAt).localeCompare(a.completedAt ?? a.createdAt));
        setState({ attemptId, feedback: scored[0] ?? null, failed: false });
      },
      () => { if (!controller.signal.aborted) setState({ attemptId, feedback: null, failed: true }); },
    );
    return () => controller.abort();
  }, [attemptId]);
  const parts = useAttemptParts(attemptId);
  const current = state?.attemptId === attemptId ? state : null;
  const body = current?.feedback?.feedback;
  const items: AttemptResultItem[] = (body?.parts ?? []).filter((part) => part.score != null && part.maxScore != null)
    .map((part) => ({ rubricId: part.partId, partId: part.partId, criterionTitle: "", itemText: "", awarded: Number(part.score),
      max: Number(part.maxScore), evidence: null, reason: null, suggestion: null }));

  return (
    <Section title={msg("assignmentwork.components.ResultSummaryCard.result")}>
      {current?.failed ? <p role="alert" className="text-[13px] text-danger">{msg("assignmentwork.components.ResultSummaryCard.couldNotLoadTheResult")}</p>
        : !current ? <p role="status" className="text-[13px] text-muted">{msg("assignmentwork.components.ResultSummaryCard.loadingResult")}</p>
        : body?.score == null ? <p className="text-[13px] text-muted">{msg("assignmentwork.components.ResultSummaryCard.noPublishedGradeYet")}</p>
        : <ResultScores score={body.score} maxScore={body.maxScore ?? null} groups={groupResultByPart(items, parts)} detailsHref={detailsHref} />}
    </Section>
  );
}

function ResultScores({ score, maxScore, groups, adjustment = 0, detailsHref }: {
  score: number | string;
  maxScore: number | string | null;
  groups: ResultPart[];
  adjustment?: number;
  detailsHref: string;
}) {
  return (
          <div className="flex flex-col gap-4" data-testid="result-scores">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-stretch">
              <div className="flex shrink-0 flex-col justify-center rounded-xl bg-shell px-6 py-4 text-center">
                <span className="text-xs text-muted">{msg("assignmentwork.components.ResultSummaryCard.totalPoints")}</span>
                <span className="mt-1 font-display text-[34px] leading-none tracking-[-0.02em] text-ink tabular-nums">{formatPoints(score)}</span>
                <span className="mt-1 text-xs text-muted tabular-nums">/ {formatPoints(maxScore)}</span>
              </div>
              {groups.length > 0 && (
                <ul className="flex min-w-0 flex-1 flex-col">
                  {groups.map((group) => (
                    <li key={group.key} className="flex items-center justify-between gap-4 border-b border-line py-2.5 last:border-b-0">
                      <span className="min-w-0 truncate text-[13.5px] text-ink">{group.title}</span>
                      <span className="shrink-0 text-[13.5px] tabular-nums">
                        <span className="font-semibold text-ink">{formatPoints(group.awarded)}</span>
                        <span className="text-muted"> / {formatPoints(group.max)}</span>
                      </span>
                    </li>
                  ))}
                  {adjustment !== 0 && <li className="flex items-center justify-between gap-4 py-2.5 text-[13.5px]"><PublishedAdjustment value={adjustment} /></li>}
                </ul>
              )}
            </div>
            <ButtonLink href={detailsHref} className="self-start">{msg("assignmentwork.components.ResultSummaryCard.viewGradingDetails")}</ButtonLink>
          </div>
  );
}
