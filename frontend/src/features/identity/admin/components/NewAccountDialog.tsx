"use client";

import { useId, useState, type FormEvent } from "react";
import { ApiError } from "@/shared/api/client";
import type { Role } from "@/shared/auth/roles";
import { isValidStudentCode, normalizeStudentCode, STUDENT_CODE_FORMAT_MESSAGE } from "@/shared/studentCode";
import { Alert } from "@/shared/ui/Alert";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { Field, Select, TextInput } from "@/shared/ui/Inputs";
import { ROLE_LABELS } from "../../model/types";
import { createAccount } from "../api";
import { ADMIN_ERROR_LABELS } from "../model/labels";
import { msg } from "@/i18n/msg";

/** Họ tên 1-150 ký tự sau khi cắt khoảng trắng (U01 domain-entities, `displayName`). */
const DISPLAY_NAME_MAX = 150;

const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const ROLES: Role[] = ["STUDENT", "TEACHER", "SUBJECT_MANAGER", "ADMIN"];

/**
 * Popup New Account (UC 09, design `a03`): email trường, họ tên, vai trò, MSSV khi là sinh viên (BR-U01-103). Tài khoản ở
 * trạng thái chờ kích hoạt, không mật khẩu, không gửi email (BR-U01-10); người dùng tự kích hoạt.
 */
export function NewAccountDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const formId = useId();
  const emailId = useId();
  const nameId = useId();
  const roleId = useId();
  const codeId = useId();
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [role, setRole] = useState<Role>("STUDENT");
  const [studentCode, setStudentCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [fieldError, setFieldError] = useState<{ email?: string; name?: string; studentCode?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const student = role === "STUDENT";

  function chooseRole(next: Role) {
    setRole(next);
    if (next !== "STUDENT") setStudentCode("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const code = normalizeStudentCode(studentCode);
    const errors = {
      email: EMAIL_FORMAT.test(email.trim()) ? undefined : msg("identity.admin.components.NewAccountDialog.invalidEmail"),
      name: displayName.trim().length === 0 ? msg("identity.admin.components.NewAccountDialog.enterTheFullName")
        : displayName.trim().length > DISPLAY_NAME_MAX ? msg("identity.admin.components.NewAccountDialog.fullNameTooLong")
          : undefined,
      studentCode: !student ? undefined
        : !code ? msg("identity.admin.components.NewAccountDialog.enterTheStudentId")
          : isValidStudentCode(code) ? undefined : STUDENT_CODE_FORMAT_MESSAGE,
    };
    setFieldError(errors);
    if (errors.email || errors.name || errors.studentCode) return;
    setBusy(true);
    setError(null);
    try {
      await createAccount(email.trim(), displayName.trim(), role, student ? code : undefined);
      onCreated();
    } catch (e) {
      const code = e instanceof ApiError ? e.problem.code : undefined;
      if (code === "INVALID_DISPLAY_NAME") setFieldError({ name: msg("identity.admin.components.NewAccountDialog.fullNameTooLong") });
      else setError((code && ADMIN_ERROR_LABELS[code]) ?? msg("identity.admin.components.NewAccountDialog.couldNotCreateTheAccount"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      title={msg("identity.admin.components.NewAccountDialog.addAccount")}
      icon="person_add"
      onClose={onClose}
      footer={
        <>
          <Button type="submit" form={formId} variant="primary" icon="person_add" disabled={busy}>
            {msg("identity.admin.components.NewAccountDialog.addAccount")}</Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-3.5">
        <Field
          label={msg("identity.admin.components.NewAccountDialog.schoolEmail")}
          htmlFor={emailId}
          required
          error={fieldError.email}
        >
          <TextInput
            id={emailId}
            type="email"
            value={email}
            invalid={!!fieldError.email}
            placeholder="masv@fpt.edu.vn"
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Field label={msg("identity.admin.components.NewAccountDialog.fullName")} htmlFor={nameId} required error={fieldError.name}>
          <TextInput id={nameId} value={displayName} maxLength={DISPLAY_NAME_MAX} invalid={!!fieldError.name} onChange={(e) => setDisplayName(e.target.value)} />
        </Field>
        <Field label={msg("identity.admin.components.NewAccountDialog.role")} htmlFor={roleId} required>
          <Select id={roleId} value={role} onChange={(e) => chooseRole(e.target.value as Role)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </Select>
        </Field>
        {student && (
          <Field label={msg("identity.admin.components.NewAccountDialog.studentId")} htmlFor={codeId} required error={fieldError.studentCode}>
            <TextInput
              id={codeId}
              value={studentCode}
              invalid={!!fieldError.studentCode}
              placeholder="SE123456"
              autoComplete="off"
              data-testid="new-account-student-code-input"
              onChange={(e) => setStudentCode(e.target.value)}
              onBlur={() => setStudentCode(normalizeStudentCode(studentCode))}
            />
          </Field>
        )}
        {error && (
          <Alert tone="danger" role="alert">
            {error}
          </Alert>
        )}
      </form>
    </Dialog>
  );
}
