"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AiTaskStatus, PROVIDER_LABEL, type AiProvider, type SourceChoice } from "@/shared/ai";
import { ApiError } from "@/shared/api/client";
import { Alert, Button, cx, Dialog, Field, Icon, Pill, Select, Textarea, TextInput, useConfirmDialog } from "@/shared/ui";
import { DIFFICULTY_LABELS, describeError, describeFailure, describeSourceWarning, formatDateTime, TYPE_LABELS } from "../model/labels";
import { McqEditor } from "./McqEditor";
import { MaterialSourceSelect } from "./MaterialSourceSelect";
import { buildFormFrom, convertToContent, validateForm, type FormErrors, type QuestionForm } from "../model/questionForm";
import type {
  AiDraft, AiDraftRequest, Difficulty, QuestionContent, QuestionType, SelectableMaterial, Violation,
} from "../model/types";
import { msg } from "@/i18n/msg";

const POLL_MS = 3000;
const MAX_COUNT = 50;
const MAX_MATERIALS = 10;
/** Trần token đầu ra của một câu (giống backend `QuizDraftPrompt.maxOutputTokens`), để popup U06 hiện ước tính. */

/** Cách gọi API của một đích (ngân hàng môn hoặc một Quiz); dialog không cần biết đích là gì. */
export type DraftTargetApi = {
  title: string;
  /** Dòng "tác vụ · đích" trên popup Chọn nguồn AI của U06. */
  taskLabel: string;
  acceptNote: string;
  loadMaterials: (signal: AbortSignal) => Promise<SelectableMaterial[]>;
  list: (signal: AbortSignal) => Promise<AiDraft[]>;
  request: (input: AiDraftRequest & { choice?: SourceChoice }) => Promise<AiDraft>;
  get: (draftId: string) => Promise<AiDraft>;
  /** Ném lỗi khi không chấp nhận được (409, 422…); thành công thì dialog đóng. */
  accept: (draftId: string, questions: QuestionContent[]) => Promise<void>;
  discard: (draftId: string) => Promise<AiDraft>;
};

type EntryState = "open" | "accepted" | "dropped";
export type ProposalEntry = { form: QuestionForm; state: EntryState; editing: boolean; errors: FormErrors; serverViolations: Violation[] };

const listEntries = (draft: AiDraft): ProposalEntry[] => draft.questions.map((q) => ({
  form: buildFormFrom(q.content), state: "open", editing: false, errors: {}, serverViolations: q.violations,
}));

/**
 * Popup "Tạo nháp bằng AI" (F4, F8): gửi yêu cầu, chờ AI, rồi sửa, bỏ, chấp nhận từng câu (BR-U10-41).
 * Mở lại thì hiện đề xuất đang chờ hoặc đã xong gần nhất; AI không tự thêm câu.
 */
