"use client";

import Link from "next/link";
import { formatDateTime } from "@/features/groups/model/format";
import { ButtonLink, Pill } from "@/shared/ui";
import { useMyGroupDoc } from "../hooks/useMyGroupDoc";
import { msg } from "@/i18n/msg";

/** Nội dung thẻ Làm bài của bài nhóm, như bài cá nhân: dòng bản nộp của nhóm (nếu đã nộp) và nút mở tài liệu nhóm. */
export function OpenGroupWorkButton({ assignmentId, publishedGroupReceipt }: {
  assignmentId: string; classId: string; publishedGroupReceipt?: string | null;
}) {
  const { view, message } = useMyGroupDoc(assignmentId);

  const submission = view?.lastSubmission;
  const priorReceipt = publishedGroupReceipt && publishedGroupReceipt !== submission?.receiptHash
    ? <dl className="space-y-1 text-[13px]">
      <dt>{msg("groupdocs.components.OpenGroupWorkButton.submissionReceipt")}</dt>
      <dd className="break-all font-mono text-xs text-muted">{publishedGroupReceipt}</dd>
    </dl>
    : null;
  if (!view) return priorReceipt ?? (message ? <p className="text-[13px] text-muted">{message}</p> : null);
  const href = `/group-docs/${encodeURIComponent(view.documentId)}`;
  return (
    <>
      {priorReceipt}
      {submission && (
        <ul aria-label={msg("groupdocs.components.OpenGroupWorkButton.submission")} className="-mx-2 flex flex-col">
          <li>
            <Link href={href} className="row-interactive flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-[13px] hover:bg-shell">
              <span className="font-mono text-xs text-muted">{formatDateTime(submission.submittedAt)}</span>
              <Pill tone={submission.late ? "accent" : "success"}>{submission.late ? msg("groupdocs.components.OpenGroupWorkButton.submittedLate") : msg("groupdocs.components.OpenGroupWorkButton.submitted")}</Pill>
            </Link>
          </li>
        </ul>
      )}
      <ButtonLink href={href} variant="primary">{msg("groupdocs.components.OpenGroupWorkButton.openGroupDocument")}</ButtonLink>
    </>
  );
}
