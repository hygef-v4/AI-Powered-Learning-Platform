"use client";

import { useEffect, useRef, useState, type CSSProperties, type ElementType } from "react";
import styles from "../landing.module.css";

/** `true` từ lần đầu phần tử lọt vào khung nhìn (một chiều, không tắt lại khi cuộn đi). */
export function useSeenOnce<T extends Element>(threshold = 0.35) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = ref.current;
    // Không có IntersectionObserver thì giữ trạng thái tĩnh: nội dung vẫn hiện đủ, chỉ không có hiệu ứng.
    if (!node || seen || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setSeen(true);
        observer.disconnect();
      }
    }, { threshold });
    observer.observe(node);
    return () => observer.disconnect();
  }, [seen, threshold]);
  return [ref, seen] as const;
}

/**
 * Câu lớn chuyển dần từ màu mờ sang màu chữ đậm theo từng từ khi người đọc cuộn qua, như giảng viên đọc tới đâu sáng tới
 * đó. Toàn bộ câu vẫn có sẵn trong HTML cho máy tìm kiếm và trình đọc màn hình; tắt chuyển động thì hiện đậm ngay.
 */
export function InkReveal({
  text,
  as: Tag = "p",
  id,
  className,
  off = "var(--c-line-strong)",
  on = "var(--c-ink)",
}: {
  text: string;
  as?: ElementType;
  id?: string;
  className?: string;
  off?: string;
  on?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const [lit, setLit] = useState(0);
  const words = text.split(" ");
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let frame = 0;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      frame = requestAnimationFrame(() => setLit(words.length));
      return () => cancelAnimationFrame(frame);
    }
    const update = () => {
      const box = node.getBoundingClientRect();
      const view = window.innerHeight;
      const progress = (view * 0.88 - box.top) / (box.height + view * 0.3);
      setLit(Math.round(Math.min(1, Math.max(0, progress)) * words.length));
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [words.length]);
  return (
    <Tag ref={ref} id={id} className={className} style={{ "--ink-off": off, "--ink-on": on } as CSSProperties}>
      {words.map((word, index) => (
        <span key={index} className={styles.inkWord} data-on={index < lit ? "" : undefined}>
          {word}
          {index < words.length - 1 ? " " : ""}
        </span>
      ))}
    </Tag>
  );
}
