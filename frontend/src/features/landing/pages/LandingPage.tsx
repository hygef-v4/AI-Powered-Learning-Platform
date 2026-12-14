import type { CSSProperties } from "react";
import Link from "next/link";
import type { Locale } from "@/i18n/locales";
import { LogoMark, INK_ORANGE, INK_TEAL } from "@/shared/ui/Logo";
import { SITE_BRAND_FULL, SITE_HOST } from "@/shared/siteMetadata";
import { cx } from "@/shared/ui/cx";
import styles from "../landing.module.css";
import { AssignVisual, DiagramVisual, DraftVisual, GradeVisual, GroupVisual } from "../components/FeatureVisuals";
import { BlueprintBackdrop } from "../components/BlueprintBackdrop";
import { HeroWorkspace } from "../components/HeroWorkspace";
import { FeatureRows, FloatingNav, LanguageSwitch, PillPile, ThemeSwitch, type Pill } from "../components/interactive";
import { InkReveal } from "../components/motion";
import { SignedInRedirect } from "../components/SignedInRedirect";
import { UmlActor } from "../components/UmlActor";

type Translate = (key: string) => string;

const K = "landing.pages.LandingPage.";

const FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
const SECTIONS = ["about", "features", "benefits", "faq"] as const;
const ROLES = ["students", "lecturers", "subjectManagers"] as const;
// Mỗi tính năng có một màu nhấn cho chấm đầu nhãn.
const FEATURES = [
  { key: "assign", Visual: AssignVisual, ink: INK_ORANGE },
  { key: "diagrams", Visual: DiagramVisual, ink: INK_TEAL },
  { key: "aiGrading", Visual: GradeVisual, ink: INK_ORANGE },
  { key: "aiDrafting", Visual: DraftVisual, ink: INK_TEAL },
  { key: "groupWork", Visual: GroupVisual, ink: INK_ORANGE },
];
const PILLS: { key: string; tone: Pill["tone"] }[] = [
  { key: "aiGrading", tone: "orange" },
  { key: "aiDrafting", tone: "paper" },
  { key: "diagrams", tone: "teal" },
  { key: "assign", tone: "lilac" },
  { key: "groupWork", tone: "blue" },
  { key: "quiz", tone: "orange" },
  { key: "materials", tone: "teal" },
  { key: "feedback", tone: "paper" },
  { key: "fast", tone: "lilac" },
  { key: "smart", tone: "blue" },
  { key: "easy", tone: "orange" },
  { key: "together", tone: "paper" },
  { key: "flexible", tone: "teal" },
  { key: "fair", tone: "lilac" },
  { key: "visual", tone: "orange" },
  { key: "anywhere", tone: "blue" },
  { key: "automated", tone: "paper" },
  { key: "secure", tone: "teal" },
];
const FAQS = ["what", "grading", "drafting", "diagrams", "groups", "account"] as const;

/** Câu hỏi thường gặp dùng chung cho phần hỏi đáp trên trang và dữ liệu cấu trúc FAQPage. */
export function landingFaqs(t: Translate) {
  return FAQS.map((key) => ({ question: t(`${K}faq.${key}.q`), answer: t(`${K}faq.${key}.a`) }));
}

/**
 * Trang chủ công khai (SEO-FR1), dựng sẵn phía máy chủ để máy tìm kiếm đọc được đủ chữ. Người đã đăng nhập được
 * {@link SignedInRedirect} đưa thẳng vào dashboard. `t` là hàm dịch theo ngôn ngữ của lượt tải trang; mọi chữ của các
 * thành phần chạy trên trình duyệt đều đi qua props để không lệch ngôn ngữ giữa máy chủ và trình duyệt.
 *
 * Nhịp trang xen kẽ tối và sáng: bảng vẽ tối có mockup màn hình chấm bài (hero), câu tuyên bố sáng (giới thiệu), các
 * tính năng sáng, dải lợi ích tối, hỏi đáp sáng, rồi khép lại bằng bảng vẽ tối. Phần tối luôn dùng bảng màu tối qua
 * `data-theme="dark"` cục bộ, phần sáng theo theme của người xem.
 */
