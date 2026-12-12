"use client";

import { useId, useRef, useState, type InputHTMLAttributes } from "react";
import { cx } from "./cx";
import { Icon } from "./Icon";
import { TextInput } from "./Inputs";
import { msg } from "@/i18n/msg";

type DateInputProps = Omit<InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "defaultValue" | "onChange" | "min" | "max"> & {
  value: string;
  onChange: (value: string) => void;
  onValidityChange?: (valid: boolean) => void;
  /** Ngày hợp lệ nhưng trước {@code min}: form chọn câu báo "đã qua" thay vì "thiếu ngày". */
  onBeforeMinChange?: (beforeMin: boolean) => void;
  min?: string;
  minError?: string;
  max?: string;
  /** Ngày hợp lệ nhưng sau {@code max}: câu báo khoảng ngày thay cho câu sai định dạng. */
  maxError?: string;
  invalid?: boolean;
  wrapperClassName?: string;
  "data-testid"?: string;
};

function formatDate(value: string): string {
  return value ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}` : "";
}

function parseDate(text: string): string {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!match) return "";
  const [, day, month, year] = match;
  const iso = `${year}-${month}-${day}`;
  const date = new Date(`${iso}T00:00:00Z`);
  if (year === "0000" || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== iso) return "";
  return iso;
}

/** Hiển thị ngày cố định; chỉ chuyển ngày ISO hợp lệ hoặc rỗng cho form/API. */
export function DateInput({ value, onChange, onValidityChange, onBeforeMinChange, min, minError, max, maxError, invalid,
  disabled, readOnly, wrapperClassName, "aria-describedby": describedBy, ...props }: DateInputProps) {
  const errorId = useId();
  const nativeInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState({ value, text: formatDate(value) });
  if (draft.value !== value) setDraft({ value, text: formatDate(value) });
  const text = draft.value === value ? draft.text : formatDate(value);
  const date = parseDate(text);
  const isBeforeMin = !!date && !!min && date < min;
  const isAfterMax = !!date && !!max && date > max;
  const dateInvalid = text !== "" && (!date || isBeforeMin || isAfterMax);

  function updateDate(nextText: string) {
    const parsed = parseDate(nextText);
    const iso = (min && parsed < min) || (max && parsed > max) ? "" : parsed;
    setDraft({ value: iso, text: nextText });
    onValidityChange?.(nextText === "" || iso !== "");
    onBeforeMinChange?.(!!parsed && !!min && parsed < min);
    onChange(iso);
  }

  function openCalendar() {
    const input = nativeInput.current;
    if (!input || disabled || readOnly) return;
    try {
      if (input.showPicker) input.showPicker();
      else input.click();
    } catch {
      // Một số trình duyệt có API nhưng không cho mở picker trong ngữ cảnh hiện tại.
      input.click();
    }
  }

  return (
    <div className={cx("relative min-w-0", wrapperClassName)}>
      <TextInput
        size={10}
        {...props}
        type="text"
        value={text}
        disabled={disabled}
        readOnly={readOnly}
        placeholder="dd/MM/yyyy"
        maxLength={10}
        invalid={invalid || dateInvalid}
        aria-describedby={[describedBy, dateInvalid && errorId].filter(Boolean).join(" ") || undefined}
        onChange={(event) => updateDate(event.target.value)}
        onKeyDown={(event) => {
          props.onKeyDown?.(event);
          if (!event.defaultPrevented && event.altKey && event.key === "ArrowDown") {
            event.preventDefault();
            openCalendar();
          }
        }}
        suffix={<button type="button" aria-label={msg("shared.ui.DateInput.pickADateFromThe")} disabled={disabled || readOnly}
          data-testid={props["data-testid"] ? `${props["data-testid"]}-calendar` : undefined}
          onClick={openCalendar}
          className="flex size-7 items-center justify-center rounded text-muted hover:bg-sunken focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed">
          <Icon name="calendar_month" size={18} />
        </button>}
      />
      <input ref={nativeInput} type="date" value={value} min={min} max={max}
        disabled={disabled || readOnly} tabIndex={-1} aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 size-px opacity-0"
        onChange={(event) => updateDate(formatDate(event.target.value))} />
      {dateInvalid && <p id={errorId} role="alert" className="mt-1.5 text-xs text-danger">
        {isBeforeMin && minError ? minError : isAfterMax && maxError ? maxError
          : msg("shared.ui.DateInput.enterAValidDateIn")}</p>}
    </div>
  );
}
