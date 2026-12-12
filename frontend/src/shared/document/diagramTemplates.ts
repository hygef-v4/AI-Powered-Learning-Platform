import type { DiagramTemplate, DiagramType } from "./types";

/**
 * Mẫu sơ đồ chèn từ thanh công cụ (yêu cầu 2026-11-27): mỗi mẫu là vài hình UML tối thiểu. Một mô tả hình sinh ra cả XML
 * Draw.io (để sửa tiếp) lẫn SVG xem trước (để khung sơ đồ hiện hình ngay, chưa cần mở Draw.io). Lưu trong Draw.io thì
 * ảnh xem trước được Draw.io xuất lại.
 */
type Shape =
  | { kind: "rect" | "round" | "ellipse" | "diamond" | "component" | "store" | "node" | "package"; id: string; x: number; y: number; w: number; h: number; label: string;
      /** Hình nằm trong hình khác (vd. bước trong làn bơi): Draw.io kéo hình cha thì hình con đi theo. */
      parent?: string }
  | { kind: "lane"; id: string; x: number; y: number; w: number; h: number; label: string }
  | { kind: "actor"; id: string; x: number; y: number; w: number; h: number; label: string }
  | { kind: "start" | "end"; id: string; x: number; y: number; w: number; h: number }
  | { kind: "frame"; id: string; x: number; y: number; w: number; h: number; label: string }
  | { kind: "classBox"; id: string; x: number; y: number; w: number; h: number; label: string; attributes: string[]; operations: string[] }
  | { kind: "lifeline"; id: string; x: number; y: number; w: number; h: number; label: string };

/** Cạnh nối hai hình; {@code points} là đầu và cuối của cạnh, dùng cho cả SVG xem trước lẫn điểm nối trong Draw.io. */
type Edge = { id: string; source: string; target: string; points: [number, number, number, number]; label?: string; dashed?: boolean;
  arrow?: "open" | "block" | "none" };

/** {@code diagramType}: loại lưu khi chèn; mẫu thêm không có loại riêng thì lưu OTHER, loại thật đọc từ đề và rubric. */
type Template = { width: number; height: number; shapes: Shape[]; edges: Edge[]; diagramType?: DiagramType };

const STROKE = "#1f2937";
const FILL = "#ffffff";
const FONT = "font-family=\"Helvetica, Arial, sans-serif\" font-size=\"12\" fill=\"#111827\"";

