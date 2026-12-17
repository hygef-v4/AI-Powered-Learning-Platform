"use client";
import { ApiError } from "@/shared/api/client";
import { describeAiFailure } from "@/shared/api/errorMessages";
import { showErrorToast, showToast } from "@/shared/ui/Toast";
import { gradingApi } from "../api";
import { formatErrorMessage } from "./format";
import type { Proposal } from "./types";
import { msg } from "@/i18n/msg";

export const POLL_INTERVAL_MS = 3000;
export const MAX_POLL_ATTEMPTS = 100;
export const MAX_TRANSIENT_POLL_ERRORS = 3;
type Snapshot = { proposals: Proposal[]; loaded: boolean; pollExhausted: boolean; error: string };
type Entry = {
  snapshot: Snapshot; listeners: Set<() => void>; timer?: ReturnType<typeof setTimeout>;
  inFlight: boolean; generation: number; revision: number; attempts: number; errors: number;
  /** Đề xuất đang chờ điền vào form; giữ ở store để rời trang rồi quay lại vẫn điền được. */
  awaitedId: string | null;
  notifyFor: Set<string>; diagnostics: Map<string, string>; label: string;
};
const entries = new Map<string, Entry>();
let trackingAccount: string | null = null;
let trackingActive = false;
let sessionRevision = 0;

