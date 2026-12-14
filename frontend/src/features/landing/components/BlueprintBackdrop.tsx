import { cx } from "@/shared/ui/cx";

/*
 * Nền bản vẽ kỹ thuật cho các phần tối của landing: sơ đồ lớp, ERD và sơ đồ tuần tự vẽ nét mảnh, mờ, đứng yên.
 * Phần giữa được làm mờ dần bằng mask để chữ và mockup luôn rõ. Chỉ để trang trí nên trình đọc màn hình bỏ qua.
 * Tên trong sơ đồ là mã mẫu, không dịch.
 */

const MASK = "radial-gradient(ellipse 75% 70% at 50% 50%, transparent 40%, #000 95%)";

export function BlueprintBackdrop({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 1440 900"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      className={cx("pointer-events-none absolute inset-0 size-full text-[#8fa3bd]", className)}
      style={{ maskImage: MASK, WebkitMaskImage: MASK }}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      fontFamily="var(--font-mono)"
    >
      <g opacity="0.22">
        {/* Sơ đồ lớp: Course 1 — * Assignment, Assignment ◇— Rubric */}
        <BlueprintClass x={70} y={110} name="Course" rows={["- code: String", "- term: Term"]} method="+ enrol(s): void" />
        <BlueprintClass x={70} y={360} name="Assignment" rows={["- dueAt: Instant", "- maxScore: int"]} method="+ publish(): void" />
        <path d="M150 238 V360" />
        <text x="158" y="256" fontSize="12" fill="currentColor" stroke="none">1</text>
        <text x="158" y="352" fontSize="12" fill="currentColor" stroke="none">*</text>
        <path d="M230 420 H330" />
        <path d="M230 420 l10 -7 l10 7 l-10 7 Z" fill="currentColor" />
        <BlueprintClass x={330} y={372} name="Rubric" rows={["- criteria: List"]} method="+ total(): Score" />

        {/* ERD: submission >o— student */}
        <BlueprintTable x={90} y={640} name="submission" rows={["id uuid PK", "student_id FK", "score numeric"]} />
        <BlueprintTable x={380} y={660} name="student" rows={["id uuid PK", "email text"]} />
        <path d="M270 700 H380" />
        <path d="M270 700 l12 -8 M270 700 l12 8 M288 692 v16" />
        <path d="M368 692 v16 M374 692 v16" />

        {/* Sơ đồ tuần tự: Lecturer → GradingService → AI */}
        {[1060, 1210, 1350].map((x, index) => (
          <g key={x}>
            <rect x={x - 56} y={120} width="112" height="34" rx="3" />
            <text x={x} y={142} fontSize="12" textAnchor="middle" fill="currentColor" stroke="none">
              {["Lecturer", "Grading", "AI"][index]}
            </text>
            <path d={`M${x} 154 V780`} strokeDasharray="5 6" />
          </g>
        ))}
        <SequenceArrow from={1060} to={1210} y={220} label="requestProposal()" />
        <rect x="1204" y="214" width="12" height="190" />
        <SequenceArrow from={1210} to={1350} y={270} label="grade(rubric)" />
        <rect x="1344" y="264" width="12" height="70" />
        <SequenceArrow from={1350} to={1210} y={334} label="proposal" dashed />
        <SequenceArrow from={1210} to={1060} y={404} label="score 9.0" dashed />
        <SequenceArrow from={1060} to={1210} y={500} label="finalize()" />

        {/* Kích thước và đường gióng như bản vẽ kỹ thuật */}
        <path d="M70 70 H560 M70 62 v16 M560 62 v16" opacity="0.6" />
        <path d="M1380 860 H900 M900 852 v16" opacity="0.6" />
      </g>
    </svg>
  );
}

function BlueprintClass({ x, y, name, rows, method }: { x: number; y: number; name: string; rows: string[]; method: string }) {
  const methodsTop = 34 + rows.length * 20;
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width="160" height={methodsTop + 30} rx="3" />
      <path d={`M0 30 H160 M0 ${methodsTop} H160`} />
      <text x="80" y="20" fontSize="13" fontWeight="700" textAnchor="middle" fill="currentColor" stroke="none">{name}</text>
      {rows.map((row, index) => (
        <text key={row} x="10" y={50 + index * 20} fontSize="11" fill="currentColor" stroke="none">{row}</text>
      ))}
      <text x="10" y={methodsTop + 20} fontSize="11" fill="currentColor" stroke="none">{method}</text>
    </g>
  );
}

function BlueprintTable({ x, y, name, rows }: { x: number; y: number; name: string; rows: string[] }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width="180" height={34 + rows.length * 22} rx="3" />
      <path d="M0 28 H180" />
      <text x="10" y="19" fontSize="12" fontWeight="700" fill="currentColor" stroke="none">{name}</text>
      {rows.map((row, index) => (
        <text key={row} x="10" y={48 + index * 22} fontSize="11" fill="currentColor" stroke="none">{row}</text>
      ))}
    </g>
  );
}

function SequenceArrow({ from, to, y, label, dashed = false }: { from: number; to: number; y: number; label: string; dashed?: boolean }) {
  const direction = to > from ? -1 : 1;
  return (
    <g>
      <path d={`M${from} ${y} H${to}`} strokeDasharray={dashed ? "6 5" : undefined} />
      <path d={`M${to + direction * 10} ${y - 6} L${to} ${y} L${to + direction * 10} ${y + 6}`} />
      <text x={(from + to) / 2} y={y - 8} fontSize="11" textAnchor="middle" fill="currentColor" stroke="none">{label}</text>
    </g>
  );
}
