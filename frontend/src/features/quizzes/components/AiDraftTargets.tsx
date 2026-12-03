"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Pill, Section, useConfirmDialog } from "@/shared/ui";
import {
  acceptBankDraft, acceptQuizDraft, discardBankDraft, discardQuizDraft, getBankDraft, getBankDrafts, getQuizDraft, getQuizDrafts,
  getQuizMaterials, getSubjectMaterials, requestBankDraft, requestQuizDraft,
} from "../api";
import { AiDraftDialog, type DraftTargetApi } from "./AiDrafts";
import { describeError, describeFailure, formatDateTime } from "../model/labels";
import type { AiDraft, AiDraftStatus, QuizDetail } from "../model/types";
import { msg } from "@/i18n/msg";

const STATUS_LABELS: Record<AiDraftStatus, string> = {
  PENDING: msg("quizzes.components.AiDraftTargets.theAiIsWriting"), READY: msg("quizzes.components.AiDraftTargets.awaitingAcceptance"), ACCEPTED: msg("quizzes.components.AiDraftTargets.accepted"), DISCARDED: msg("quizzes.components.AiDraftTargets.discarded"), FAILED: msg("quizzes.components.AiDraftTargets.error"),
};
const STATUS_TONES = { PENDING: "info", READY: "warning", ACCEPTED: "success", DISCARDED: "neutral", FAILED: "danger" } as const;

/** Popup AI của Question List (F4): câu chấp nhận vào ngân hàng ở trạng thái Nháp, không tự kích hoạt. */
export function QuestionAiDraftDialog({ subjectId, onClose, onAccepted }: {
  subjectId: string;
  onClose: () => void;
  onAccepted: (count: number) => void;
}) {
  const api = useMemo<DraftTargetApi>(() => ({
    title: msg("quizzes.components.AiDraftTargets.draftWithAi"),
    taskLabel: msg("quizzes.components.AiDraftTargets.generateQuestionsSubjectQuestionBank"),
    acceptNote: msg("quizzes.components.AiDraftTargets.acceptedQuestionsEnterTheBank"),
    loadMaterials: (signal) => getSubjectMaterials(subjectId, signal),
    list: (signal) => getBankDrafts(subjectId, signal),
    request: (input) => requestBankDraft(subjectId, input),
    get: (draftId) => getBankDraft(subjectId, draftId),
    accept: async (draftId, questions) => {
      await acceptBankDraft(subjectId, draftId, questions);
    },
    discard: (draftId) => discardBankDraft(subjectId, draftId),
  }), [subjectId]);
  return <AiDraftDialog api={api} onClose={onClose} onAccepted={onAccepted} />;
}

/**
 * "Đề xuất AI" trên Quiz Detail (F8, F13): đề xuất từ AI hoặc agent MCP chờ người soạn; chấp nhận thì câu thành câu riêng ở
 * cuối quiz, gửi kèm `version` mới nhất của quiz.
 */
