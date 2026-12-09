"use client";

import { useEffect, useState } from "react";
import type { DocumentPart } from "@/shared/document";
import { attemptResultSources, type AttemptResult, type AttemptResultItem } from "../slots";
import { msg } from "@/i18n/msg";

/** Kết quả đã công bố của một lượt, lấy từ nguồn U09 đăng ký; chưa có nguồn hay chưa chọn lượt thì không tải. */
export function useAttemptResult(attemptId: string | null) {
  const [state, setState] = useState<{ attemptId: string | null; result: AttemptResult | null; failed: boolean }>({ attemptId: null, result: null, failed: false });
  useEffect(() => {
    const source = attemptResultSources.entries()[0];
    if (!attemptId || !source) return;
    let active = true;
    source.load(attemptId).then(
      (result) => { if (active) setState({ attemptId, result, failed: false }); },
      () => { if (active) setState({ attemptId, result: null, failed: true }); },
    );
    return () => { active = false; };
  }, [attemptId]);
  const current = state.attemptId === attemptId;
  return { result: current ? state.result : null, failed: current && state.failed, loading: !!attemptId && !current };
}

export type ResultPart = { key: string; title: string; awarded: number; max: number; items: AttemptResultItem[] };

/**
 * Điểm theo từng bài: gom các mục rubric về nhánh con trực tiếp của gốc tài liệu (heading cấp cao nhất của phần), giữ thứ tự
 * các bài trong tài liệu. Không có danh sách phần thì mỗi phần của rubric là một bài.
 */
export function groupResultByPart(items: AttemptResultItem[], parts: DocumentPart[] | undefined): ResultPart[] {
  const partOf = new Map((parts ?? []).map((part) => [part.partId, part]));
  const order = new Map<string, number>();
  (parts ?? []).forEach((part, index) => {
    const key = part.ancestorHeadingIds[0] ?? part.partId;
    if (!order.has(key)) order.set(key, index);
  });
  const groups = new Map<string, ResultPart>();
  for (const item of items) {
    const part = partOf.get(item.partId);
    const key = part ? part.ancestorHeadingIds[0] ?? part.partId : item.partId;
    const title = part ? part.title.split(" › ")[0]! : item.criterionTitle || msg("assignmentwork.model.attemptResult.assignment");
    const group = groups.get(key) ?? { key, title, awarded: 0, max: 0, items: [] };
    group.awarded += item.awarded;
    group.max += item.max;
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => (order.get(a.key) ?? Infinity) - (order.get(b.key) ?? Infinity));
}

/**
 * Điểm cộng/trừ của giảng viên: phần chênh giữa điểm cuối và tổng điểm rubric (BR-U09-21). Không có mục rubric, hoặc điểm
 * thành viên được chấm riêng (đã có câu báo riêng), thì không có dòng này.
 */
export function calculateAdjustment(score: number | string | null, items: { awarded: number }[], memberOverride = false) {
  if (score == null || items.length === 0 || memberOverride) return 0;
  const rubricCents = items.reduce((sum, item) => sum + Math.round(item.awarded * 100), 0);
  return (Math.round(Number(score) * 100) - rubricCents) / 100;
}

/** Điểm cộng/trừ luôn kèm dấu: 1 → +1, -1 → -1. */
export function formatAdjustment(value: number) {
  return `${value > 0 ? "+" : ""}${formatPoints(value)}`;
}

/** Điểm làm tròn 2 chữ số, bỏ số 0 thừa ở cuối: 7.50 → 7.5, 10.00 → 10. */
export function formatPoints(value: number | string | null | undefined) {
  return value == null ? "—" : String(Number(Number(value).toFixed(2)));
}
