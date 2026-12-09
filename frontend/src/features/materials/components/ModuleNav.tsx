"use client";

// U13: khi đang xem một học liệu hay một Quiz (trang soạn của người quản lý, trang làm của sinh viên), sidebar đổi thành
// danh sách module của môn (học liệu và Quiz từng module), đầu sidebar chỉ có lối về trang Học liệu, không có ô chọn.
// Người quản lý thêm học liệu vào module, sửa, xóa (Quiz đã phát hành: lưu trữ) ngay trên sidebar. Các module nằm chung một thẻ trắng,
// ngăn nhau bằng một đường kẻ; bấm đầu module (mũi tên cuối hàng) để thu gọn / mở.

import Link from "next/link";
import { BackLink } from "@/shared/navigation/BackLink";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { fetchApi } from "@/shared/api/client";
import { FADE_LABEL, type NavContext, type NavLocation } from "@/shared/layout/navigation";
import { Card, showErrorToast, showToast } from "@/shared/ui";
import { cx } from "@/shared/ui/cx";
import { Icon } from "@/shared/ui/Icon";
import { buildContextQuery, buildMaterialPath, materialApi } from "../api";
import { ArchiveItemDialog, ModuleItemDialog, resolveRemovalAction, describeRemoval } from "./MaterialDialogs";
import { CollapseBody, canEditItem, reopen } from "./ModuleBoard";
import { useModuleCollapse } from "../model/moduleCollapse";
import { useModuleScope } from "./ModulePlace";
import {
  buildBoardHref,
  buildItemHref,
  resolveItemIcon,
  buildItemKey,
  resolveItemTitle,
  notifyOutlineChanged,
  useModuleOutline,
  type OutlineItem,
} from "../model/outline";
import { useMaterialResource } from "../hooks/useMaterialResource";
import type { Material, MaterialModule } from "../model/types";
import { SidebarToolButton } from "@/shared/layout/SidebarToolButton";
import { msg } from "@/i18n/msg";

type Source = { kind: "material" | "quiz" | "practice"; id: string };
type Dialogs =
  | { type: "item"; module: MaterialModule; item?: OutlineItem }
  | { type: "archive"; item: OutlineItem; active: boolean };

/** Mũi tên đóng / mở của module: vẫn hiện khi thu gọn sidebar (đứng giữa), để đầu module không trống trơn. */
const CHEVRON =
  "flex size-6 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-sunken hover:text-ink md:group-data-[collapsed]/sidebar:mx-auto";

function resolveSource(pathname: string, classId?: string): Source | null {
  const material = /^\/materials\/([^/]+)(\/view)?$/.exec(pathname);
  if (material) return { kind: "material", id: decodeURIComponent(material[1]!) };
  const quiz = /^\/quizzes\/([^/]+)$/.exec(pathname);
  if (quiz) return { kind: "quiz", id: decodeURIComponent(quiz[1]!) };
  const practice = /^\/quiz-practice\/([^/]+)$/.exec(pathname);
  if (practice && classId) return { kind: "practice", id: decodeURIComponent(practice[1]!) };
  return null;
}

export function resolveModuleContext({ pathname, search }: NavLocation): NavContext | null {
  // Trang làm Quiz, kết quả Quiz (`/quiz-attempts/{id}`, `.../result`) không mang lớp trên địa chỉ: đọc lớp và Quiz từ lượt
  // làm rồi hiện cùng sidebar module với trang Quiz luyện tập (yêu cầu 2026-11-12).
  const attempt = /^\/quiz-attempts\/([^/]+)(\/result)?$/.exec(pathname);
  if (attempt) {
    const attemptId = decodeURIComponent(attempt[1]!);
    return {
      key: `quiz-attempt-modules:${attemptId}`,
      label: msg("materials.components.ModuleNav.moduleList"),
      header: <AttemptModuleNav attemptId={attemptId} submitted={Boolean(attempt[2])} />,
      items: [],
    };
  }
  const classId = search.get("classId") ?? undefined;
  const source = resolveSource(pathname, classId);
  if (!source) return null;
  return {
    key: `material-modules:${classId ?? "subject"}`,
    label: msg("materials.components.ModuleNav.moduleList"),
    header: <ModuleNav source={source} classId={classId} />,
    items: [],
  };
}

