import { INK_ORANGE, INK_TEAL } from "@/shared/ui/Logo";
import { cx } from "@/shared/ui/cx";
import { ClassDiagram } from "./ReviewSheet";

type Translate = (key: string) => string;

/*
 * Hình chính của hero: màn hình chấm bài của giảng viên, dựng bằng token màu của ứng dụng. Bên trái là danh sách bài nộp,
 * giữa là sơ đồ lớp của bài đang chấm, dưới là rubric với điểm AI đề xuất và điểm giảng viên chốt. Tên sinh viên, lớp và
 * điểm là dữ liệu ví dụ. Chỉ để minh họa nên trình đọc màn hình bỏ qua; nội dung nằm ở phần chữ của hero.
 */

// Chữ số trên nền tối: xanh lơ gốc hơi tối nên dùng bản sáng hơn cho điểm giảng viên (cùng màu với ReviewSheet).
const LECTURER_TEXT = "#6ccad9";

const SUBMISSIONS = [
  { key: "lan", initials: "LA", color: INK_ORANGE, status: "proposed", score: 9 },
  { key: "minh", initials: "MK", color: INK_TEAL, status: "finalized", score: 8.5 },
  { key: "group4", initials: null, color: "#6f93c2", status: "submitted" },
  { key: "tu", initials: "TU", color: "#9aa7b8", status: "grading" },
] as const;

const CRITERIA = [
  { key: "classes", ai: 3, lecturer: 3, max: 3 },
  { key: "inheritance", ai: 2, lecturer: 2.5, max: 3 },
  { key: "methods", ai: 4, lecturer: 4, max: 4 },
] as const;

const STATUS_TONES: Record<(typeof SUBMISSIONS)[number]["status"], string> = {
  proposed: "text-[#f0a46b]",
  finalized: "text-[#6ccad9]",
  submitted: "text-[#a9c1e2]",
  grading: "text-muted",
};

export function HeroWorkspace({ tr, className }: { tr: Translate; className?: string }) {
  const formatScore = new Intl.NumberFormat(tr("reviewSheet.numberLocale"), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const aiTotal = CRITERIA.reduce((sum, criterion) => sum + criterion.ai, 0);

  return (
    <div aria-hidden="true" className={cx("relative", className)}>
      <div className="overflow-hidden rounded-xl border border-white/10 bg-surface shadow-[0_40px_80px_rgb(0_0_0/0.45),0_8px_20px_rgb(0_0_0/0.25)]">
        <div className="flex items-center gap-3 border-b border-line bg-sunken px-4 py-2.5">
          <span className="flex gap-1.5">
            <i className="size-2.5 rounded-full bg-line-strong" />
            <i className="size-2.5 rounded-full bg-line-strong" />
            <i className="size-2.5 rounded-full bg-line-strong" />
          </span>
          <span className="truncate text-[12px] font-medium text-muted">{tr("hero.workspace.window")}</span>
        </div>

        <div className="grid sm:grid-cols-[168px_minmax(0,1fr)]">
          <div className="hidden flex-col border-r border-line bg-sunken/60 sm:flex">
            <p className="px-4 pt-4 pb-2 text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">
              {tr("hero.workspace.submissions")}
            </p>
            <ul className="flex flex-col">
              {SUBMISSIONS.map(({ key, initials, color, status, ...rest }, index) => (
                <li
                  key={key}
                  className={cx(
                    "flex items-center gap-2.5 border-l-2 px-4 py-2.5",
                    index === 0 ? "border-[#e8833a] bg-white/[0.04]" : "border-transparent",
                  )}
                >
                  <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-[10px] font-bold text-[#0f1722]" style={{ background: color }}>
                    {initials ?? tr("hero.workspace.groupInitials")}
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-[12px] font-semibold text-ink">{tr(`hero.workspace.student.${key}`)}</span>
                    <span className={cx("text-[11px]", STATUS_TONES[status])}>
                      {tr(`hero.workspace.status.${status}`)}
                      {"score" in rest ? ` ${formatScore.format(rest.score)}` : ""}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex min-w-0 flex-col">
            <div className="bg-[linear-gradient(var(--c-line-soft)_1px,transparent_1px),linear-gradient(90deg,var(--c-line-soft)_1px,transparent_1px)] bg-[size:20px_20px] px-6 pt-5 pb-3">
              <ClassDiagram className="mx-auto h-auto w-full max-w-[380px]" />
            </div>
            <table className="w-full border-t border-line text-left text-[12px]">
              <thead>
                <tr className="text-[11px] text-muted">
                  <th scope="col" className="px-5 pt-3 pb-1.5 font-medium">{tr("reviewSheet.title")}</th>
                  <th scope="col" className="w-14 pt-3 pb-1.5 text-right font-medium">{tr("reviewSheet.aiColumn")}</th>
                  <th scope="col" className="w-24 px-5 pt-3 pb-1.5 text-right font-medium">{tr("reviewSheet.lecturerColumn")}</th>
                </tr>
              </thead>
              <tbody>
                {CRITERIA.map(({ key, ai, lecturer, max }) => (
                  <tr key={key} className="border-t border-line">
                    <th scope="row" className="px-5 py-2 font-medium text-body">{tr(`reviewSheet.criteria.${key}`)}</th>
                    <td className="py-2 text-right font-mono" style={{ color: "#f0a46b" }}>{formatScore.format(ai)}</td>
                    <td className="px-5 py-2 text-right font-mono font-semibold" style={{ color: LECTURER_TEXT }}>
                      {formatScore.format(lecturer)}
                      <span className="text-muted">/{max}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
              <span className="rounded-md border border-line-strong px-3 py-1.5 text-[12px] font-semibold text-body">
                {tr("hero.workspace.viewEvidence")}
              </span>
              <span className="rounded-md bg-primary px-3 py-1.5 text-[12px] font-semibold text-on-primary">
                {tr("hero.workspace.finalize")}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="animate-rise absolute -bottom-5 -left-4 hidden items-center gap-3 rounded-lg border border-white/10 bg-[#1b2533] px-4 py-3 shadow-[0_18px_40px_rgb(0_0_0/0.4)] sm:flex lg:-left-10" style={{ animationDelay: "0.8s" }}>
        <span className="inline-flex size-8 items-center justify-center rounded-md text-[12px] font-bold text-[#1d1005]" style={{ background: INK_ORANGE }}>AI</span>
        <span className="flex flex-col text-left">
          <span className="text-[11px] text-[#a2afc0]">{tr("hero.chipAi")}</span>
          <span className="font-mono text-[14px] font-semibold text-ink">
            {formatScore.format(aiTotal)} / 10
          </span>
        </span>
      </div>
    </div>
  );
}