const TEMPLATES: Record<DiagramTemplate, Template> = {
  USE_CASE: {
    width: 440, height: 220,
    shapes: [
      { kind: "actor", id: "actor", x: 20, y: 70, w: 30, h: 60, label: "Actor" },
      { kind: "frame", id: "system", x: 130, y: 10, w: 290, h: 200, label: "System" },
      { kind: "ellipse", id: "uc1", x: 200, y: 50, w: 150, h: 50, label: "Use case 1" },
      { kind: "ellipse", id: "uc2", x: 200, y: 130, w: 150, h: 50, label: "Use case 2" },
    ],
    edges: [
      { id: "e1", source: "actor", target: "uc1", points: [55, 95, 200, 75], arrow: "none" },
      { id: "e2", source: "actor", target: "uc2", points: [55, 105, 200, 155], arrow: "none" },
    ],
  },
  CLASS: {
    width: 440, height: 150,
    shapes: [
      { kind: "classBox", id: "a", x: 10, y: 10, w: 160, h: 120, label: "ClassA", attributes: ["- id: int", "- name: String"], operations: ["+ getName(): String"] },
      { kind: "classBox", id: "b", x: 270, y: 10, w: 160, h: 120, label: "ClassB", attributes: ["- id: int"], operations: ["+ update(): void"] },
    ],
    edges: [{ id: "e1", source: "a", target: "b", points: [170, 70, 270, 70], label: "1..*", arrow: "open" }],
  },
  SEQUENCE: {
    width: 400, height: 230,
    shapes: [
      { kind: "lifeline", id: "l1", x: 20, y: 10, w: 120, h: 210, label: ":ObjectA" },
      { kind: "lifeline", id: "l2", x: 260, y: 10, w: 120, h: 210, label: ":ObjectB" },
    ],
    edges: [
      { id: "m1", source: "l1", target: "l2", points: [80, 90, 320, 90], label: "1: request()", arrow: "block" },
      { id: "m2", source: "l2", target: "l1", points: [320, 150, 80, 150], label: "2: response", dashed: true, arrow: "open" },
    ],
  },
  ACTIVITY: {
    width: 220, height: 330,
    shapes: [
      { kind: "start", id: "s", x: 95, y: 10, w: 30, h: 30 },
      { kind: "round", id: "a1", x: 50, y: 70, w: 120, h: 40, label: "Action 1" },
      { kind: "diamond", id: "d", x: 85, y: 140, w: 50, h: 50, label: "" },
      { kind: "round", id: "a2", x: 50, y: 220, w: 120, h: 40, label: "Action 2" },
      { kind: "end", id: "f", x: 95, y: 290, w: 30, h: 30 },
    ],
    edges: [
      { id: "e1", source: "s", target: "a1", points: [110, 40, 110, 70], arrow: "open" },
      { id: "e2", source: "a1", target: "d", points: [110, 110, 110, 140], arrow: "open" },
      { id: "e3", source: "d", target: "a2", points: [110, 190, 110, 220], label: "[ok]", arrow: "open" },
      { id: "e4", source: "a2", target: "f", points: [110, 260, 110, 290], arrow: "open" },
    ],
  },
  ER: {
    width: 440, height: 110,
    shapes: [
      { kind: "rect", id: "e1", x: 10, y: 30, w: 110, h: 50, label: "Entity A" },
      { kind: "diamond", id: "r", x: 170, y: 15, w: 100, h: 80, label: "Relates" },
      { kind: "rect", id: "e2", x: 320, y: 30, w: 110, h: 50, label: "Entity B" },
    ],
    edges: [
      { id: "l1", source: "e1", target: "r", points: [120, 55, 170, 55], label: "1", arrow: "none" },
      { id: "l2", source: "r", target: "e2", points: [270, 55, 320, 55], label: "N", arrow: "none" },
    ],
  },
  COMPONENT: {
    width: 440, height: 110,
    shapes: [
      { kind: "component", id: "c1", x: 10, y: 25, w: 150, h: 60, label: "Component A" },
      { kind: "component", id: "c2", x: 280, y: 25, w: 150, h: 60, label: "Component B" },
    ],
    edges: [{ id: "e1", source: "c1", target: "c2", points: [160, 55, 280, 55], label: "«use»", dashed: true, arrow: "open" }],
  },
  STATE: {
    width: 460, height: 90,
    shapes: [
      { kind: "start", id: "s", x: 10, y: 30, w: 30, h: 30 },
      { kind: "round", id: "st1", x: 80, y: 20, w: 120, h: 50, label: "State 1" },
      { kind: "round", id: "st2", x: 260, y: 20, w: 120, h: 50, label: "State 2" },
      { kind: "end", id: "f", x: 420, y: 30, w: 30, h: 30 },
    ],
    edges: [
      { id: "e1", source: "s", target: "st1", points: [40, 45, 80, 45], arrow: "open" },
      { id: "e2", source: "st1", target: "st2", points: [200, 45, 260, 45], label: "event", arrow: "open" },
      { id: "e3", source: "st2", target: "f", points: [380, 45, 420, 45], arrow: "open" },
    ],
  },
  // Context diagram kiểu Wiegers: cả hệ thống là một hình tròn, thực thể ngoài là hình chữ nhật, luồng có nhãn.
  CONTEXT: {
    width: 460, height: 160, diagramType: "OTHER",
    shapes: [
      { kind: "rect", id: "ext1", x: 10, y: 55, w: 110, h: 50, label: "External entity" },
      { kind: "ellipse", id: "sys", x: 175, y: 30, w: 110, h: 100, label: "System" },
      { kind: "rect", id: "ext2", x: 340, y: 55, w: 110, h: 50, label: "External system" },
    ],
    edges: [
      { id: "f1", source: "ext1", target: "sys", points: [120, 70, 177, 70], label: "request", arrow: "block" },
      { id: "f2", source: "sys", target: "ext1", points: [177, 95, 120, 95], label: "result", arrow: "block" },
      { id: "f3", source: "sys", target: "ext2", points: [283, 80, 340, 80], label: "data", arrow: "block" },
    ],
  },
  DFD: {
    width: 460, height: 230, diagramType: "OTHER",
    shapes: [
      { kind: "rect", id: "ext", x: 10, y: 40, w: 110, h: 50, label: "External entity" },
      { kind: "ellipse", id: "p1", x: 175, y: 30, w: 110, h: 70, label: "1.0 Process" },
      { kind: "ellipse", id: "p2", x: 175, y: 150, w: 110, h: 70, label: "2.0 Process" },
      { kind: "store", id: "d1", x: 330, y: 105, w: 120, h: 30, label: "D1 Data store" },
    ],
    edges: [
      { id: "f1", source: "ext", target: "p1", points: [120, 65, 175, 65], label: "input", arrow: "block" },
      { id: "f2", source: "p1", target: "d1", points: [280, 80, 330, 115], label: "record", arrow: "block" },
      { id: "f3", source: "d1", target: "p2", points: [330, 125, 280, 170], label: "record", arrow: "block" },
    ],
  },
  // Context class diagram của COMET: lớp «system» và lớp ngoài có stereotype, association có bội số.
  CONTEXT_CLASS: {
    width: 460, height: 110, diagramType: "CLASS",
    shapes: [
      { kind: "classBox", id: "ext", x: 10, y: 20, w: 170, h: 60, label: "«external user» User", attributes: [], operations: [] },
      { kind: "classBox", id: "sys", x: 280, y: 20, w: 170, h: 60, label: "«system» System", attributes: [], operations: [] },
    ],
    edges: [{ id: "a1", source: "ext", target: "sys", points: [180, 50, 280, 50], label: "uses", arrow: "none" }],
  },
  COMMUNICATION: {
    width: 460, height: 110, diagramType: "OTHER",
    shapes: [
      { kind: "rect", id: "o1", x: 10, y: 30, w: 130, h: 50, label: ": ObjectA" },
      { kind: "rect", id: "o2", x: 320, y: 30, w: 130, h: 50, label: ": ObjectB" },
    ],
    edges: [{ id: "l1", source: "o1", target: "o2", points: [140, 55, 320, 55], label: "1: request() →", arrow: "none" }],
  },
  // Swimlane kiểu Wiegers: mỗi làn một vai trò, bước nằm trong làn của bên thực hiện.
  SWIMLANE: {
    width: 460, height: 200, diagramType: "OTHER",
    shapes: [
      { kind: "lane", id: "lane1", x: 10, y: 10, w: 440, h: 90, label: "Role A" },
      { kind: "lane", id: "lane2", x: 10, y: 100, w: 440, h: 90, label: "Role B" },
      { kind: "round", id: "s1", x: 70, y: 35, w: 120, h: 40, label: "Step 1", parent: "lane1" },
      { kind: "round", id: "s2", x: 270, y: 125, w: 120, h: 40, label: "Step 2", parent: "lane2" },
    ],
    edges: [{ id: "e1", source: "s1", target: "s2", points: [190, 55, 270, 145], arrow: "open" }],
  },
  PACKAGE: {
    width: 440, height: 110, diagramType: "OTHER",
    shapes: [
      { kind: "package", id: "p1", x: 10, y: 20, w: 150, h: 70, label: "Package A" },
      { kind: "package", id: "p2", x: 280, y: 20, w: 150, h: 70, label: "Package B" },
    ],
    edges: [{ id: "d1", source: "p1", target: "p2", points: [160, 60, 280, 60], label: "«import»", dashed: true, arrow: "open" }],
  },
  DEPLOYMENT: {
    width: 440, height: 110, diagramType: "OTHER",
    shapes: [
      { kind: "node", id: "n1", x: 10, y: 20, w: 150, h: 70, label: "«device» Client" },
      { kind: "node", id: "n2", x: 280, y: 20, w: 150, h: 70, label: "«server» Server" },
    ],
    edges: [{ id: "c1", source: "n1", target: "n2", points: [160, 60, 280, 60], label: "«HTTPS»", arrow: "none" }],
  },
};