export function AiDraftDialog({ api, initialDraftId, onClose, onAccepted, onDiscarded, inline = false, onDirtyChange, onBusyChange, onDraftShown }: {
  api: DraftTargetApi;
  initialDraftId?: string | null;
  onClose: () => void;
  onAccepted: (count: number) => void;
  onDiscarded?: () => void;
  inline?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onBusyChange?: (busy: boolean) => void;
  onDraftShown?: (draftId: string | null) => void;
}) {
  const [draft, setDraft] = useState<AiDraft | null>(null);
  const [entries, setEntries] = useState<ProposalEntry[]>([]);
  const [mode, setMode] = useState<"loading" | "form" | "draft">("loading");
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<Violation[]>([]);
  const [busy, setBusy] = useState(false);
  // Yêu cầu vừa gửi, giữ lại để mở lại form khi lỗi; nguồn AI do hệ thống tự chọn (yêu cầu 2026-11-05).
  const [request, setRequest] = useState<AiDraftRequest | null>(null);
  const shown = useRef<AiDraft | null>(null);
  useEffect(() => { onDraftShown?.(draft?.id ?? null); }, [draft?.id, onDraftShown]);
  useEffect(() => {
    if (mode !== "form") onDirtyChange?.(draft?.status === "READY" && JSON.stringify(entries) !== JSON.stringify(listEntries(draft)));
  }, [draft, entries, mode, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  /** Chỉ dựng lại danh sách câu khi đổi đề xuất hoặc trạng thái, để không mất phần người soạn đang sửa. */
  const showDraft = (next: AiDraft | null) => {
    const current = shown.current;
    if (next && (current?.id !== next.id || current.status !== next.status)) setEntries(listEntries(next));
    if (!next) setEntries([]);
    shown.current = next;
    setDraft(next);
    setMode(next ? "draft" : "form");
  };

  useEffect(() => {
    const controller = new AbortController();
    const start = initialDraftId
      ? api.get(initialDraftId).then((found): AiDraft | null => found)
      : api.list(controller.signal).then((list) => list.find((d) => d.status === "PENDING" || d.status === "READY") ?? null);
    start
      .then((found) => {
        if (controller.signal.aborted) return;
        showDraft(found);
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        setError(describeError(failure));
        setMode("form");
      });
    return () => controller.abort();
    // Chỉ chạy khi mở popup; api đổi theo phiên bản quiz không cần tải lại.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDraftId]);

  const pendingId = draft?.status === "PENDING" ? draft.id : null;
  useEffect(() => {
    if (!pendingId) return;
    let active = true;
    const timer = setTimeout(() => {
      api.get(pendingId)
        .then((next) => active && showDraft(next))
        .catch((failure: unknown) => active && setError(describeError(failure)));
    }, POLL_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingId, draft]);

  const runAction = async (action: () => Promise<void>) => {
    setBusy(true);
    onBusyChange?.(true);
    setError(null);
    setProblems([]);
    try {
      await action();
    } catch (failure) {
      const problem = failure instanceof ApiError ? (failure.problem as { violations?: Violation[] }) : {};
      setProblems(problem.violations ?? []);
      setError(describeError(failure));
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  };

  const sendRequest = (values: AiDraftRequest) => void runAction(async () => {
    showDraft(await api.request(values));
  });
  const refresh = (draftId: string) => {
    api.get(draftId).then(showDraft).catch((failure: unknown) => setError(describeError(failure)));
  };

  const accepted = entries.filter((e) => e.state === "accepted");
  const saveAccepted = () => draft && void runAction(async () => {
    await api.accept(draft.id, accepted.map((e) => convertToContent(e.form)));
    onAccepted(accepted.length);
  });
  const acceptAll = () => {
    if (!draft) return;
    const checked = entries.map((entry) => entry.state === "dropped" ? entry : { ...entry, errors: validateForm(entry.form) });
    if (checked.some((entry) => entry.state !== "dropped" && Object.keys(entry.errors).length > 0)) {
      setEntries(checked.map((entry) => Object.keys(entry.errors).length ? { ...entry, editing: true } : entry));
      setError(msg("quizzes.components.AiDrafts.someQuestionsAreInvalidFix"));
      return;
    }
    const questions = checked.filter((entry) => entry.state !== "dropped").map((entry) => convertToContent(entry.form));
    void runAction(async () => { await api.accept(draft.id, questions); onAccepted(questions.length); });
  };
  const discard = () => draft && void runAction(async () => {
    await api.discard(draft.id);
    onDiscarded?.();
    setRequest(null);
    showDraft(null);
  });

  const [confirmDialog, requestConfirm] = useConfirmDialog();
  const footer = mode === "form" ? undefined : (
    <>
      {draft && draft.status !== "PENDING" && (
        <Button onClick={() => {
          const startNewRequest = () => {
            if (draft.status !== "FAILED") setRequest(null);
            showDraft(null);
          };
          if (draft.status === "READY" && JSON.stringify(entries) !== JSON.stringify(listEntries(draft))) {
            requestConfirm(msg("quizzes.components.AiDrafts.discardUnsavedProposalEditsTo"), startNewRequest);
            return;
          }
          startNewRequest();
        }} disabled={busy} data-testid="ai-draft-new">{draft.status === "FAILED" && request ? msg("quizzes.components.AiDrafts.retryRequest") : msg("quizzes.components.AiDrafts.newRequest")}</Button>
      )}
      {draft?.status === "READY" && (
        <>
          <Button variant="danger" onClick={discard} disabled={busy} data-testid="ai-draft-discard">{msg("quizzes.components.AiDrafts.discardProposal")}</Button>
          <Button onClick={acceptAll} disabled={busy || entries.every((entry) => entry.state === "dropped")}
            data-testid="ai-draft-accept-all">{msg("quizzes.components.AiDrafts.acceptAll")}</Button>
          <Button variant="primary" onClick={saveAccepted} disabled={busy || accepted.length === 0} data-testid="ai-draft-accept">
            {msg("quizzes.components.AiDrafts.save")}{accepted.length} {msg("quizzes.components.AiDrafts.acceptedQuestions")}</Button>
        </>
      )}
    </>
  );

  const body = (
      <div className="flex flex-col gap-4" data-testid="ai-draft-dialog">
        {error && (
          <Alert tone="danger" role="alert">
            {error}
            {problems.length > 0 && <ul className="mt-1 list-disc pl-4">{problems.map((p, i) => <li key={i}>{p.message}</li>)}</ul>}
          </Alert>
        )}
        {mode === "loading" && <p role="status" className="py-6 text-center text-sm text-muted">{msg("quizzes.components.AiDrafts.loading")}</p>}
        {mode === "form" && (
          <DraftRequestForm api={api} busy={busy} initial={request} onDirtyChange={onDirtyChange}
            onSubmit={(values) => {
              setRequest(values);
              sendRequest(values);
            }} />
        )}
        {mode === "draft" && draft && (
          <fieldset disabled={busy} className="min-w-0">
            <DraftView draft={draft} entries={entries} onEntries={setEntries} note={api.acceptNote}
              onTaskFinished={() => refresh(draft.id)} />
          </fieldset>
        )}
      </div>
  );
  if (inline) return <div role="region" aria-label={msg("quizzes.components.AiDrafts.writeWithAi")} className="mt-3 flex min-w-0 flex-col gap-3">
    {body}<div className="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
      <Button onClick={onClose} disabled={busy}>{msg("quizzes.components.AiDrafts.closeAiWriter")}</Button>{footer}
    </div>
    {confirmDialog}
  </div>;
  return (
    <>
      <Dialog open onClose={onClose} dismissible={!busy} size="lg" icon="smart_toy" title={api.title} footer={footer}>{body}</Dialog>
      {confirmDialog}
    </>
  );
}

/**
 * Yêu cầu hoặc tài liệu có chữ; nguồn API tự chọn. Lỗi giữ form để thử lại.
 */
function DraftRequestForm({ api, busy, initial, onSubmit, onDirtyChange }: {
  api: DraftTargetApi;
  busy: boolean;
  initial: AiDraftRequest | null;
  onSubmit: (values: AiDraftRequest) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const id = useId();
  const [instructions, setInstructions] = useState(initial?.instructions ?? "");
  const [count, setCount] = useState(initial ? String(initial.count) : "5");
  const [type, setType] = useState<QuestionType | "">(initial?.type ?? "");
  const [difficulty, setDifficulty] = useState<Difficulty | "">(initial?.difficulty ?? "");
  const [materialIds, setMaterialIds] = useState<string[]>(initial?.materialIds ?? []);
  const [materials, setMaterials] = useState<SelectableMaterial[] | null>(null);
  const [materialsError, setMaterialsError] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [materialsReload, setMaterialsReload] = useState(0);
  useEffect(() => {
    onDirtyChange?.(!!instructions.trim() || count !== "5" || !!type || !!difficulty || materialIds.length > 0);
  }, [instructions, count, type, difficulty, materialIds, onDirtyChange]);

  useEffect(() => {
    const controller = new AbortController();
    api.loadMaterials(controller.signal)
      .then((list) => !controller.signal.aborted && setMaterials(list))
      .catch(() => !controller.signal.aborted && setMaterialsError(true));
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [materialsReload]);

  const submit = () => {
    const found: Record<string, string> = {};
    const n = Number(count);
    if ((!instructions.trim() && materialIds.length === 0) || instructions.trim().length > 2000) found.instructions = msg("quizzes.components.AiDrafts.enterARequestOrChoose");
    if (!Number.isInteger(n) || n < 1 || n > MAX_COUNT) found.count = msg("quizzes.components.AiDrafts.from1To50Questions");
    if (materialIds.length > MAX_MATERIALS || materialIds.some((id) => !materials?.some((material) => material.materialId === id && material.hasText))) {
      found.materialIds = msg("quizzes.components.AiDrafts.someSourceDocumentsAreNo");
    }
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    onSubmit({ instructions: instructions.trim(), count: n, type: type || null, difficulty: difficulty || null, materialIds });
  };

  return (
    <fieldset disabled={busy} className="flex flex-col gap-3" data-testid="ai-draft-form">
      <Field label={msg("quizzes.components.AiDrafts.request")} htmlFor={`${id}-instructions`} required={materialIds.length === 0} error={errors.instructions}
        hint={msg("quizzes.components.AiDrafts.withDocumentsSelectedThisCan")}>
        <Textarea id={`${id}-instructions`} rows={3} maxLength={2000} value={instructions}
          placeholder={msg("quizzes.components.AiDrafts.createAQuizFromThe")}
          onChange={(event) => setInstructions(event.target.value)} data-testid="ai-draft-instructions" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={msg("quizzes.components.AiDrafts.questions")} htmlFor={`${id}-count`} required error={errors.count}>
          <TextInput id={`${id}-count`} inputMode="numeric" value={count} invalid={!!errors.count}
            onChange={(event) => setCount(event.target.value)} data-testid="ai-draft-count" />
        </Field>
        <Field label={msg("quizzes.components.AiDrafts.questionType")} htmlFor={`${id}-type`}>
          <Select id={`${id}-type`} value={type} onChange={(event) => setType(event.target.value as QuestionType | "")}>
            <option value="">{msg("quizzes.components.AiDrafts.dependsOnContent")}</option>
            {(Object.keys(TYPE_LABELS) as QuestionType[]).map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
          </Select>
        </Field>
        <Field label={msg("quizzes.components.AiDrafts.difficulty")} htmlFor={`${id}-difficulty`}>
          <Select id={`${id}-difficulty`} value={difficulty} onChange={(event) => setDifficulty(event.target.value as Difficulty | "")}>
            <option value="">{msg("quizzes.components.AiDrafts.balancedMix")}</option>
            {(Object.keys(DIFFICULTY_LABELS) as Difficulty[]).map((d) => <option key={d} value={d}>{DIFFICULTY_LABELS[d]}</option>)}
          </Select>
        </Field>
      </div>
      <div className="flex flex-col gap-1.5">
        <p className="text-xs font-semibold text-body">{msg("quizzes.components.AiDrafts.sourceDocumentsForTheAi")}<span className="font-normal text-muted">{msg("quizzes.components.AiDrafts.upTo10OnlyMaterials")}</span></p>
        {materialsError && <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-muted">
          {msg("quizzes.components.AiDrafts.couldNotGetTheDocument")}<Button size="sm" onClick={() => { setMaterialsError(false); setMaterials(null); setMaterialsReload((value) => value + 1); }}>{msg("quizzes.components.AiDrafts.reloadDocuments")}</Button>
        </div>}
        {materials?.length === 0 && <p className="text-xs text-muted">{msg("quizzes.components.AiDrafts.noLearningMaterialsYet")}</p>}
        <MaterialSourceSelect materials={materialsError ? [] : materials} value={materialIds} onChange={setMaterialIds} disabled={busy} />
        {errors.materialIds && <p role="alert" className="text-xs text-danger">{errors.materialIds}</p>}
      </div>
      <p className="text-xs text-muted">{msg("quizzes.components.AiDrafts.theSystemPicksAnAvailable")}</p>
      <div className="flex justify-end">
        <Button variant="primary" icon="smart_toy" onClick={submit} data-testid="ai-draft-submit">{msg("quizzes.components.AiDrafts.sendRequest")}</Button>
      </div>
    </fieldset>
  );
}

/** Đề xuất đang chờ, lỗi hoặc đã xong; với đề xuất xong thì sửa, bỏ, chấp nhận từng câu. */
function DraftView({ draft, entries, onEntries, note, onTaskFinished }: {
  draft: AiDraft;
  entries: ProposalEntry[];
  onEntries: (entries: ProposalEntry[]) => void;
  note: string;
  onTaskFinished: () => void;
}) {
  const origin = draft.origin === "MCP" ? `Agent: ${draft.agentLabel ?? "Agent"}`
    : draft.source === "SHARED" ? msg("quizzes.components.AiDrafts.schoolApi")
    : draft.source === "PERSONAL"
      ? draft.provider ? msg("quizzes.components.AiDrafts.personal", { value: String(PROVIDER_LABEL[draft.provider as AiProvider] ?? draft.provider) }) : msg("quizzes.components.AiDrafts.personalApi")
      : msg("quizzes.components.AiDrafts.theSystemPicksTheAi");
  // Nguồn AI thực dùng kèm model (FR-006, KAN-231).
  const originLabel = draft.model ? `${origin} · ${draft.model}` : origin;
  const updateEntry = (index: number, change: Partial<ProposalEntry>) =>
    onEntries(entries.map((entry, i) => (i === index ? { ...entry, ...change } : entry)));
  const accept = (index: number) => {
    const entry = entries[index];
    if (!entry) return;
    const errors = validateForm(entry.form);
    updateEntry(index, Object.keys(errors).length > 0 ? { errors, editing: true } : { errors, state: "accepted", editing: false });
  };
  const acceptedCount = entries.filter((e) => e.state === "accepted").length;

  return (
    <div className="flex flex-col gap-3" data-testid="ai-draft-view">
      {!!draft.sourceWarnings?.length && <Alert tone="warning" role="status">
        <ul className="list-disc pl-4">{draft.sourceWarnings.map((warning, index) => <li key={index}>{describeSourceWarning(warning)}</li>)}</ul>
      </Alert>}
      <p className="text-[12px] text-muted">
        {originLabel} {msg("quizzes.components.AiDrafts.sentAt")}{formatDateTime(draft.createdAt)}
        {draft.materials.length > 0 && <> {msg("quizzes.components.AiDrafts.documents")}{draft.materials.map((m) => m.title).join(", ")}</>}
      </p>
      {draft.status === "PENDING" && (
        <>
          <Alert tone="info" role="status">{msg("quizzes.components.AiDrafts.theAiIsWritingProposals")}</Alert>
          {/* M3: trạng thái task của U06 (cho hủy khi còn chờ); xong thì tải lại đề xuất ngay. */}
          {draft.taskId && <AiTaskStatus taskId={draft.taskId} onFinished={onTaskFinished} />}
        </>
      )}
      {draft.status === "FAILED" && (
        <div data-testid="ai-draft-failed">
          <Alert tone="danger" role="alert">{describeFailure(draft.failureCode, draft.failureMessage)}</Alert>
        </div>
      )}
      {draft.status === "READY" && (
        <>
          <p className="text-[13px] font-semibold text-ink">{msg("quizzes.components.AiDrafts.proposals")}{acceptedCount} {msg("quizzes.components.AiDrafts.accepted")}{entries.length})</p>
          <ol className="flex flex-col gap-3">
            {entries.map((entry, index) => (
              <ProposalCard key={index} index={index} entry={entry} onChange={(change) => updateEntry(index, change)}
                onAccept={() => accept(index)} />
            ))}
          </ol>
          <p className="text-xs text-muted">{note}</p>
        </>
      )}
    </div>
  );
}

function ProposalCard({ index, entry, onChange, onAccept }: {
  index: number;
  entry: ProposalEntry;
  onChange: (change: Partial<ProposalEntry>) => void;
  onAccept: () => void;
}) {
  const { form, state } = entry;
  return (
    <li className={cx("rounded-xl border p-3", state === "accepted" ? "border-success/40 bg-success-soft/40"
      : state === "dropped" ? "border-line bg-shell opacity-60" : "border-line")} data-testid="ai-draft-question">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-[12px] font-semibold text-body">{msg("quizzes.components.AiDrafts.question")}{index + 1} · {TYPE_LABELS[form.type]}</span>
        {state === "accepted" && <Pill tone="success">{msg("quizzes.components.AiDrafts.accepted2")}</Pill>}
        {state === "dropped" && <Pill tone="neutral">{msg("quizzes.components.AiDrafts.discarded")}</Pill>}
        <span className="ml-auto flex gap-1.5">
          {state !== "dropped" && (
            <Button size="sm" onClick={() => onChange({ editing: !entry.editing, state: "open" })} data-testid="ai-draft-edit">
              {entry.editing ? msg("quizzes.components.AiDrafts.done") : msg("quizzes.components.AiDrafts.edit")}
            </Button>
          )}
          <Button size="sm" onClick={() => onChange({ state: state === "dropped" ? "open" : "dropped", editing: false })}
            data-testid="ai-draft-drop">{state === "dropped" ? msg("quizzes.components.AiDrafts.restore") : msg("quizzes.components.AiDrafts.discard")}</Button>
          {state === "open" && <Button size="sm" variant="primary" onClick={onAccept} data-testid="ai-draft-accept-one">{msg("quizzes.components.AiDrafts.accept")}</Button>}
        </span>
      </div>
      {entry.editing ? (
        <McqEditor value={form} onChange={(next) => onChange({ form: next })} errors={entry.errors} />
      ) : (
        <>
          <p className="whitespace-pre-wrap text-[13px] text-ink">{form.stem}</p>
          <ul className="mt-1.5 flex flex-col gap-0.5">
            {form.options.map((option) => {
              const correct = form.correctOptionIds.includes(option.id);
              return (
                <li key={option.id} className={cx("flex items-center gap-1.5 text-[12.5px]", correct ? "font-semibold text-success" : "text-body")}>
                  {correct ? <Icon name="check_circle" size={15} /> : <span aria-hidden className="inline-block size-[15px] text-center">·</span>}
                  {option.text}{correct && <span className="sr-only"> {msg("quizzes.components.AiDrafts.correctAnswer")}</span>}
                </li>
              );
            })}
          </ul>
          {form.explanation && <p className="mt-1.5 text-[12px] text-muted">{msg("quizzes.components.AiDrafts.explanation")}{form.explanation}</p>}
          {entry.serverViolations.length > 0 && state === "open" && (
            <p className="mt-1.5 text-xs text-danger">{msg("quizzes.components.AiDrafts.needsFixing")}{entry.serverViolations.map((v) => v.message).join("; ")}</p>
          )}
        </>
      )}
    </li>
  );
}