export function LandingPage({
  t,
  locale,
  structuredData,
  nonce,
}: {
  t: Translate;
  locale: Locale;
  structuredData: string;
  nonce?: string;
}) {
  const tr = (key: string) => t(K + key);
  const navItems = SECTIONS.map((id) => ({ id, label: tr(`nav.${id}`) }));
  return (
    <div className="flex min-h-dvh flex-col bg-shell text-body">
      <SignedInRedirect />
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: structuredData }} />
      <FloatingNav items={navItems} label={tr("nav.label")} />

      <Hero tr={tr} locale={locale} />

      <main className="flex-1">
        <About tr={tr} />
        <Features tr={tr} />
        <Benefits tr={tr} />
        <Faq tr={tr} />
      </main>

      <Closing tr={tr} navItems={navItems} />
    </div>
  );
}

function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 sm:gap-2.5 [&_svg]:size-7 sm:[&_svg]:size-[34px]", className)}>
      <LogoMark size={34} />
      <span className="text-[17px] sm:text-[21px] leading-none font-extrabold tracking-[-0.03em]">
        ALAP<span style={{ color: INK_TEAL }}>Edu</span>
      </span>
    </span>
  );
}

function Hero({ tr, locale }: { tr: Translate; locale: Locale }) {
  return (
    <div data-theme="dark" className="drafting-board relative overflow-hidden text-body">
      <header className="absolute inset-x-0 top-0 z-30">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-4 py-5 sm:px-8">
          <Link href="/" aria-label={tr("home")} className={cx("rounded-lg text-ink", FOCUS_RING)}>
            <Wordmark />
          </Link>
          <div className="flex items-center gap-1 sm:gap-3">
            <ThemeSwitch toLight={tr("theme.toLight")} toDark={tr("theme.toDark")} />
            <LanguageSwitch
              locale={locale}
              label={tr("language")}
              options={[
                { code: "vi", short: "VI", name: "Tiếng Việt" },
                { code: "en", short: "EN", name: "English" },
              ]}
            />
            <Link
              href="/login"
              className={cx("inline-flex h-9 items-center rounded-lg bg-[#eef2f7] px-2.5 text-[13px] font-semibold whitespace-nowrap text-[#132031] transition-colors hover:bg-white sm:h-10 sm:px-5 sm:text-[14px]", FOCUS_RING)}
            >
              {tr("signIn")}
            </Link>
          </div>
        </div>
      </header>

      <div className="relative">
        <BlueprintBackdrop />
        <div className="relative mx-auto grid min-h-[100svh] w-full max-w-7xl items-center gap-14 px-5 pt-28 pb-20 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] lg:gap-12">
          <div className="flex flex-col items-start gap-7">
            <h1 className="flex flex-col items-start gap-5">
              <span className="animate-rise rounded-md border border-white/15 bg-[#132031]/70 px-3 py-1 text-[13px] font-semibold text-[#c5cfdd]">
                {SITE_BRAND_FULL}: {tr("hero.brandLine")}
              </span>
              <span className="text-[clamp(38px,4.8vw,64px)] leading-[1.06] font-bold tracking-[-0.03em] text-balance text-ink">
                <span className="animate-rise block" style={{ animationDelay: "0.08s" }}>{tr("hero.line1")}</span>{" "}
                <span className="animate-rise block" style={{ animationDelay: "0.16s", color: "#6ccad9" }}>{tr("hero.line2")}</span>
              </span>
            </h1>
            <p className="animate-rise max-w-[36rem] text-[17px] leading-8 text-[#c5cfdd]" style={{ animationDelay: "0.24s" }}>
              {tr("hero.intro")}
            </p>
            <div className="animate-rise flex flex-wrap items-center gap-3" style={{ animationDelay: "0.32s" }}>
              <Link
                href="/login"
                className={cx("group inline-flex h-12 items-center gap-2 rounded-lg bg-[#e8833a] px-6 text-[15px] font-semibold text-[#1d1005] transition-colors hover:bg-[#f0944f]", FOCUS_RING)}
              >
                {tr("hero.cta")}
                <ArrowIcon className="transition-transform group-hover:translate-x-0.5" />
              </Link>
              <a href="#features" className={cx("inline-flex h-12 items-center rounded-lg border border-white/20 px-5 text-[15px] font-semibold text-ink transition-colors hover:bg-white/10", FOCUS_RING)}>
                {tr("hero.seeFeatures")}
              </a>
            </div>
            <p className="animate-rise flex items-center gap-2.5 text-[14px] text-[#a2afc0]" style={{ animationDelay: "0.4s" }}>
              <UmlActor className="h-6 w-4 shrink-0 text-[#6ccad9]" />
              {tr("hero.audience")}
            </p>
          </div>

          <HeroWorkspace tr={tr} className="animate-rise w-full lg:translate-x-4" />
        </div>
      </div>
    </div>
  );
}

