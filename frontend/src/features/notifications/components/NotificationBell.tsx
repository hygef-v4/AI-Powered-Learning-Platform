"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "@/features/identity/hooks/SessionProvider";
import { Icon } from "@/shared/ui/Icon";
import { notificationsApi } from "../api";
import { NotificationPopup } from "./NotificationPopup";
import styles from "../styles/notifications.module.css";
import { msg } from "@/i18n/msg";
const FALLBACK_POLL_MS = 30000;
export function NotificationBell() {
  const session = useSession();
  // key theo tài khoản và role: đăng nhập tài khoản khác thì dựng lại chuông, đóng luồng SSE cũ,
  // không giữ số đếm của người trước.
  return session.status === "authenticated" ? (
    <Bell key={`${session.profile.accountId}:${session.profile.role}`} />
  ) : null;
}
function Bell() {
  const [count, setCount] = useState(0);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // Mọi nguồn báo thay đổi (SSE, poll, mở popup, đánh dấu đã đọc) chỉ tăng revision; effect bên
  // dưới và popup đọc lại theo revision.
  const handleRefresh = useCallback(() => setRevision((r) => r + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    void notificationsApi
      .countUnread(controller.signal)
      .then((data) => {
        setCount(data.count);
        setFailed(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    let stopped = false;
    let stream: EventSource | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    // Luồng SSE đang mở thì máy chủ tự báo thay đổi; chỉ hỏi định kỳ khi luồng đứt.
    let connected = false;
    let reconnecting = false;
    function connect() {
      if (stopped || typeof EventSource === "undefined") return;
      stream = new EventSource("/api/v1/me/notifications/events", { withCredentials: true });
      const syncPermission = () => {
        attempts = 0;
        connected = true;
        handleRefresh();
      };
      stream.onopen = () => {
        connected = true;
        // Thông báo phát ra trong lúc mất kết nối không được gửi lại.
        if (reconnecting) handleRefresh();
        reconnecting = false;
      };
      stream.onmessage = syncPermission;
      stream.addEventListener("notification-changed", syncPermission);
      stream.onerror = () => {
        // Tự đóng và nối lại với thời gian chờ tăng dần 1, 2, 4… tối đa 30 giây, để server đang
        // lỗi không bị mọi tab gọi dồn dập.
        stream?.close();
        connected = false;
        reconnecting = true;
        handleRefresh();
        if (!stopped)
          timer = setTimeout(connect, Math.min(30000, 1000 * 2 ** Math.min(attempts++, 5)));
      };
    }
    connect();
    const isTabVisible = () => document.visibilityState === "visible";
    const fallback = setInterval(() => {
      if (!connected && isTabVisible()) handleRefresh();
    }, FALLBACK_POLL_MS);
    const handleVisibilityChange = () => {
      if (!connected && isTabVisible()) handleRefresh();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      stopped = true;
      stream?.close();
      if (timer) clearTimeout(timer);
      clearInterval(fallback);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [handleRefresh]);
  useEffect(() => {
    if (!open) return;
    const closeOnOutside = (e: PointerEvent) => {
      if (e.target instanceof Node && !host.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutside);
    return () => document.removeEventListener("pointerdown", closeOnOutside);
  }, [open]);
  function handleClose() {
    setOpen(false);
    button.current?.focus();
  }
  return (
    <div ref={host} className={styles.host}>
      <button
        ref={button}
        data-testid="notification-bell"
        type="button"
        aria-label={
          failed ? msg("notifications.components.NotificationBell.notificationsUnreadCountNotLoaded") : msg("notifications.components.NotificationBell.notificationsUnread", { count: String(count) })
        }
        aria-expanded={open}
        aria-controls={open ? "notification-popup" : undefined}
        className={styles.bell}
        onClick={() => {
          setOpen((value) => !value);
          handleRefresh();
        }}
      >
        <Icon name="notifications" />
        {count > 0 && <span className={styles.count}>{count > 99 ? "99+" : count}</span>}
      </button>
      {open && (
        <NotificationPopup
          count={count}
          revision={revision}
          onChanged={handleRefresh}
          onClose={handleClose}
        />
      )}
    </div>
  );
}