type AttemptOwner = { quizId: string; classId: string };

/** Sidebar của một lượt làm Quiz: tìm Quiz và lớp của lượt (lượt đang làm hoặc đã nộp) rồi vẽ danh sách module. */
function AttemptModuleNav({ attemptId, submitted }: { attemptId: string; submitted: boolean }) {
  const [owner, setOwner] = useState<AttemptOwner | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const path = `/api/v1/quiz-attempts/${encodeURIComponent(attemptId)}`;
    const fetchAttemptOwner = (suffix: string) =>
      fetchApi<AttemptOwner>(`${path}${suffix}`, { signal: controller.signal });
    // Lượt đã nộp chỉ đọc được qua kết quả, lượt đang làm chỉ đọc được qua trang làm: thử đúng loại trước.
    fetchAttemptOwner(submitted ? "/result" : "").catch(() => fetchAttemptOwner(submitted ? "" : "/result")).then(
      (found) => { if (!controller.signal.aborted) setOwner({ quizId: found.quizId, classId: found.classId }); },
      () => {},
    );
    return () => controller.abort();
  }, [attemptId, submitted]);
  if (!owner) {
    return (
      <div className="mb-3 shrink-0 border-b border-line pb-3.5">
        <BackLink href="/quiz-practice" title={msg("materials.components.ModuleNav.quizPractice")}
          className="inline-flex max-w-full items-center gap-2.5 rounded-md px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-muted transition-colors hover:text-ink">
          <Icon name="arrow_back" size={17} className="shrink-0" />
          <span className={FADE_LABEL}>{msg("materials.components.ModuleNav.quizPractice")}</span>
        </BackLink>
      </div>
    );
  }
  return <ModuleNav source={{ kind: "practice", id: owner.quizId }} classId={owner.classId} />;
}

