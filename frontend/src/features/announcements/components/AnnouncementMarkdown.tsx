"use client";
import Markdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import styles from "../styles/announcements.module.css";
/** Chỉ giữ link http(s), đường dẫn nội bộ "/..." và "#..."; còn lại (javascript:, data:…) bỏ. */
export function sanitizeMarkdownUrl(url: string) {
  return /^(https?:\/\/|\/(?!\/)|#)/i.test(url) && !/[\\\u0000-\u0020]/.test(url) ? url : "";
}
/**
 * Hiện nội dung thông báo dạng Markdown. Chống XSS thêm một lớp sau backend: bỏ HTML thô
 * (skipHtml), lọc cây kết quả (rehype-sanitize), không cho ảnh (tránh ảnh theo dõi từ ngoài) và
 * lọc URL của link.
 */
export function AnnouncementMarkdown({ body }: { body: string }) {
  return (
    <div className={styles.markdown}>
      <Markdown
        skipHtml
        rehypePlugins={[rehypeSanitize]}
        disallowedElements={["img"]}
        urlTransform={sanitizeMarkdownUrl}
        components={{
          a: ({ href, children }) =>
            href ? (
              <a href={href} rel="noopener noreferrer">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
        }}
      >
        {body}
      </Markdown>
    </div>
  );
}