// Tái dùng trạng thái theo ID bản chấm hoặc tạo trạng thái rỗng cho lần theo dõi đầu.
function findEntry(evaluationId: string): Entry {
  let entry = entries.get(evaluationId);
  if (!entry) {
    entry = { snapshot: { proposals: [], loaded: false, pollExhausted: false, error: "" },
      listeners: new Set(), inFlight: false, generation: 0, revision: 0, attempts: 0, errors: 0,
      awaitedId: null, notifyFor: new Set(), diagnostics: new Map(), label: msg("grading.model.gradingAiTasks.grading") };
    entries.set(evaluationId, entry);
  }
  return entry;
}
// Thay snapshot và báo các màn hình đang đăng ký đọc bản mới.
function updateSnapshot(entry: Entry, patch: Partial<Snapshot>) {
  entry.snapshot = { ...entry.snapshot, ...patch };
  entry.listeners.forEach((listener) => listener());
}
// Xóa bộ hẹn giờ và tăng thế hệ để phản hồi đang bay không cập nhật store.
function stopPolling(entry: Entry) {
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = undefined;
  entry.generation += 1;
  entry.inFlight = false;
}
// Thay lịch cũ bằng một lần lấy đề xuất mới sau thời gian chờ.
function schedulePolling(evaluationId: string, entry: Entry, delay = POLL_INTERVAL_MS) {
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = setTimeout(() => { entry.timer = undefined; void pollProposals(evaluationId, entry); }, delay);
}
// Đọc đề xuất một lần và dùng thế hệ cùng revision để loại phản hồi không còn hợp lệ.
async function pollProposals(evaluationId: string, entry: Entry) {
  if (entry.inFlight) return;
  entry.inFlight = true;
  const generation = entry.generation;
  const revision = entry.revision;
  try {
    const listed = await gradingApi.listProposals(evaluationId);
    const next = await Promise.all(listed.map(async (proposal) => {
      if (!proposal.taskId || typeof gradingApi.loadTask !== "function") return proposal;
      try {
        if (proposal.status === "FAILED" && /^AI task (failed|unavailable or failed)$/.test(proposal.safeError ?? "")) {
          let reason = entry.diagnostics.get(proposal.taskId);
          if (!reason) {
            reason = (await gradingApi.loadTask(proposal.taskId))?.safeError ?? undefined;
            if (reason) entry.diagnostics.set(proposal.taskId, reason);
          }
          return reason ? { ...proposal, safeError: reason } : proposal;
        }
        if (proposal.status === "PENDING" && !proposal.taskState) {
          const task = await gradingApi.loadTask(proposal.taskId);
          if (task?.state) return { ...proposal, taskState: task.state };
        }
      } catch { /* Stored proposals survive unavailable task diagnostics. */ }
      return proposal;
    }));
    if (generation !== entry.generation) return;
    // A list started before dispatch finished must not erase the newly accepted proposal.
    if (revision !== entry.revision) next.push(...entry.snapshot.proposals.filter((item) => !next.some((p) => p.id === item.id)));
    entry.errors = 0;
    entry.awaitedId = next.find((p) => p.status === "PENDING")?.id ?? entry.awaitedId;
    for (const proposal of next) {
      if (proposal.status === "PENDING") entry.notifyFor.add(proposal.id);
      else if (entry.notifyFor.delete(proposal.id)) {
        if (proposal.status === "READY") showToast(msg("grading.model.gradingAiTasks.theAiProposalForIs", { label: String(entry.label) }));
        else if (proposal.status === "FAILED" || proposal.status === "REJECTED") {
          showErrorToast(proposal.safeError ? describeAiFailure(proposal.safeError)
            : msg("grading.model.gradingAiTasks.couldNotCreateAnAi", { label: String(entry.label) }));
        }
      }
    }
    const pending = next.some((p) => p.status === "PENDING");
    const exhausted = pending && ++entry.attempts >= MAX_POLL_ATTEMPTS;
    updateSnapshot(entry, { proposals: next, loaded: true, pollExhausted: exhausted, error: "" });
    if (pending && !exhausted) schedulePolling(evaluationId, entry);
  } catch (error) {
    if (generation !== entry.generation) return;
    const status = error instanceof ApiError ? error.problem.status : undefined;
    const terminal = status === 401 || status === 403 || status === 404;
    const pending = entry.snapshot.proposals.some((p) => p.status === "PENDING");
    if (!terminal && pending && ++entry.errors <= MAX_TRANSIENT_POLL_ERRORS && ++entry.attempts < MAX_POLL_ATTEMPTS) {
      schedulePolling(evaluationId, entry, POLL_INTERVAL_MS * Math.min(4, 2 ** (entry.errors - 1)));
    } else updateSnapshot(entry, { pollExhausted: pending && !terminal, error: formatErrorMessage(error) });
  } finally {
    if (generation === entry.generation) entry.inFlight = false;
  }
}
// Lấy snapshot hiện tại để hook đồng bộ với store bên ngoài React.
export function readGradingProposals(evaluationId: string) {
  return findEntry(evaluationId).snapshot;
}
// Trả ID đề xuất chờ điền vào form của bản chấm, kể cả khi trang được mở lại.
export function readAwaitedProposalId(evaluationId: string) {
  return findEntry(evaluationId).awaitedId;
}
// Đánh dấu đề xuất chờ đã được xử lý để không điền lại.
export function clearAwaitedProposal(evaluationId: string) {
  findEntry(evaluationId).awaitedId = null;
}
// Bắt đầu theo dõi khi cần và trả hàm gỡ đăng ký cho bản chấm.
export function subscribeGradingProposals(evaluationId: string, listener: () => void) {
  const entry = findEntry(evaluationId);
  entry.listeners.add(listener);
  if (entry.listeners.size === 1 && !entry.timer) void pollProposals(evaluationId, entry);
  return () => {
    entry.listeners.delete(listener);
    if (!entry.listeners.size && (!trackingActive || !entry.snapshot.proposals.some((p) => p.status === "PENDING"))) {
      stopPolling(entry);
      if (entries.get(evaluationId) === entry) entries.delete(evaluationId);
    }
  };
}
// Gộp đề xuất vừa tạo vào store và đặt trạng thái hàng đợi mặc định nếu server chưa gửi.
export function addGradingProposal(evaluationId: string, proposal: Proposal) {
  const entry = findEntry(evaluationId);
  entry.revision += 1;
  entry.awaitedId = proposal.id;
  const normalized = proposal.status === "PENDING" && !proposal.taskState ? { ...proposal, taskState: "QUEUED" } : proposal;
  updateSnapshot(entry, { proposals: [normalized, ...entry.snapshot.proposals.filter((p) => p.id !== proposal.id)],
    loaded: true, error: "", pollExhausted: false });
  if (proposal.status === "PENDING") {
    entry.notifyFor.add(proposal.id);
    entry.attempts = 0;
    entry.errors = 0;
    if (!entry.inFlight) void pollProposals(evaluationId, entry);
  }
}
// Xóa bộ đếm lỗi và thử lại một vòng thăm dò mới.
export function resumeGradingPolling(evaluationId: string) {
  const entry = findEntry(evaluationId);
  entry.attempts = 0;
  entry.errors = 0;
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = undefined;
  updateSnapshot(entry, { pollExhausted: false, error: "" });
  void pollProposals(evaluationId, entry);
}
// Gắn nhãn màn hình để thông báo tác vụ còn nhận diện được khi đổi trang.
export function setGradingAiLabel(evaluationId: string, label: string) {
  findEntry(evaluationId).label = label;
}
// Trả ID phiên đang sở hữu store theo dõi đề xuất.
export function readGradingAiAccount() {
  return trackingAccount;
}
// Trả mốc phiên để caller nhận ra phản hồi thuộc tài khoản trước đó.
export function readGradingAiSessionRevision() {
  return sessionRevision;
}
// Xóa các mục và lượt thăm dò cũ khi tài khoản đổi trước khi kích hoạt theo dõi.
export function activateGradingAiTracking(accountId: string) {
  if (trackingAccount !== accountId) {
    sessionRevision += 1;
    entries.forEach(stopPolling);
    entries.clear();
  }
  trackingAccount = accountId;
  trackingActive = true;
  return () => {
    if (trackingAccount !== accountId) return;
    trackingActive = false;
    trackingAccount = null;
    sessionRevision += 1;
    entries.forEach((entry, id) => {
      if (!entry.listeners.size) { stopPolling(entry); entries.delete(id); }
    });
  };
}
