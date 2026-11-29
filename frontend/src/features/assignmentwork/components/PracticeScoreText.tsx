import { msg } from "@/i18n/msg";
import type { PracticeScore } from "../model/types";

const formatPoints = (value: number | string) => String(Number(Number(value).toFixed(2)));

/**
 * Điểm AI ước tính của bài Luyện tập (yêu cầu 2026-11-30): "8.5/10" kèm chữ "ước tính", không phải điểm chính thức.
 * Chưa có góp ý có điểm thì là gạch ngang.
 */
export function PracticeScoreText({ score }: { score: PracticeScore | null | undefined }) {
  if (!score) return <span className="text-muted">—</span>;
  return (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap" title={msg("assignmentwork.components.PracticeScoreText.hint")}
      data-testid="practice-score">
      <span className="font-semibold text-ink tabular-nums">{formatPoints(score.score)}/{formatPoints(score.maxScore)}</span>
      <span className="text-xs text-muted">{msg("assignmentwork.components.PracticeScoreText.estimated")}</span>
    </span>
  );
}