export const DIAGRAM_TEMPLATE_TYPES = Object.keys(TEMPLATES) as DiagramTemplate[];

/** Loại sơ đồ lưu cùng khung khi chèn mẫu. */
export function resolveTemplateDiagramType(type: DiagramTemplate): DiagramType {
  return TEMPLATES[type].diagramType ?? (type as DiagramType);
}

const escapeXml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function cell(id: string, value: string, style: string, x: number, y: number, w: number, h: number, parent = "1"): string {
  return `<mxCell id="${id}" value="${escapeXml(value)}" style="${style}" vertex="1" parent="${parent}">`
    + `<mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/></mxCell>`;
}

function shapeXml(shape: Shape, parent = "1"): string {
  const { id, x, y, w, h } = shape;
  switch (shape.kind) {
    case "rect": return cell(id, shape.label, "rounded=0;whiteSpace=wrap;html=1;", x, y, w, h, parent);
    case "round": return cell(id, shape.label, "rounded=1;whiteSpace=wrap;html=1;arcSize=30;", x, y, w, h, parent);
    case "ellipse": return cell(id, shape.label, "ellipse;whiteSpace=wrap;html=1;", x, y, w, h, parent);
    case "diamond": return cell(id, shape.label, "rhombus;whiteSpace=wrap;html=1;", x, y, w, h, parent);
    case "component": return cell(id, shape.label, "shape=component;align=left;spacingLeft=36;whiteSpace=wrap;html=1;", x, y, w, h, parent);
    case "actor": return cell(id, shape.label, "shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;", x, y, w, h);
    case "frame": return cell(id, shape.label, "rounded=0;whiteSpace=wrap;html=1;fillColor=none;verticalAlign=top;fontStyle=1;", x, y, w, h);
    case "store": return cell(id, shape.label, "shape=partialRectangle;whiteSpace=wrap;html=1;left=0;right=0;fillColor=none;", x, y, w, h, parent);
    case "node": return cell(id, shape.label, "shape=cube;whiteSpace=wrap;html=1;boundedLbl=1;size=10;", x, y, w, h, parent);
    case "package": return cell(id, shape.label, "shape=folder;fontStyle=1;spacingTop=10;tabWidth=50;tabHeight=14;tabPosition=left;html=1;whiteSpace=wrap;", x, y, w, h, parent);
    case "lane": return cell(id, shape.label, "swimlane;horizontal=0;whiteSpace=wrap;html=1;startSize=30;fillColor=none;", x, y, w, h);
    case "start": return cell(id, "", "ellipse;fillColor=#000000;strokeColor=#000000;html=1;", x, y, w, h);
    case "end": return cell(id, "", "ellipse;html=1;shape=endState;fillColor=#000000;strokeColor=#000000;", x, y, w, h);
    case "lifeline": return cell(id, shape.label, "shape=umlLifeline;perimeter=lifelinePerimeter;whiteSpace=wrap;html=1;container=1;collapsible=0;size=40;", x, y, w, h);
    case "classBox": {
      const header = 26;
      const row = 20;
      const attributesHeight = shape.attributes.length * row;
      const children = [
        ...shape.attributes.map((text, i) => cell(`${id}-a${i}`, text, "text;strokeColor=none;fillColor=none;align=left;verticalAlign=top;spacingLeft=4;html=1;",
          0, header + i * row, w, row, id)),
        cell(`${id}-line`, "", "line;strokeWidth=1;fillColor=none;align=left;verticalAlign=middle;html=1;", 0, header + attributesHeight, w, 8, id),
        ...shape.operations.map((text, i) => cell(`${id}-o${i}`, text, "text;strokeColor=none;fillColor=none;align=left;verticalAlign=top;spacingLeft=4;html=1;",
          0, header + attributesHeight + 8 + i * row, w, row, id)),
      ];
      return cell(id, shape.label, "swimlane;fontStyle=1;align=center;verticalAlign=top;childLayout=stackLayout;horizontal=1;startSize=26;horizontalStack=0;resizeParent=1;resizeParentMax=0;resizeLast=0;collapsible=1;marginBottom=0;html=1;",
        x, y, w, h) + children.join("");
    }
  }
}

