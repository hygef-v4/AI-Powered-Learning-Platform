"use client";

import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Dialog, Icon, cx } from "@/shared/ui";
import {
  diagramTypeLabels,
  encodeSvgDataUri,
  type Align,
  type DocumentBlock,
  type DocumentModel,
  type ListItem,
  type Run,
} from "./types";
import { msg } from "@/i18n/msg";

export type ImageUrl = (blockId: string) => string | null;

/** Cỡ chữ tiêu đề dùng chung cho trang xem và trang soạn để hai bên trông như nhau. */
export const HEADING_CLASS: Record<string, string> = {
  TITLE: "text-[26px] leading-tight font-bold text-ink",
  SUBTITLE: "text-base text-muted",
  H1: "text-[21px] leading-snug font-bold text-ink",
  H2: "text-lg leading-snug font-bold text-ink",
  H3: "text-base font-bold text-ink",
  H4: "text-[15px] font-semibold italic text-ink",
  H5: "text-sm font-semibold text-ink",
  H6: "text-sm italic text-body",
};

export const PARAGRAPH_CLASS = "text-sm leading-[1.65] text-ink";

export const ALIGN_CLASS: Record<Align, string> = {
  LEFT: "text-left", CENTER: "text-center", RIGHT: "text-right", JUSTIFY: "text-justify",
};

export function alignClass(align: Align | undefined): string {
  return align ? ALIGN_CLASS[align] : "";
}

/** Kiểu chữ của một đoạn: đậm, nghiêng, mã theo lớp; gạch chân, gạch ngang, màu chữ, màu tô nền theo style. */
export function runClass(run: Run | undefined): string {
  return cx(run?.bold && "font-bold", run?.italic && "italic", run?.code && "font-mono text-[13px]");
}

export function runStyle(run: Run | undefined): CSSProperties {
  const lines = [run?.underline && "underline", run?.strike && "line-through"].filter(Boolean).join(" ");
  return {
    ...(lines ? { textDecorationLine: lines } : {}),
    ...(run?.color ? { color: run.color, "--run-color": run.color } : {}),
    ...(run?.highlight ? { backgroundColor: run.highlight, "--run-highlight": run.highlight } : {}),
  } as CSSProperties;
}

/** Thuộc tính đánh dấu màu do người viết chọn, để globals.css chỉnh độ sáng ở theme tối. */
function runColorAttributes(run: Run): Record<string, string> {
  return {
    ...(run.color ? { "data-color": run.color } : {}),
    ...(run.highlight ? { "data-highlight": run.highlight } : {}),
  };
}

export function RunsView({ runs }: { runs: Run[] | undefined }) {
  return (
    <>
      {(runs ?? []).map((run, index) => {
        const style = runStyle(run);
        const plain = !run.bold && !run.italic && !run.code && Object.keys(style).length === 0;
        return plain ? <Fragment key={index}>{run.text}</Fragment>
          : (
            <span key={index} className={cx(runClass(run), run.code && "rounded bg-shell px-1")} style={style}
              {...runColorAttributes(run)}>
              {run.text}
            </span>
          );
      })}
    </>
  );
}

function ListView({ ordered, items, align }: { ordered?: boolean; items: ListItem[]; align?: Align }) {
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag className={cx(ordered ? "list-decimal" : "list-disc", "pl-6", PARAGRAPH_CLASS, alignClass(align))}>
      {items.map((item, index) => (
        <li key={index} style={{ marginLeft: `${(item.level ?? 0) * 24}px` }} className="whitespace-pre-wrap">
          <RunsView runs={item.runs} />
        </li>
      ))}
    </Tag>
  );
}

/** Chú thích dưới ảnh, sơ đồ (lưu ở {@code alt}). */
function Caption({ children }: { children: ReactNode }) {
  return <figcaption className="text-center text-xs text-muted italic">{children}</figcaption>;
}