export function QuizAiDraftPanel({ detail, onQuizChange, onConflict, disabled, openRequest = 0,
  inline = false, requestOpen, onRequestOpen, onRequestClose, onDirtyChange, onBusyChange }: {
  detail: QuizDetail;
  onQuizChange: (next: QuizDetail) => void;
  onConflict: () => void;
  disabled: boolean;
  /** Tăng lên mỗi lần chọn "Soạn bằng AI" trong nút Thêm câu hỏi của trang quiz: mở popup AI mới. */
  openRequest?: number;
  inline?: boolean;
  requestOpen?: boolean;
  onRequestOpen?: () => boolean;
  onRequestClose?: () => boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const quizId = detail.quiz.id;
  const quizTitle = detail.quiz.title;
  const version = useRef(detail.quiz.version);
  useEffect(() => {
    version.current = detail.quiz.version;
  }, [detail.quiz.version]);
  const [drafts, setDrafts] = useState<AiDraft[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<{ draftId: string | null } | null>(() => requestOpen ? { draftId: null } : null);
  /** Tăng mỗi lần bấm Xem để popup nạp lại đề xuất, kể cả đề xuất vừa xem trước đó (KAN-311). */
  const [viewKey, setViewKey] = useState(0);
  const [viewedDraftId, setViewedDraftId] = useState<string | null>(null);
  const draftDirty = useRef(false);
  const updateDirty = useCallback((dirty: boolean) => {
    draftDirty.current = dirty;
    onDirtyChange?.(dirty);
  }, [onDirtyChange]);
  const [reloadKey, setReloadKey] = useState(0);
  const [handledRequest, setHandledRequest] = useState(requestOpen);
  if (requestOpen !== handledRequest) {
    setHandledRequest(requestOpen);
    setOpen((current) => requestOpen ? current ?? { draftId: null } : null);
  }

  useEffect(() => {
    const controller = new AbortController();
    getQuizDrafts(quizId, controller.signal)
      .then((list) => {
        if (controller.signal.aborted) return;
        setError(null);
        setDrafts(list);
      })
      .catch((failure: unknown) => !controller.signal.aborted && setError(describeError(failure)));
    return () => controller.abort();
  }, [quizId, reloadKey]);

  const api = useMemo<DraftTargetApi>(() => ({
    title: msg("quizzes.components.AiDraftTargets.draftWithAi"),
    taskLabel: msg("quizzes.components.AiDraftTargets.generateQuestions", { quizTitle: String(quizTitle) }),
    acceptNote: msg("quizzes.components.AiDraftTargets.acceptedQuestionsBecomeSeparateQuestions"),
    loadMaterials: (signal) => getQuizMaterials(quizId, signal),
    list: (signal) => getQuizDrafts(quizId, signal),
    request: (input) => requestQuizDraft(quizId, input, version.current),
    get: (draftId) => getQuizDraft(quizId, draftId),
    accept: async (draftId, questions) => {
      try {
        onQuizChange(await acceptQuizDraft(quizId, draftId, questions, version.current));
      } catch (failure) {
        if ((failure as { problem?: { code?: string } }).problem?.code === "QUIZ_VERSION_CONFLICT") onConflict();
        throw failure;
      }
    },
    discard: (draftId) => discardQuizDraft(quizId, draftId),
  }), [quizId, quizTitle, onQuizChange, onConflict]);

  const complete = () => {
    setOpen(null);
    setReloadKey((k) => k + 1);
  };
  const [confirmDialog, requestConfirm] = useConfirmDialog();
  const close = () => {
    if (onRequestClose) {
      if (onRequestClose()) complete();
      return;
    }
    if (draftDirty.current) {
      requestConfirm(msg("quizzes.components.AiDraftTargets.discardUnsavedProposalEdits"), complete);
      return;
    }
    complete();
  };
  // Mở popup AI khi trang quiz yêu cầu (chọn "Soạn bằng AI"); giá trị 0 là chưa yêu cầu.
  const [handled, setHandled] = useState(openRequest);
  if (openRequest !== handled) {
    setHandled(openRequest);
    if (openRequest > 0) setOpen({ draftId: null });
  }

  // Không có đề xuất nào thì không chiếm chỗ trên trang; lối tạo mới nằm trong nút Thêm câu hỏi.
  if (!error && !open && !requestOpen && (drafts === null || drafts.length === 0)) return null;

  const body = <>
      {error && <Alert tone="danger" role="alert">{error}</Alert>}
      {drafts && drafts.length > 0 && (
        <ul className="flex flex-col gap-2" data-testid="quiz-ai-draft-list">
          {drafts.map((draft) => {
            const expanded = !!open && requestOpen !== false && viewedDraftId === draft.id;
            return (
            <li key={draft.id} className="flex flex-wrap items-center gap-2 text-[12.5px]">
              <Pill tone={STATUS_TONES[draft.status]}>{STATUS_LABELS[draft.status]}</Pill>
              <span>{draft.origin === "MCP" ? `Agent: ${draft.agentLabel ?? "Agent"}` : "AI"}</span>
              <span className="text-muted">
                {draft.status === "FAILED" ? describeFailure(draft.failureCode, draft.failureMessage)
                  : msg("quizzes.components.AiDraftTargets.questions", { value: String(draft.questions.length || draft.requestedCount || 0), value2: String(formatDateTime(draft.createdAt)) })}
              </span>
              <Button size="sm" className="ml-auto" disabled={disabled} aria-expanded={expanded} onClick={() => {
                if (expanded) { close(); return; }
                const viewDraft = () => {
                  if (onRequestOpen && !onRequestOpen()) return;
                  setOpen({ draftId: draft.id });
                  setViewKey((k) => k + 1);
                };
                if (draftDirty.current) {
                  requestConfirm(msg("quizzes.components.AiDraftTargets.discardUnsavedEditsToView"), viewDraft);
                  return;
                }
                viewDraft();
              }}
                data-testid="quiz-ai-draft-view">{expanded ? msg("quizzes.components.AiDraftTargets.collapse") : msg("quizzes.components.AiDraftTargets.view")}</Button>
            </li>
            );
          })}
        </ul>
      )}
      {open && requestOpen !== false && (
        <AiDraftDialog key={viewKey} inline={inline} api={api} initialDraftId={open.draftId} onClose={close} onAccepted={complete}
          onDiscarded={() => setReloadKey((k) => k + 1)}
          onDirtyChange={updateDirty} onBusyChange={onBusyChange} onDraftShown={setViewedDraftId} />
      )}
      {confirmDialog}
    </>;
  return inline ? <div className="mt-4 flex flex-col gap-3" aria-label={msg("quizzes.components.AiDraftTargets.aiProposal")}>{body}</div> : <Section title={msg("quizzes.components.AiDraftTargets.aiProposal")}>{body}</Section>;
}