// Điểm nối cố định trên hình theo tỉ lệ; ngoài hình thì để Draw.io tự nối. Thiếu điểm này, các cạnh giữa cùng hai hình
// (vd. hai thông điệp của sequence) bị Draw.io vẽ chồng lên nhau ở giữa.
function anchorStyle(prefix: "exit" | "entry", shape: Shape | undefined, x: number, y: number): string {
  if (!shape) return "";
  const rx = (x - shape.x) / shape.w;
  const ry = (y - shape.y) / shape.h;
  if (rx < 0 || rx > 1 || ry < 0 || ry > 1) return "";
  const round = (value: number) => Number(value.toFixed(4));
  return `${prefix}X=${round(rx)};${prefix}Y=${round(ry)};${prefix}Dx=0;${prefix}Dy=0;${prefix}Perimeter=0;`;
}

function edgeXml(edge: Edge, byId: Map<string, Shape>): string {
  const [x1, y1, x2, y2] = edge.points;
  const end = edge.arrow === "none" ? "endArrow=none;" : edge.arrow === "block" ? "endArrow=block;endFill=1;" : "endArrow=open;endFill=0;";
  const style = `html=1;${end}${edge.dashed ? "dashed=1;" : ""}`
    + anchorStyle("exit", byId.get(edge.source), x1, y1) + anchorStyle("entry", byId.get(edge.target), x2, y2);
  return `<mxCell id="${edge.id}" value="${escapeXml(edge.label ?? "")}" style="${style}" edge="1" parent="1" source="${edge.source}" target="${edge.target}">`
    + `<mxGeometry relative="1" as="geometry"/></mxCell>`;
}