/** Một block chỉ đọc; ảnh mở qua {@code imageUrl}, sơ đồ hiện ảnh SVG xem trước, bấm vào thì vẽ (nếu được). */
export function BlockView({ block, imageUrl, previewUrl, onOpenDiagram }: {
  block: DocumentBlock;
  imageUrl?: ImageUrl;
  previewUrl?: string | null;
  onOpenDiagram?: (blockId: string) => void;
}) {
  switch (block.type) {
    case "HEADING":
      return <p className={cx(HEADING_CLASS[block.content.style] ?? HEADING_CLASS.H1, alignClass(block.content.align))}>{block.content.runs ? <RunsView runs={block.content.runs} /> : block.content.text}</p>;
    case "PARAGRAPH":
      return <p className={cx("whitespace-pre-wrap", PARAGRAPH_CLASS, alignClass(block.content.align))}><RunsView runs={block.content.runs} /></p>;
    case "LIST":
      return <ListView ordered={block.content.ordered} items={block.content.items} align={block.content.align} />;
    case "TABLE":
      return (
        <div className="overflow-x-auto">
          <table className={cx("w-full border-collapse text-[13px]", block.content.widths && "table-fixed")}>
            {block.content.widths && <colgroup>{block.content.widths.map((width, c) => <col key={c} style={{ width: `${width}%` }} />)}</colgroup>}
            <tbody>
              {block.content.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => {
                    const Cell = block.content.headerRow && r === 0 ? "th" : "td";
                    return (
                      <Cell key={c} className={cx("border border-line-strong px-2.5 py-1.5 align-top whitespace-pre-wrap", alignClass(cell.align) || "text-left", Cell === "th" && "bg-canvas font-semibold")}>
                        {/* Ô trống vẫn cao một dòng, hàng không bị xẹp. */}
                        <span className="block min-h-[1.4em]"><RunsView runs={cell.runs} /></span>
                      </Cell>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "IMAGE": {
      const src = previewUrl ?? (block.content.hasFile ? imageUrl?.(block.id) : null);
      return (
        <figure className="flex flex-col items-center gap-1">
          {src ? (
            // Ảnh riêng tư qua link tải có hạn của U03, không qua tối ưu ảnh của Next.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt={block.content.alt ?? ""} style={{ width: block.content.width ? `${block.content.width}px` : undefined }} className="max-w-full" />
          ) : (
            <span className="flex w-full items-center justify-center rounded-lg border border-dashed border-line-strong p-6 text-muted"><Icon name="upload_file" size={20} /></span>
          )}
          {block.content.alt && <Caption>{block.content.alt}</Caption>}
        </figure>
      );
    }
    case "DIAGRAM":
      return <DiagramFigure block={block} onOpenDiagram={onOpenDiagram} />;
  }
}

const DIAGRAM_ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3];

/**
 * Khung vẽ như bản demo (yêu cầu 2026-10-22): rộng hết trang, viền đứt, bấm vào là mở Draw.io; đã vẽ thì hiện hình.
 * Khung sơ đồ luôn theo theme sáng vì ảnh Draw.io nền trong suốt, nét đen không đọc được trên giao diện tối. Chỉ đọc (trang
 * chấm, lịch sử) thì bấm vào để phóng to (yêu cầu 2026-12-01).
 */
function DiagramFigure({ block, onOpenDiagram }: {
  block: Extract<DocumentBlock, { type: "DIAGRAM" }>;
  onOpenDiagram?: (blockId: string) => void;
}) {
  const [zooming, setZooming] = useState(false);
  const svg = block.content.svgPreview;
  // Sơ đồ nhập từ tệp Word chỉ có ảnh PNG thật của sơ đồ: hiện ảnh đó (yêu cầu 2026-11-27).
  const png = svg ? undefined : block.content.pngPreview;
  const src = svg ? encodeSvgDataUri(svg) : png;
  const drawn = !!src;
  const alt = block.content.alt || diagramTypeLabels[block.content.diagramType];
  return (
    <figure className="flex flex-col gap-1">
      <button type="button" onClick={() => (onOpenDiagram ? onOpenDiagram(block.id) : setZooming(true))}
        disabled={!onOpenDiagram && !drawn} data-theme={drawn ? "light" : undefined}
        aria-label={onOpenDiagram ? (drawn ? msg("shared.document.DocumentViewer.editDiagram") : msg("shared.document.DocumentViewer.drawDiagram"))
          : drawn ? msg("shared.document.DocumentViewer.enlargeDiagram") : undefined}
        className={cx("flex min-h-60 w-full items-center justify-center overflow-hidden rounded-lg p-0 transition-colors",
          drawn ? "bg-white" : "bg-canvas",
          onOpenDiagram ? "cursor-pointer border-2 border-dashed border-line-strong hover:border-primary"
            : drawn ? "cursor-zoom-in border border-line hover:border-primary" : "cursor-default border-2 border-dashed border-line-strong")}>
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={alt} className="mx-auto block h-auto max-h-[560px] max-w-full p-3" />
        ) : (
          <span className="flex flex-col items-center gap-2 text-[13px] text-muted">
            <svg aria-hidden width={40} height={40} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /><path d="M10 6.5h4a2 2 0 0 1 2 2V14" />
            </svg>
            {onOpenDiagram ? msg("shared.document.DocumentViewer.drawDiagram") : msg("shared.document.DocumentViewer.noDiagramYet")}
          </span>
        )}
      </button>
      {block.content.alt && <Caption>{block.content.alt}</Caption>}
      {zooming && src && <DiagramZoomDialog src={src} alt={alt} onClose={() => setZooming(false)} />}
    </figure>
  );
}


/** Popup toàn màn hình để chấm sơ đồ lớn: nút +/− đổi tỉ lệ, giữ Space rồi kéo chuột để di chuyển (yêu cầu 2026-12-01). */
function DiagramZoomDialog({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const [zoom, setZoom] = useState(1);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Space không bấm nút đang focus hay cuộn trang khi đang giữ để kéo.
    const onDown = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      event.preventDefault();
      setSpaceHeld(true);
    };
    const release = () => {
      setSpaceHeld(false);
      drag.current = null;
      setDragging(false);
    };
    const onUp = (event: KeyboardEvent) => {
      if (event.code === "Space") release();
    };
    // Rời cửa sổ khi đang giữ Space thì không nhận được keyup: thả trạng thái kéo luôn.
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", release);
    };
  }, []);
  const stepZoom = (direction: number) => setZoom((current) => {
    const index = DIAGRAM_ZOOMS.indexOf(current);
    return DIAGRAM_ZOOMS[Math.min(DIAGRAM_ZOOMS.length - 1, Math.max(0, index + direction))]!;
  });
  const zoomButton = "rounded-md border border-line px-2.5 py-1 text-sm text-body hover:bg-line-strong disabled:opacity-40";
  return (
    <Dialog open title={alt} size="full" onClose={onClose}>
      <div className="flex shrink-0 items-center justify-end gap-1">
        <span className="mr-auto text-xs text-muted">{msg("shared.document.DocumentViewer.holdSpaceToPan")}</span>
        <button type="button" className={zoomButton} aria-label={msg("shared.document.DocumentViewer.zoomOut")}
          disabled={zoom <= DIAGRAM_ZOOMS[0]!} onClick={() => stepZoom(-1)}>−</button>
        <span className="w-12 text-center text-sm tabular-nums text-muted">{Math.round(zoom * 100)}%</span>
        <button type="button" className={zoomButton} aria-label={msg("shared.document.DocumentViewer.zoomIn")}
          disabled={zoom >= DIAGRAM_ZOOMS.at(-1)!} onClick={() => stepZoom(1)}>+</button>
      </div>
      <div ref={viewport} data-theme="light" data-testid="diagram-zoom-viewport"
        className={cx("min-h-0 flex-1 overflow-auto rounded-md border border-line bg-white", spaceHeld && (dragging ? "cursor-grabbing" : "cursor-grab"))}
        onPointerDown={(event) => {
          if (!spaceHeld || !viewport.current) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture?.(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY, left: viewport.current.scrollLeft, top: viewport.current.scrollTop };
          setDragging(true);
        }}
        onPointerMove={(event) => {
          if (!drag.current || !viewport.current) return;
          viewport.current.scrollLeft = drag.current.left - (event.clientX - drag.current.x);
          viewport.current.scrollTop = drag.current.top - (event.clientY - drag.current.y);
        }}
        onPointerUp={() => {
          drag.current = null;
          setDragging(false);
        }}
        onPointerCancel={() => {
          drag.current = null;
          setDragging(false);
        }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} draggable={false} data-testid="diagram-zoom-image" className="block h-auto max-w-none select-none"
          style={{ width: `${zoom * 100}%` }} />
      </div>
    </Dialog>
  );
}
/**
 * Tài liệu chỉ đọc; block của người soạn có thể làm nhạt khi xem bài làm. {@code previews}: id block ảnh → URL ảnh
 * chưa lưu (ví dụ hình cắt trong bản xem trước nhập đề).
 */
export function DocumentViewer({ document, imageUrl, previews, markTeacherBlocks = false, empty = msg("shared.document.DocumentViewer.emptyDocument") }: {
  document: DocumentModel;
  imageUrl?: ImageUrl;
  previews?: Record<string, string>;
  markTeacherBlocks?: boolean;
  empty?: string;
}) {
  if (document.blocks.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <div className="flex flex-col gap-3">
      {document.blocks.map((block) => (
        <div key={block.id} className={markTeacherBlocks && block.origin === "TEACHER" && block.type !== "HEADING" ? "opacity-70" : undefined}>
          <BlockView block={block} imageUrl={imageUrl} previewUrl={previews?.[block.id]} />
        </div>
      ))}
    </div>
  );
}