function About({ tr }: { tr: Translate }) {
  return (
    <section id="about" aria-labelledby="about-title" className="relative scroll-mt-4 overflow-hidden">
      <div className="relative mx-auto w-full max-w-6xl px-5 pt-28 pb-24 sm:px-8 md:pt-36 md:pb-32">
        <h2 id="about-title" className="sr-only">{tr("about.title")}</h2>
        <InkReveal
          text={tr("about.statement")}
          className="max-w-5xl text-[clamp(28px,4.2vw,56px)] leading-[1.14] font-bold tracking-[-0.03em] text-balance"
        />
        <ul className="mt-20 grid gap-10 border-t border-line pt-10 md:grid-cols-3 md:gap-12">
          {ROLES.map((key) => (
            <li key={key} className="flex gap-5">
              <UmlActor className="h-14 w-9 shrink-0 text-primary-ink" />
              <div className="flex flex-col gap-1.5">
                <h3 className="text-[18px] font-bold text-ink">{tr(`role.${key}.title`)}</h3>
                <p className="text-[15px] leading-7">{tr(`role.${key}.body`)}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Features({ tr }: { tr: Translate }) {
  return (
    <section id="features" aria-labelledby="features-title" className="scroll-mt-4 bg-sunken">
      <div className="mx-auto w-full max-w-7xl px-5 py-24 sm:px-8 md:py-32">
        <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-end">
          <InkReveal
            as="h2"
            id="features-title"
            text={tr("features.title")}
            off="var(--c-faint)"
            className="max-w-3xl text-[clamp(30px,4vw,52px)] leading-[1.08] font-bold tracking-[-0.03em] text-balance"
          />
          <Link href="/login" className={cx("group inline-flex shrink-0 items-center gap-2 rounded-lg border border-line-strong px-5 py-3 text-[15px] font-semibold text-ink transition-colors hover:bg-surface", FOCUS_RING)}>
            {tr("features.cta")}
            <ArrowIcon className="transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>

        <FeatureRows className="mt-16 flex flex-col gap-6 md:mt-20 md:gap-4">
          {FEATURES.map(({ key, Visual, ink }, index) => (
            <article key={key} className="grid items-center gap-8 py-6 lg:min-h-[78vh] lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-16">
              <div className={index % 2 ? "lg:order-2" : undefined}>
                <Visual tr={tr} />
              </div>
              <div className="relative flex max-w-md flex-col gap-5 lg:pt-16">
                <span aria-hidden="true" className={cx(styles.reveal, "font-mono text-[13px] font-semibold text-muted")} style={{ "--d": "0.05s" } as CSSProperties}>
                  {String(index + 1).padStart(2, "0")}
                  <i className="ml-3 inline-block h-px w-10 align-middle" style={{ background: ink }} />
                </span>
                <h3 className={cx(styles.reveal, "relative text-[clamp(26px,2.6vw,36px)] leading-[1.12] font-bold tracking-[-0.025em] text-ink")} style={{ "--d": "0.1s" } as CSSProperties}>
                  {tr(`feature.${key}.title`)}
                </h3>
                <p className={cx(styles.reveal, "text-[18px] leading-8")} style={{ "--d": "0.2s" } as CSSProperties}>{tr(`feature.${key}.body`)}</p>
                <ul className="flex flex-wrap gap-2 pt-1">
                  {tr(`feature.${key}.tags`).split("|").map((tag, tagIndex) => (
                    <li
                      key={tag}
                      className={cx(styles.reveal, "inline-flex items-center gap-2 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-[13px] font-medium text-ink")}
                      style={{ "--d": `${0.3 + tagIndex * 0.08}s` } as CSSProperties}
                    >
                      <i aria-hidden="true" className="size-1.5 rounded-full" style={{ background: tagIndex === 1 ? INK_TEAL : ink }} />
                      {tag}
                    </li>
                  ))}
                </ul>
              </div>
            </article>
          ))}
        </FeatureRows>
      </div>
    </section>
  );
}

function Benefits({ tr }: { tr: Translate }) {
  return (
    <section id="benefits" aria-labelledby="benefits-title" data-theme="dark" className="drafting-board scroll-mt-4 overflow-hidden text-body">
      <div className="mx-auto flex w-full max-w-6xl flex-col items-center px-5 pt-24 pb-16 text-center sm:px-8 md:pt-32">
        <h2 id="benefits-title" className="max-w-4xl text-[clamp(30px,4.2vw,52px)] leading-[1.1] font-bold tracking-[-0.03em] text-balance text-ink">
          {tr("benefits.titleStart")}{" "}
          <span style={{ color: "#6ccad9" }}>{tr("benefits.titleMark")}</span>
        </h2>
        <p className="mt-6 max-w-2xl text-[17px] leading-8 text-[#c5cfdd]">{tr("benefits.body")}</p>
        <div className="mt-12 w-full max-w-5xl md:mt-16">
          <PillPile label={tr("benefits.listLabel")} pills={PILLS.map(({ key, tone }) => ({ label: tr(`benefits.pill.${key}`), tone }))} />
        </div>
      </div>
    </section>
  );
}

function Faq({ tr }: { tr: Translate }) {
  return (
    <section id="faq" aria-labelledby="faq-title" className="scroll-mt-4 border-t border-line bg-sunken">
      <div className="mx-auto grid w-full max-w-6xl gap-12 px-5 py-24 sm:px-8 md:py-32 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-20">
        <div className="lg:sticky lg:top-16 lg:self-start">
          <h2 id="faq-title" className="text-[clamp(28px,3.2vw,42px)] leading-[1.1] font-bold tracking-[-0.025em] text-balance text-ink">
            {tr("faqTitle")}
          </h2>
          <p className="mt-5 max-w-sm text-[16px] leading-8">{tr("faqBody")}</p>
        </div>
        <div className="flex flex-col">
          {FAQS.map((key, index) => (
            <details key={key} name="landing-faq" open={index === 0} className="group border-b border-line-strong">
              <summary className={cx("flex cursor-pointer list-none items-center justify-between gap-6 py-6 text-left text-[18px] font-bold text-ink [&::-webkit-details-marker]:hidden", FOCUS_RING)}>
                <h3>{tr(`faq.${key}.q`)}</h3>
                <span aria-hidden="true" className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-line-strong text-muted transition-transform duration-300 group-open:rotate-45">
                  <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 2v12M2 8h12" /></svg>
                </span>
              </summary>
              <p className="max-w-2xl pb-7 text-[16px] leading-8">{tr(`faq.${key}.a`)}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function Closing({ tr, navItems }: { tr: Translate; navItems: { id: string; label: string }[] }) {
  return (
    <footer data-theme="dark" className="drafting-board relative overflow-hidden text-body">
      <BlueprintBackdrop />
      <div className="relative mx-auto w-full max-w-7xl px-5 pt-28 pb-12 sm:px-8 md:pt-36">
        <div className="relative z-10 flex max-w-3xl flex-col items-start gap-8">
          <h2 className="text-[clamp(32px,4.6vw,60px)] leading-[1.08] font-bold tracking-[-0.03em] text-balance text-ink">
            {tr("closing.start")} <span style={{ color: "#6ccad9" }}>{tr("closing.mark")}</span> {tr("closing.circle")}
          </h2>
          <p className="max-w-xl text-[17px] leading-8 text-[#c5cfdd]">{tr("closing.body")}</p>
          <Link href="/login" className={cx("group inline-flex h-12 items-center gap-2 rounded-lg bg-[#eef2f7] px-6 text-[15px] font-semibold text-[#132031] transition-colors hover:bg-white", FOCUS_RING)}>
            {tr("closing.cta")}
            <ArrowIcon className="transition-transform group-hover:translate-x-0.5" />
          </Link>
          <p className="max-w-md text-[13px] leading-6 text-[#a2afc0]">{tr("accountNote")}</p>
        </div>

        <div className="relative z-10 mt-28 flex flex-col gap-8 border-t border-white/10 pt-8 pb-16 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-2">
            <Wordmark className="text-ink" />
            <span className="text-[13px] text-[#a2afc0]">{tr("footer.tagline")}</span>
          </div>
          <nav aria-label={tr("footer.label")}>
            <ul className="flex flex-wrap gap-x-6 gap-y-2 text-[14px] font-semibold">
              {navItems.map(({ id, label }) => (
                <li key={id}><a href={`#${id}`} className={cx("rounded text-[#c5cfdd] hover:text-white", FOCUS_RING)}>{label}</a></li>
              ))}
              <li><Link href="/privacy" className={cx("rounded text-[#c5cfdd] hover:text-white", FOCUS_RING)}>{tr("privacy")}</Link></li>
            </ul>
          </nav>
          <span className="text-[13px] text-[#a2afc0]">© 2026 {SITE_BRAND_FULL} · {SITE_HOST}</span>
        </div>
      </div>
    </footer>
  );
}

function ArrowIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={cx("size-5", className)} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 10h12M11 5l5 5-5 5" />
    </svg>
  );
}