/** XML Draw.io của mẫu (mxfile không nén). */
export function buildTemplateXml(type: DiagramTemplate): string {
  const template = TEMPLATES[type];
  const byId = new Map(template.shapes.map((shape) => [shape.id, shape]));
  // Toạ độ trong mẫu là toạ độ trang (dùng cho SVG); hình con trong Draw.io tính theo hình cha.
  const cells = [...template.shapes.map((shape) => {
    const owner = "parent" in shape && shape.parent ? byId.get(shape.parent) : undefined;
    return owner ? shapeXml({ ...shape, x: shape.x - owner.x, y: shape.y - owner.y }, owner.id) : shapeXml(shape);
  }), ...template.edges.map((edge) => edgeXml(edge, byId))].join("");
  return `<mxfile><diagram id="page-1" name="Trang 1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram></mxfile>`;
}

function text(x: number, y: number, value: string, anchor = "middle", weight = "normal"): string {
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" dominant-baseline="middle" font-weight="${weight}" ${FONT}>${escapeXml(value)}</text>`;
}

function shapeSvg(shape: Shape): string {
  const { x, y, w, h } = shape;
  const box = `fill="${FILL}" stroke="${STROKE}" stroke-width="1"`;
  const cx = x + w / 2;
  const cy = y + h / 2;
  switch (shape.kind) {
    case "rect": return `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${box}/>${text(cx, cy, shape.label)}`;
    case "round": return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(12, h / 3)}" ${box}/>${text(cx, cy, shape.label)}`;
    case "ellipse": return `<ellipse cx="${cx}" cy="${cy}" rx="${w / 2}" ry="${h / 2}" ${box}/>${text(cx, cy, shape.label)}`;
    case "diamond": return `<polygon points="${cx},${y} ${x + w},${cy} ${cx},${y + h} ${x},${cy}" ${box}/>${shape.label ? text(cx, cy, shape.label) : ""}`;
    case "component": return `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${box}/>`
      + `<rect x="${x - 6}" y="${y + 12}" width="12" height="8" ${box}/><rect x="${x - 6}" y="${y + h - 20}" width="12" height="8" ${box}/>`
      + text(cx + 6, cy, shape.label);
    case "actor": {
      const head = w / 3;
      const neck = y + head * 2;
      return `<circle cx="${cx}" cy="${y + head}" r="${head}" ${box}/>`
        + `<path d="M${cx} ${neck} V${y + h * 0.65} M${x} ${y + h * 0.42} H${x + w} M${cx} ${y + h * 0.65} L${x} ${y + h} M${cx} ${y + h * 0.65} L${x + w} ${y + h}" fill="none" stroke="${STROKE}"/>`
        + text(cx, y + h + 12, shape.label);
    }
    case "frame": return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${STROKE}"/>${text(cx, y + 14, shape.label, "middle", "bold")}`;
    case "store": return `<path d="M${x} ${y} H${x + w} M${x} ${y + h} H${x + w}" fill="none" stroke="${STROKE}"/>${text(cx, cy, shape.label)}`;
    case "node": return `<rect x="${x}" y="${y + 10}" width="${w - 10}" height="${h - 10}" ${box}/>`
      + `<path d="M${x} ${y + 10} L${x + 10} ${y} H${x + w} V${y + h - 10} L${x + w - 10} ${y + h} M${x + w - 10} ${y + 10} L${x + w} ${y}" fill="none" stroke="${STROKE}"/>`
      + text(x + (w - 10) / 2, cy + 5, shape.label);
    case "package": return `<rect x="${x}" y="${y}" width="50" height="14" ${box}/><rect x="${x}" y="${y + 14}" width="${w}" height="${h - 14}" ${box}/>`
      + text(cx, cy + 7, shape.label, "middle", "bold");
    case "lane": return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${STROKE}"/>`
      + `<line x1="${x + 30}" y1="${y}" x2="${x + 30}" y2="${y + h}" stroke="${STROKE}"/>`
      + `<text x="${x + 15}" y="${cy}" text-anchor="middle" dominant-baseline="middle" font-weight="bold" transform="rotate(-90 ${x + 15} ${cy})" ${FONT}>${escapeXml(shape.label)}</text>`;
    case "start": return `<circle cx="${cx}" cy="${cy}" r="${w / 2}" fill="#000000"/>`;
    case "end": return `<circle cx="${cx}" cy="${cy}" r="${w / 2}" fill="${FILL}" stroke="#000000"/><circle cx="${cx}" cy="${cy}" r="${w / 2 - 5}" fill="#000000"/>`;
    case "lifeline": return `<rect x="${x}" y="${y}" width="${w}" height="40" ${box}/>${text(cx, y + 20, shape.label)}`
      + `<line x1="${cx}" y1="${y + 40}" x2="${cx}" y2="${y + h}" stroke="${STROKE}" stroke-dasharray="4 3"/>`;
    case "classBox": {
      const header = 26;
      const row = 20;
      const split = y + header + shape.attributes.length * row + 4;
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${box}/>`
        + `<line x1="${x}" y1="${y + header}" x2="${x + w}" y2="${y + header}" stroke="${STROKE}"/>`
        + text(cx, y + header / 2, shape.label, "middle", "bold")
        + shape.attributes.map((value, i) => text(x + 6, y + header + i * row + row / 2, value, "start")).join("")
        + `<line x1="${x}" y1="${split}" x2="${x + w}" y2="${split}" stroke="${STROKE}"/>`
        + shape.operations.map((value, i) => text(x + 6, split + 4 + i * row + row / 2, value, "start")).join("");
    }
  }
}

function edgeSvg(edge: Edge): string {
  const [x1, y1, x2, y2] = edge.points;
  const marker = edge.arrow === "none" ? "" : ` marker-end="url(#${edge.arrow === "block" ? "arrow-block" : "arrow-open"})"`;
  // Nhãn nằm trên đoạn ngang, bên phải đoạn dọc.
  const label = !edge.label ? ""
    : x1 === x2 ? text(x1 + 6, (y1 + y2) / 2, edge.label, "start")
      : text((x1 + x2) / 2, (y1 + y2) / 2 - 9, edge.label);
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${STROKE}"${edge.dashed ? " stroke-dasharray=\"5 4\"" : ""}${marker}/>${label}`;
}

/** SVG xem trước của mẫu, cùng bố cục với XML. */
export function buildTemplateSvg(type: DiagramTemplate): string {
  const template = TEMPLATES[type];
  const defs = `<defs><marker id="arrow-open" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto">`
    + `<path d="M0 0 L9 5 L0 10" fill="none" stroke="${STROKE}"/></marker>`
    + `<marker id="arrow-block" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto">`
    + `<path d="M0 0 L9 5 L0 10 Z" fill="${STROKE}"/></marker></defs>`;
  const body = [...template.shapes.map(shapeSvg), ...template.edges.map(edgeSvg)].join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${template.width}" height="${template.height}" viewBox="0 0 ${template.width} ${template.height}">`
    + `<rect width="100%" height="100%" fill="#ffffff"/>${defs}${body}</svg>`;
}

/**
 * Ảnh PNG của mẫu (yêu cầu 2026-11-27: tải DOCX ra đúng hình sơ đồ ngay cả khi chưa mở Draw.io), vẽ SVG xem trước lên
 * canvas ở tỉ lệ 2x. SVG của mẫu không có foreignObject nên canvas không bị khóa; trình duyệt không vẽ được thì null.
 */
export async function buildTemplatePng(type: DiagramTemplate): Promise<string | null> {
  if (typeof document === "undefined" || typeof Image === "undefined") return null;
  const template = TEMPLATES[type];
  const scale = 2;
  try {
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildTemplateSvg(type))}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = template.width * scale;
    canvas.height = template.height * scale;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.scale(scale, scale);
    context.drawImage(image, 0, 0, template.width, template.height);
    const png = canvas.toDataURL("image/png");
    return png.startsWith("data:image/png;base64,") ? png : null;
  } catch {
    return null;
  }
}