function ModuleNav({ source, classId }: { source: Source; classId?: string }) {
  const pathname = usePathname();
  const router = useRouter();
  // Môn của mục đang mở (trang của môn không có `classId`): đọc từ học liệu hay Quiz.
  const owner = useMaterialResource<
    Material | { quiz: { subjectId: string; scope: string; classId: string | null } }
  >(
    classId
      ? null
      : source.kind === "material"
        ? `${buildMaterialPath(source.id)}${buildContextQuery(classId)}`
        : `/api/v1/quizzes/${encodeURIComponent(source.id)}`,
  );
  const quiz = owner.data && "quiz" in owner.data ? owner.data.quiz : undefined;
  const subjectId = owner.data
    ? "quiz" in owner.data
      ? owner.data.quiz.subjectId
      : owner.data.subjectId
    : undefined;
  // Quiz của lớp mở không kèm `classId`: lấy lớp từ chính Quiz, giống trang Quiz.
  const scope = useModuleScope(
    subjectId,
    classId ?? (quiz?.scope === "CLASS" ? quiz.classId : null),
  );
  const { outline, error: outlineError } = useModuleOutline(scope);
  // Không đọc được (ví dụ không có quyền): trang chính đã báo lỗi, sidebar không báo đang tải mãi (KAN-309).
  const failed = !!(owner.error ?? outlineError);
  const [dialog, setDialog] = useState<Dialogs | null>(null);
  const { collapsed, toggle } = useModuleCollapse("nav");
  const back = scope ? buildBoardHref(scope) : "/manager/materials";
  const staff = scope && scope.kind !== "student" ? scope : null;
  const subjectScope = scope?.kind === "subject";
  const isActive = (item: OutlineItem) =>
    item.kind === "material"
      ? pathname.startsWith(`/materials/${encodeURIComponent(item.material.id)}`)
      : source.kind !== "material" && item.quiz.quizId === source.id;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-3 shrink-0 border-b border-line pb-3.5">
        <BackLink
          href={back}
          title={subjectScope ? msg("materials.components.ModuleNav.subjectMaterials") : msg("materials.components.ModuleNav.learningMaterials")}
          className="inline-flex max-w-full items-center gap-2.5 rounded-md px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-muted transition-colors hover:text-ink"
        >
          <Icon name="arrow_back" size={17} className="shrink-0" />
          <span className={FADE_LABEL}>{subjectScope ? msg("materials.components.ModuleNav.subjectMaterials") : msg("materials.components.ModuleNav.learningMaterials")}</span>
        </BackLink>
      </div>
      <nav
        aria-label={msg("materials.components.ModuleNav.moduleList")}
        className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto"
      >
        {!outline && !failed && (
          <span className={cx("px-2.5 py-2 text-[13px] text-muted", FADE_LABEL)}>{msg("materials.components.ModuleNav.loading")}</span>
        )}
        {scope && outline && outline.length > 0 && (
          <Card padding="none" className="flex flex-col p-1 shadow-xs">
            {outline.map(({ module, items }, index) => {
              const open = !collapsed.has(module.id);
              return (
                <div key={module.id} className={cx(index > 0 && "mt-1 border-t border-line pt-1")}>
                  {/* Cả hàng đầu module bấm được; nút Tạo học liệu không làm đổi trạng thái. */}
                  <div
                    className="flex cursor-pointer items-center gap-0.5 rounded-lg py-1.5 pr-1 pl-2 select-none hover:bg-sunken/60"
                    onClick={() => toggle(module.id)}
                  >
                    <span
                      title={module.title}
                      className={cx(
                        "line-clamp-2 min-w-0 flex-1 text-xs font-semibold text-muted md:group-data-[collapsed]/sidebar:hidden",
                        FADE_LABEL,
                      )}
                    >
                      {module.title}
                    </span>
                    {staff && (staff.kind === "class" || module.canManage) && (
                      <SidebarToolButton
                        icon="add"
                        iconSize={15}
                        label={subjectScope ? msg("materials.components.ModuleNav.createSubjectMaterialIn", { title: String(module.title) }) : msg("materials.components.ModuleNav.createLearningMaterialIn", { title: String(module.title) })}
                        title={subjectScope ? msg("materials.components.ModuleNav.createSubjectMaterial") : msg("materials.components.ModuleNav.createLearningMaterial")}
                        onClick={(event) => {
                          event.stopPropagation();
                          setDialog({ type: "item", module });
                        }}
                      />
                    )}
                    <button
                      type="button"
                      className={CHEVRON}
                      aria-expanded={open}
                      aria-controls={`nav-module-${module.id}`}
                      aria-label={open ? msg("materials.components.ModuleNav.collapse", { title: String(module.title) }) : msg("materials.components.ModuleNav.expand", { title: String(module.title) })}
                      title={open ? msg("materials.components.ModuleNav.collapse2") : msg("materials.components.ModuleNav.expand2")}
                    >
                      <Icon
                        name="expand_more"
                        size={15}
                        className={cx(
                          "transition-transform duration-300 ease-[cubic-bezier(.16,1,.3,1)]",
                          open && "rotate-180",
                        )}
                      />
                    </button>
                  </div>
                  <CollapseBody id={`nav-module-${module.id}`} open={open}>
                    <div className="flex flex-col gap-0.5 pb-0.5">
                      {items.length === 0 && (
                        <span className={cx("px-2.5 py-1 text-[12.5px] text-faint", FADE_LABEL)}>
                          {subjectScope ? msg("materials.components.ModuleNav.noSubjectMaterialsYet") : msg("materials.components.ModuleNav.noLearningMaterialsYet")}</span>
                      )}
                      {items.map((item) => {
                        const active = isActive(item);
                        const editable = !!staff && canEditItem(item) && !(item.kind === "material" && item.material.status === "ARCHIVED");
                        // Quiz đã ngưng mở lại được; học liệu đã lưu trữ khôi phục được (yêu cầu 2026-11-26).
                        const reopenable =
                          !!staff &&
                          (item.kind === "quiz"
                            ? item.quiz.canManage && item.quiz.status === "RETIRED"
                            : item.material.canManage && item.material.status === "ARCHIVED");
                        return (
                          <div key={buildItemKey(item)} className="group/item relative">
                            <Link
                              href={buildItemHref(item, scope)}
                              title={resolveItemTitle(item)}
                              aria-current={active ? "page" : undefined}
                              className={cx(
                                "group relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-semibold whitespace-nowrap transition-colors duration-200",
                                editable && "group-hover/item:pr-16",
                                reopenable && "group-hover/item:pr-10",
                                active
                                  ? "bg-primary-soft text-ink"
                                  : "text-body hover:bg-sunken hover:text-ink",
                              )}
                            >
                              <Icon
                                name={resolveItemIcon(item)}
                                size={17}
                                filled={active}
                                className={cx(
                                  "shrink-0 transition-colors",
                                  active ? "text-primary-ink" : "text-muted group-hover:text-ink",
                                )}
                              />
                              <span className={cx("truncate", FADE_LABEL)}>{resolveItemTitle(item)}</span>
                            </Link>
                            {reopenable && (
                              <span className="absolute top-1/2 right-1.5 hidden -translate-y-1/2 items-center group-hover/item:flex group-focus-within/item:flex">
                                <SidebarToolButton
                                  icon="lock_open"
                                  label={item.kind === "material"
                                    ? msg("materials.components.ModuleNav.restore", { value: String(resolveItemTitle(item)) })
                                    : msg("materials.components.ModuleNav.reopen", { value: String(resolveItemTitle(item)) })}
                                  onClick={() =>
                                    item.kind === "material"
                                      ? void materialApi.restoreMaterial(item.material).then(
                                        () => {
                                          showToast(msg("materials.components.ModuleNav.materialRestored"));
                                          notifyOutlineChanged();
                                        },
                                        () => showErrorToast(msg("materials.components.ModuleNav.couldNotRestoreMaterial")),
                                      )
                                      : void reopen(item.quiz.quizId, scope).then(
                                        () => {
                                          showToast(msg("materials.components.ModuleNav.quizReopened"));
                                          notifyOutlineChanged();
                                        },
                                        () => showErrorToast(msg("materials.components.ModuleNav.couldNotReopenTheQuiz")),
                                      )
                                  }
                                />
                              </span>
                            )}
                            {editable && (
                              <span className="absolute top-1/2 right-1.5 hidden -translate-y-1/2 items-center gap-0.5 group-hover/item:flex group-focus-within/item:flex">
                                <SidebarToolButton
                                  icon="edit"
                                  label={msg("materials.components.ModuleNav.edit", { value: String(resolveItemTitle(item)) })}
                                  onClick={() => setDialog({ type: "item", module, item })}
                                />
                                <SidebarToolButton
                                  icon={resolveRemovalAction(item).icon}
                                  tone="danger"
                                  label={`${resolveRemovalAction(item).label} ${resolveItemTitle(item)}`}
                                  onClick={() => setDialog({ type: "archive", item, active })}
                                />
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </CollapseBody>
                </div>
              );
            })}
          </Card>
        )}
      </nav>
      {dialog?.type === "item" && staff && (
        <ModuleItemDialog
          scope={staff}
          moduleId={dialog.module.id}
          item={dialog.item}
          onClose={() => setDialog(null)}
          onSaved={(message) => {
            setDialog(null);
            showToast(message);
            notifyOutlineChanged();
          }}
        />
      )}
      {dialog?.type === "archive" && (
        <ArchiveItemDialog
          item={
            dialog.item.kind === "material"
              ? { material: dialog.item.material }
              : { quiz: dialog.item.quiz }
          }
          classId={classId}
          onClose={() => setDialog(null)}
          onSaved={(removed) => {
            setDialog(null);
            showToast(describeRemoval(dialog.item), "danger");
            notifyOutlineChanged();
            if (removed && dialog.active && scope) router.push(buildBoardHref(scope));
          }}
        />
      )}
    </div>
  );
}
