package edu.aiplatform.assignments.service;

import edu.aiplatform.assignments.contract.DiagramType;
import java.io.ByteArrayOutputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.DataFormatException;
import java.util.zip.Inflater;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

/**
 * XML Draw.io (BR-U07-12): gốc {@code mxfile} hoặc {@code mxGraphModel}; trang nén (base64, deflate, URL-encode)
 * được giải có trần. Dùng để kiểm, đếm hình, rút gọn cho prompt AI ({@code compactDiagramXml}).
 */
final class DiagramXml {

    static final int MAX_XML_BYTES = 2 * 1024 * 1024;
    private static final int MAX_INFLATED_BYTES = 10 * 1024 * 1024;
    private static final int MAX_PAGES = 100;
    // Lớp vẽ trong một ô HTML chứa cả thuộc tính lẫn operation nên cần dài hơn nhãn thường.
    private static final int MAX_LABEL = 1000;
    private static final int MAX_CONTAINMENT_SHAPES = 500;
    private static final int MAX_PARENT_DEPTH = 20;
    /** Nhãn con có x tương đối (−1 đầu nguồn … 1 đầu đích) vượt ngưỡng này thì thuộc về đầu đó. */
    private static final double EDGE_END_THRESHOLD = 0.6;
    /** Tên ký hiệu đầu đường nối theo marker Draw.io (Format.js, Sidebar-ER.js); marker lạ in nguyên tên. */
    private static final Map<String, String> MARKER_NAMES = Map.ofEntries(
            Map.entry("classic", "mũi tên nhọn"), Map.entry("classicThin", "mũi tên nhọn"),
            Map.entry("block", "tam giác"), Map.entry("blockThin", "tam giác"),
            Map.entry("open", "mũi tên mở"), Map.entry("openThin", "mũi tên mở"),
            Map.entry("openAsync", "nửa mũi tên mở"), Map.entry("async", "nửa mũi tên"),
            Map.entry("oval", "chấm tròn"), Map.entry("circle", "vòng tròn"),
            Map.entry("diamond", "thoi"), Map.entry("diamondThin", "thoi"),
            Map.entry("doubleBlock", "hai tam giác"), Map.entry("halfCircle", "nửa vòng tròn"),
            Map.entry("cross", "dấu X"), Map.entry("sysMLx", "dấu X"),
            Map.entry("circlePlus", "vòng tròn có dấu +"), Map.entry("box", "ô vuông"),
            Map.entry("dash", "gạch ngang"), Map.entry("baseDash", "gạch ở gốc"),
            Map.entry("ERone", "ER một"), Map.entry("ERmandOne", "ER bắt buộc một"),
            Map.entry("ERmany", "ER nhiều"), Map.entry("ERoneToMany", "ER một hoặc nhiều"),
            Map.entry("ERzeroToOne", "ER không hoặc một"), Map.entry("ERzeroToMany", "ER không hoặc nhiều"));
    /** Bản số của marker chân chim Draw.io. */
    private static final Map<String, String> ER_CARDINALITY = Map.of("ERone", "1", "ERmandOne", "1",
            "ERzeroToOne", "0..1", "ERmany", "nhiều", "ERoneToMany", "1..*", "ERzeroToMany", "0..*");
    /** Marker có dạng đặc và rỗng; Draw.io chỉ vẽ rỗng khi startFill/endFill bằng 0. */
    private static final Set<String> FILLABLE_MARKERS = Set.of("classic", "classicThin", "block", "blockThin",
            "async", "oval", "circle", "diamond", "diamondThin", "doubleBlock");

    private static final Pattern MULTIPLICITY = Pattern.compile("(?:\\d+|\\*|[mMnN])(?:\\s*\\.\\.\\s*(?:\\d+|\\*))?");
    private static final Pattern USE_CASE_RELATION = Pattern.compile(
            "\\b(include|extend)s?\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern HEX_COLOR = Pattern.compile("#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}");
    private static final Pattern LABEL_ITALICS = Pattern.compile(
            "<(?:i|em)(?:\\s|>)|font-style\\s*:\\s*italic", Pattern.CASE_INSENSITIVE);
    private static final Pattern LABEL_UNDERLINE = Pattern.compile(
            "<u(?:\\s|>)|text-decoration\\s*:[^;<\"]*underline", Pattern.CASE_INSENSITIVE);
    private static final Pattern MESSAGE_FRAME = Pattern.compile(
            "^(?:alt|opt|loop|break|par|ref|critical|strict|seq|neg|assert|ignore|consider)(?:\\b|$)",
            Pattern.CASE_INSENSITIVE);

    private DiagramXml() {
    }

    /** Mã lỗi khi XML không dùng được; rỗng là hợp lệ. */
    static Optional<String> validate(String xml) {
        if (xml == null || xml.isBlank()) {
            return Optional.of("DIAGRAM_XML_INVALID");
        }
        if (xml.getBytes(StandardCharsets.UTF_8).length > MAX_XML_BYTES) {
            return Optional.of("DIAGRAM_TOO_LARGE");
        }
        try {
            listGraphModels(xml);
            return Optional.empty();
        } catch (IllegalArgumentException e) {
            return Optional.of("DIAGRAM_XML_INVALID");
        }
    }

    /** Số hình và đường nối; 0 là sơ đồ rỗng. XML lỗi trả 0. */
    static int countCells(String xml) {
        try {
            int count = 0;
            for (Element model : listGraphModels(xml)) {
                NodeList cells = model.getElementsByTagNameNS("*", "mxCell");
                for (int index = 0; index < cells.getLength(); index++) {
                    Element cell = (Element) cells.item(index);
                    if ("1".equals(cell.getAttribute("vertex")) || "1".equals(cell.getAttribute("edge"))) {
                        count++;
                    }
                }
            }
            return count;
        } catch (IllegalArgumentException e) {
            return 0;
        }
    }

    /**
     * Loại sơ đồ đoán từ kiểu hình Draw.io (yêu cầu 2026-10-22: chèn sơ đồ không chọn loại): lifeline là tuần tự;
     * component, module, giao diện là thành phần; bảng, mũi tên ER hoặc thoi nối hình elip không mũi tên (Chen) là ER;
     * actor là use case; nút đầu, cuối kèm thoi, thanh fork hoặc làn là hoạt động, chỉ nút đầu, cuối là trạng thái; lớp
     * UML (swimlane xếp ô) là lớp; còn thoi là hoạt động. Không nhận ra hoặc XML lỗi: {@code OTHER}.
     */
    static DiagramType detectType(String xml) {
        Set<String> shapes = new HashSet<>();
        Set<String> tokens = new HashSet<>();
        boolean arrows = false;
        try {
            for (Element model : listGraphModels(xml)) {
                NodeList all = model.getElementsByTagNameNS("*", "*");
                for (int i = 0; i < all.getLength(); i++) {
                    Element element = (Element) all.item(i);
                    boolean edge = "1".equals(element.getAttribute("edge"));
                    if (!"mxCell".equals(readNodeName(element)) || (!edge && !"1".equals(element.getAttribute("vertex")))) {
                        continue;
                    }
                    String style = element.getAttribute("style");
                    arrows |= edge && !style.contains("endArrow=none");
                    for (String raw : style.split(";")) {
                        String token = raw.strip();
                        if (token.startsWith("shape=")) {
                            shapes.add(token.substring(6));
                        } else if (!token.isEmpty() && !token.contains("=")) {
                            shapes.add(token);
                        } else if (!token.isEmpty()) {
                            tokens.add(token);
                        }
                    }
                }
            }
        } catch (IllegalArgumentException e) {
            return DiagramType.OTHER;
        }
        boolean stacked = shapes.contains("swimlane") && tokens.contains("childLayout=stackLayout");
        if (shapes.contains("umlLifeline") || shapes.contains("umlDestroy")) {
            return DiagramType.SEQUENCE;
        }
        if (shapes.contains("component") || shapes.contains("module") || shapes.contains("providedRequiredInterface")
                || shapes.contains("requiredInterface") || shapes.contains("lollipop")) {
            return DiagramType.COMPONENT;
        }
        if (shapes.contains("table") || shapes.contains("associativeEntity") || tokens.contains("childLayout=tableLayout")
                || tokens.contains("edgeStyle=entityRelationEdgeStyle")
                || tokens.stream().anyMatch(t -> t.startsWith("endArrow=ER") || t.startsWith("startArrow=ER"))) {
            return DiagramType.ER;
        }
        if (shapes.contains("umlActor")) {
            return DiagramType.USE_CASE;
        }
        if (shapes.contains("startState") || shapes.contains("endState")) {
            return shapes.contains("rhombus") || shapes.contains("line") || (shapes.contains("swimlane") && !stacked)
                    ? DiagramType.ACTIVITY : DiagramType.STATE;
        }
        if (stacked) {
            return DiagramType.CLASS;
        }
        if (shapes.contains("rhombus")) {
            return shapes.contains("ellipse") && !arrows ? DiagramType.ER : DiagramType.ACTIVITY;
        }
        return DiagramType.OTHER;
    }

    /**
     * Dạng chữ ngắn gọn: mỗi trang liệt kê hình (nhãn, kiểu, hình chứa) và đường nối. Đường nối ghi nét liền/đứt và
     * ký hiệu ở từng đầu, vì hướng ngữ nghĩa nằm ở đầu mũi tên chứ không ở thứ tự nguồn → đích lúc kéo chuột.
     */
    static String compactXml(String xml, int maxChars) {
        StringBuilder out = new StringBuilder();
        try {
            List<Element> models = listGraphModels(xml);
            Document document = SecureXml.parse(xml);
            Element root = document.getDocumentElement();
            List<Element> pages = new ArrayList<>();
            if ("mxfile".equals(readNodeName(root))) {
                pages.addAll(listChildren(root, "diagram"));
            }
            for (int i = 0; i < models.size(); i++) {
                String page = i < pages.size() ? pages.get(i).getAttribute("name") : "";
                out.append("Trang ").append(i + 1);
                if (!page.isBlank()) {
                    out.append(" \"").append(clean(page)).append('"');
                }
                if (models.size() == 1) {
                    // Ghi chú trong bài từng lừa được model chấm rằng phần thiếu nằm ở trang 2 (2026-12-12).
                    out.append(" (sơ đồ chỉ có 1 trang)");
                }
                out.append(":\n");
                var model = models.get(i);
                List<Cell> parsed = listCells(model);
                List<Cell> cells = visibleCells(model, parsed);
                if (cells.size() < parsed.size()) {
                    out.append("(có phần tử ẩn hoặc chưa xác định được khả năng hiển thị)\n");
                }
                Set<String> edgeIds = new HashSet<>();
                cells.stream().filter(Cell::edge).forEach(c -> edgeIds.add(c.id()));
                // Nhãn đầu đường nối (multiplicity, role) là hình con có parent là đường nối: gắn vào đường, không in riêng.
                Map<String, List<Cell>> edgeLabels = new HashMap<>();
                List<Cell> shapes = new ArrayList<>();
                Map<String, Cell> vertices = new HashMap<>();
                for (Cell cell : cells) {
                    if (cell.edge()) {
                        continue;
                    }
                    if (edgeIds.contains(cell.parent())) {
                        edgeLabels.computeIfAbsent(cell.parent(), k -> new ArrayList<>()).add(cell);
                        continue;
                    }
                    shapes.add(cell);
                    vertices.putIfAbsent(cell.id(), cell);
                }
                Map<String, String> containers = mapContainers(shapes);
                if (isMissingBoundary(shapes, containers)) {
                    out.append("(không hình nào bao quanh các ellipse; tên trang không phải là khung hệ thống)\n");
                }
                List<Cell> frames = shapes.stream().filter(DiagramXml::isMessageFrame).toList();
                for (Cell cell : cells) {
                    int lineStart = out.length();
                    if (cell.edge()) {
                        appendEdge(out, cell, vertices, edgeIds, edgeLabels.getOrDefault(cell.id(), List.of()));
                        out.append(" [cạnh ").append(clean(cell.id())).append(']');
                        appendMessageEvidence(out, cell, vertices, frames);
                    } else if (vertices.get(cell.id()) == cell) {
                        // Hình không có shape trong style là hình chữ nhật mặc định của Draw.io (thường là system boundary).
                        out.append("- hình ").append(cell.id())
                                .append(" (").append(cell.shape().isEmpty() ? "chữ nhật" : cell.shape()).append(')');
                        String container = containers.get(cell.id());
                        if (container != null) {
                            out.append(" trong ").append(container);
                        }
                        if (!cell.label().isEmpty()) {
                            out.append(": ").append(cell.label());
                        }
                        appendShapeEvidence(out, cell, vertices);
                    } else {
                        continue;
                    }
                    out.append('\n');
                    if (out.length() > maxChars) {
                        out.setLength(Math.min(maxChars, lineStart));
                        return out.append("\n…(đã cắt)").toString();
                    }
                }
            }
        } catch (IllegalArgumentException e) {
            return "(sơ đồ không đọc được)";
        }
        return out.toString().strip();
    }

    /**
     * Một dòng đường nối, ví dụ {@code - nối "Order" [a] — "Item" [b] (nét liền; đầu "Order" [a]: thoi rỗng, nhãn 1;
     * đầu "Item" [b]: mũi tên mở, nhãn 0..*): contains}. Nhãn con x ≤ −0,6 thuộc đầu nguồn, x ≥ 0,6 thuộc đầu đích,
     * còn lại ghép với nhãn giữa.
     */
    private static void appendEdge(StringBuilder out, Cell edge, Map<String, Cell> vertices, Set<String> edgeIds,
            List<Cell> labels) {
        List<String> sourceLabels = new ArrayList<>();
        List<String> targetLabels = new ArrayList<>();
        List<String> middleLabels = new ArrayList<>();
        if (!edge.label().isEmpty()) {
            middleLabels.add(edge.label());
        }
        for (Cell label : labels) {
            if (label.label().isEmpty()) {
                continue;
            }
            if (label.relativeX() <= -EDGE_END_THRESHOLD) {
                sourceLabels.add(label.label());
            } else if (label.relativeX() >= EDGE_END_THRESHOLD) {
                targetLabels.add(label.label());
            } else {
                middleLabels.add(label.label());
            }
        }
        String source = formatEndpoint(edge.source(), vertices, edgeIds);
        String target = formatEndpoint(edge.target(), vertices, edgeIds);
        out.append("- nối ").append(source).append(" — ").append(target)
                .append(" (").append(edge.isDashed() ? "nét đứt" : "nét liền");
        boolean sourceShown = appendEdgeEnd(out, source, describeMarker(edge.style(), true), sourceLabels);
        boolean targetShown = appendEdgeEnd(out, target, describeMarker(edge.style(), false), targetLabels);
        if (!sourceShown && !targetShown) {
            out.append("; không đầu nào có ký hiệu");
        }
        appendErReading(out, edge.style(), source, target);
        out.append(')');
        if (!middleLabels.isEmpty()) {
            out.append(": ").append(String.join(" | ", middleLabels));
        }
        appendUseCaseReading(out, edge.style(), source, target, String.join(" ", middleLabels));
    }

    /**
     * Ghi thẳng vai trò hai use case theo chiều mũi tên «include»/«extend», cùng lý do với {@link #appendErReading}:
     * model chấm vẫn cho đủ điểm quan hệ bị vẽ ngược (2026-12-12). Không đúng một đầu có mũi tên thì không suy chiều.
     */
    private static void appendUseCaseReading(StringBuilder out, Map<String, String> style, String source,
            String target, String label) {
        Matcher relation = USE_CASE_RELATION.matcher(label);
        boolean atSource = !describeMarker(style, true).isEmpty();
        boolean atTarget = !describeMarker(style, false).isEmpty();
        if (!relation.find() || atSource == atTarget) {
            return;
        }
        String tail = atSource ? target : source;
        String head = atSource ? source : target;
        boolean include = "include".equalsIgnoreCase(relation.group(1));
        out.append(" (chiều đã vẽ: ").append(tail).append(include ? " include " : " extend ").append(head).append(')');
    }

    /** Có actor và use case nhưng không ellipse nào nằm trong hình khác; quá trần so tọa độ thì không kết luận. */
    private static boolean isMissingBoundary(List<Cell> shapes, Map<String, String> containers) {
        List<Cell> useCases = shapes.stream().filter(cell -> "ellipse".equals(cell.shape())).toList();
        return !useCases.isEmpty() && shapes.size() <= MAX_CONTAINMENT_SHAPES && shapes.stream().anyMatch(cell -> "umlActor".equals(cell.shape()))
                && useCases.stream().noneMatch(cell -> containers.containsKey(cell.id()));
    }

    /**
     * Chân chim ở đầu A cho biết mỗi B ứng với bao nhiêu A. Ghi thẳng câu đó vì model hay đọc ngược chiều (eval v2
     * vòng 2: bản số ngược vẫn được đủ điểm dù hướng dẫn chấm đã giải thích).
     */
    private static void appendErReading(StringBuilder out, Map<String, String> style, String source, String target) {
        String atSource = ER_CARDINALITY.get(style.getOrDefault("startArrow", "none"));
        String atTarget = ER_CARDINALITY.get(style.getOrDefault("endArrow", "classic"));
        if (atSource != null) {
            out.append("; mỗi ").append(target).append(" có ").append(atSource).append(' ').append(source);
        }
        if (atTarget != null) {
            out.append("; mỗi ").append(source).append(" có ").append(atTarget).append(' ').append(target);
        }
    }

    private static boolean appendEdgeEnd(StringBuilder out, String endpoint, String marker, List<String> labels) {
        if (marker.isEmpty() && labels.isEmpty()) {
            return false;
        }
        out.append("; đầu ").append(endpoint).append(": ").append(marker.isEmpty() ? "không ký hiệu" : marker);
        if (!labels.isEmpty()) {
            out.append(", nhãn ").append(String.join(" ", labels));
        }
        return true;
    }

    /** Ký hiệu ở một đầu. Draw.io mặc định endArrow=classic, startArrow=none và tô đặc trừ khi fill bằng 0. */
    private static String describeMarker(Map<String, String> style, boolean start) {
        String marker = style.getOrDefault(start ? "startArrow" : "endArrow", start ? "none" : "classic");
        if (marker.isEmpty() || "none".equals(marker)) {
            return "";
        }
        String name = MARKER_NAMES.getOrDefault(marker, "ký hiệu " + marker);
        if (!FILLABLE_MARKERS.contains(marker)) {
            return name;
        }
        return name + ("0".equals(style.get(start ? "startFill" : "endFill")) ? " rỗng" : " đặc");
    }

    /**
     * Tên một đầu đường nối. Đầu không gắn hình ghi rõ; đầu gắn vào hình con không nhãn (như thanh kích hoạt trong
     * lifeline) lấy nhãn của hình cha gần nhất có nhãn.
     */
    private static String formatEndpoint(String id, Map<String, Cell> vertices, Set<String> edgeIds) {
        if (id == null || id.isBlank()) {
            return "(không gắn hình)";
        }
        if (edgeIds.contains(id)) {
            return "cạnh [" + clean(id) + "]";
        }
        if (!vertices.containsKey(id)) {
            return clean(id) + " (không thấy hình)";
        }
        Cell named = vertices.get(id);
        for (int depth = 0; named != null && named.label().isEmpty() && depth < MAX_PARENT_DEPTH; depth++) {
            named = vertices.get(named.parent());
        }
        if (named == null || named.label().isEmpty()) {
            return id;
        }
        String text = '"' + named.label().replace("\"", "\\\"") + "\" [" + named.id() + "]";
        return named.id().equals(id) ? text : text + " qua hình con " + id;
    }

    // Cell không phải hình vẫn có thể là layer. Lần theo parent để loại cả nội dung của layer ẩn.
    private static List<Cell> visibleCells(Element model, List<Cell> cells) {
        Map<String, String> parents = new HashMap<>();
        Set<String> hidden = new HashSet<>();
        NodeList all = model.getElementsByTagNameNS("*", "mxCell");
        for (int i = 0; i < all.getLength(); i++) {
            Element cell = (Element) all.item(i);
            String id = cell.getAttribute("id");
            if (cell.getParentNode() instanceof Element wrapper
                    && ("UserObject".equals(readNodeName(wrapper)) || "object".equals(readNodeName(wrapper)))) {
                id = wrapper.getAttribute("id");
            }
            parents.put(id, cell.getAttribute("parent"));
            if ("0".equals(cell.getAttribute("visible"))) {
                hidden.add(id);
            }
        }
        if (hidden.isEmpty()) {
            return cells;
        }
        return cells.stream().filter(cell -> !hasHiddenParent(cell.id(), parents, hidden)).toList();
    }

    private static boolean hasHiddenParent(String id, Map<String, String> parents, Set<String> hidden) {
        for (int depth = 0; id != null && !id.isBlank() && depth <= MAX_PARENT_DEPTH; depth++) {
            if (hidden.contains(id)) {
                return true;
            }
            id = parents.get(id);
        }
        // Cây quá sâu hoặc có vòng lặp không chứng minh được cell đang hiển thị.
        return id != null && !id.isBlank();
    }

    private static boolean isLifeline(Cell cell) {
        return "umlLifeline".equals(cell.shape());
    }

    private static boolean isMessageFrame(Cell cell) {
        return ("umlFrame".equals(cell.shape()) || "frame".equals(cell.shape()))
                && MESSAGE_FRAME.matcher(cell.label()).find();
    }

    private static boolean hasLifeline(Cell cell, Map<String, Cell> vertices) {
        for (int depth = 0; cell != null && depth <= MAX_PARENT_DEPTH; depth++) {
            if (isLifeline(cell)) {
                return true;
            }
            cell = vertices.get(cell.parent());
        }
        return false;
    }

    private static void appendMessageEvidence(StringBuilder out, Cell edge, Map<String, Cell> vertices,
            List<Cell> frames) {
        Cell source = vertices.get(edge.source());
        Cell target = vertices.get(edge.target());
        if (!hasLifeline(source, vertices) && !hasLifeline(target, vertices)) {
            return;
        }
        Position departure = messageEnd(edge, source, true, vertices);
        Position arrival = messageEnd(edge, target, false, vertices);
        if (departure == null || arrival == null) {
            out.append(" [chưa rõ thứ tự dọc]");
            return;
        }
        out.append(" [y nguồn/đích ").append(formatCoordinate(departure.y())).append('/')
                .append(formatCoordinate(arrival.y()));
        String frame = findMessageFrame(edge, frames, vertices, departure, arrival);
        if (!frame.isEmpty()) {
            out.append(", khung ").append(clean(frame));
        }
        out.append(']');
    }

    private static Position messageEnd(Cell edge, Cell vertex, boolean source, Map<String, Cell> vertices) {
        String prefix = source ? "exit" : "entry";
        Double y = finiteNumber(edge.style().get(prefix + "Y"));
        if (vertex == null && (source ? edge.source() : edge.target()).isBlank() && edge.geometry() != null) {
            for (Element point : listChildren(edge.geometry(), "mxPoint")) {
                if ((source ? "sourcePoint" : "targetPoint").equals(point.getAttribute("as"))) {
                    Double x = finiteNumber(point.getAttribute("x"));
                    Double pointY = finiteNumber(point.getAttribute("y"));
                    double[] parent = pageBounds(vertices.get(edge.parent()), vertices, 0);
                    if (x != null && pointY != null && (parent != null || !vertices.containsKey(edge.parent()))) {
                        return new Position(x + (parent == null ? 0 : parent[0]),
                                pointY + (parent == null ? 0 : parent[1]));
                    }
                }
            }
        }
        double[] box = pageBounds(vertex, vertices, 0);
        if (box == null || y == null || y < 0 || y > 1) {
            return null;
        }
        Double x = finiteNumber(edge.style().get(prefix + "X"));
        return new Position(box[0] + (x == null ? Double.NaN : x) * box[2] + offset(edge.style().get(prefix + "Dx")),
                box[1] + y * box[3] + offset(edge.style().get(prefix + "Dy")));
    }

    private static double[] pageBounds(Cell cell, Map<String, Cell> vertices, int depth) {
        if (cell == null || cell.bounds() == null || depth > MAX_PARENT_DEPTH
                || "1".equals(cell.style().get("flipV")) || "1".equals(cell.style().get("flipH"))
                || offset(cell.style().get("rotation")) != 0) {
            return null;
        }
        double[] box = cell.bounds().clone();
        Cell parent = vertices.get(cell.parent());
        boolean relative = cell.geometry() != null && "1".equals(cell.geometry().getAttribute("relative"));
        if (parent == null) {
            return relative ? null : box;
        }
        double[] parentBox = pageBounds(parent, vertices, depth + 1);
        if (parentBox == null) {
            return null;
        }
        if (relative) {
            box[0] *= parentBox[2];
            box[1] *= parentBox[3];
            for (Element point : listChildren(cell.geometry(), "mxPoint")) {
                if ("offset".equals(point.getAttribute("as"))) {
                    box[0] += offset(point.getAttribute("x"));
                    box[1] += offset(point.getAttribute("y"));
                    break;
                }
            }
        }
        box[0] += parentBox[0];
        box[1] += parentBox[1];
        return box;
    }

    private static String findMessageFrame(Cell edge, List<Cell> frames, Map<String, Cell> vertices,
            Position departure, Position arrival) {
        Cell parent = vertices.get(edge.parent());
        for (int depth = 0; parent != null && depth <= MAX_PARENT_DEPTH; depth++) {
            if (isMessageFrame(parent)) {
                return parent.id();
            }
            parent = vertices.get(parent.parent());
        }
        // shortcut: chưa kiểm đường gấp khúc có đi ra ngoài khung, ưu tiên parent hoặc giữ quan hệ chưa xác định.
        if (frames.size() > MAX_CONTAINMENT_SHAPES || (edge.geometry() != null
                && listChildren(edge.geometry(), "Array").stream().anyMatch(child -> "points".equals(child.getAttribute("as"))))) {
            return "";
        }
        Cell best = null;
        double smallest = Double.POSITIVE_INFINITY;
        boolean ambiguous = false;
        for (Cell candidate : frames) {
            double[] box = pageBounds(candidate, vertices, 0);
            if (box == null || !departure.inside(box) || !arrival.inside(box)) {
                continue;
            }
            double size = area(box);
            if (size < smallest) {
                smallest = size;
                ambiguous = false;
                best = candidate;
            } else if (size == smallest) {
                ambiguous = true;
            }
        }
        return best == null || ambiguous ? "" : best.id();
    }

    private static void appendShapeEvidence(StringBuilder out, Cell cell, Map<String, Cell> vertices) {
        if (!cell.notation().isEmpty()) {
            out.append(" [").append(cell.notation()).append(']');
        }
        Cell parent = vertices.get(cell.parent());
        if (cell.bounds() != null && parent != null) {
            if ("1".equals(cell.geometry().getAttribute("relative"))) {
                out.append(" [vị trí tương đối x/y ").append(formatCoordinate(cell.bounds()[0])).append('/')
                        .append(formatCoordinate(cell.bounds()[1])).append(']');
            } else if ("table".equals(parent.shape()) || "tableRow".equals(parent.shape())
                    || "tableLayout".equals(parent.style().get("childLayout"))) {
                out.append(" [vị trí trong bảng x/y ").append(formatCoordinate(cell.bounds()[0])).append('/')
                        .append(formatCoordinate(cell.bounds()[1])).append(']');
            }
        }
        if ("text".equals(cell.shape()) && MULTIPLICITY.matcher(cell.label()).matches()) {
            out.append(" [nhãn rời, chưa gắn đầu cạnh]");
        }
    }

    private static String describeNotation(Map<String, String> style, String shape, String label) {
        var notation = new ArrayList<String>(4);
        Double fontStyle = finiteNumber(style.get("fontStyle"));
        int fontBits = fontStyle == null ? 0 : fontStyle.intValue();
        String prefix = label.substring(0, Math.min(label.length(), MAX_LABEL));
        if ((fontBits & 2) != 0 || LABEL_ITALICS.matcher(prefix).find()) {
            notation.add((fontBits & 2) != 0 ? "nhãn in nghiêng" : "nhãn có đoạn in nghiêng");
        }
        if ((fontBits & 4) != 0 || LABEL_UNDERLINE.matcher(prefix).find()) {
            notation.add((fontBits & 4) != 0 ? "nhãn gạch chân" : "nhãn có đoạn gạch chân");
        }
        if ("line".equals(shape) && ("1".equals(style.get("dashed")) || "true".equals(style.get("dashed")))) {
            notation.add("nét đứt");
        }
        if ("1".equals(style.get("rounded"))) {
            notation.add("góc bo");
        }
        // Chấm initial và thanh fork/join chỉ khác hình thường ở màu tô; hình có chữ tô màu chỉ là trang trí.
        if (clean(label).isBlank() && isDarkFill(style.get("fillColor"))) {
            notation.add("tô đặc");
        }
        if ("swimlane".equals(shape) && style.containsKey("horizontal")) {
            notation.add("horizontal=" + ("0".equals(style.get("horizontal")) ? "0" : "1"));
        }
        if ("partialRectangle".equals(shape)) {
            notation.add("viền trên/phải/dưới/trái "
                    + String.join("/", List.of(border(style, "top"), border(style, "right"),
                            border(style, "bottom"), border(style, "left"))));
        }
        return String.join(", ", notation);
    }

    /** Màu tô #rgb hoặc #rrggbb có độ sáng dưới 0,25 hoặc "black"; none, default và màu lạ không tính là tô đặc. */
    private static boolean isDarkFill(String color) {
        if ("black".equalsIgnoreCase(color)) {
            return true;
        }
        if (color == null || !HEX_COLOR.matcher(color).matches()) {
            return false;
        }
        String hex = color.length() == 4 ? color.substring(1).replaceAll("(.)", "$1$1") : color.substring(1);
        int rgb = Integer.parseInt(hex, 16);
        double brightness = 0.299 * (rgb >> 16 & 0xFF) + 0.587 * (rgb >> 8 & 0xFF) + 0.114 * (rgb & 0xFF);
        return brightness < 0.25 * 255;
    }

    private static String border(Map<String, String> style, String side) {
        String value = style.get(side);
        return "0".equals(value) || "1".equals(value) ? value : "?";
    }

    private static Double finiteNumber(String value) {
        if (value != null && !value.isBlank()) {
            try {
                double number = Double.parseDouble(value);
                if (Double.isFinite(number) && Math.abs(number) <= 1_000_000_000) {
                    return number;
                }
            } catch (NumberFormatException ignored) {
                // Giá trị style do bài nộp cung cấp có thể không phải số.
            }
        }
        return null;
    }

    private static double offset(String value) {
        Double number = finiteNumber(value);
        return number == null ? 0 : number;
    }

    private static String formatCoordinate(double value) {
        double rounded = Math.rint(value * 100) / 100;
        return rounded == Math.rint(rounded) ? Long.toString((long) rounded) : Double.toString(rounded);
    }

    private record Position(double x, double y) {
        boolean inside(double[] box) {
            return x >= box[0] && x <= box[0] + box[2] && y >= box[1] && y <= box[1] + box[3];
        }
    }

    /** Các {@code mxGraphModel}: gốc là model, hoặc mỗi {@code diagram} của {@code mxfile} (giải nén nếu cần). */
    static List<Element> listGraphModels(String xml) {
        return listGraphModels(xml, MAX_INFLATED_BYTES);
    }

    static List<Element> listGraphModels(String xml, int maxExpandedBytes) {
        if (xml == null) {
            throw new IllegalArgumentException("Sơ đồ không hợp lệ");
        }
        int xmlBytes = xml.getBytes(StandardCharsets.UTF_8).length;
        if (xmlBytes > MAX_XML_BYTES || xmlBytes > maxExpandedBytes) {
            throw new IllegalArgumentException("Sơ đồ quá lớn");
        }
        int[] remainingBytes = {maxExpandedBytes - xmlBytes};
        Document document = SecureXml.parse(xml);
        Element root = document.getDocumentElement();
        String rootName = readNodeName(root);
        if ("mxGraphModel".equals(rootName)) {
            return List.of(root);
        }
        if (!"mxfile".equals(rootName)) {
            throw new IllegalArgumentException("Gốc phải là mxfile hoặc mxGraphModel");
        }
        List<Element> models = new ArrayList<>();
        List<Element> diagrams = listChildren(root, "diagram");
        if (diagrams.size() > MAX_PAGES) {
            throw new IllegalArgumentException("Sơ đồ có quá nhiều trang");
        }
        for (Element diagram : diagrams) {
            List<Element> inline = listChildren(diagram, "mxGraphModel");
            if (!inline.isEmpty()) {
                models.add(inline.get(0));
                continue;
            }
            String packed = diagram.getTextContent() == null ? "" : diagram.getTextContent().strip();
            if (packed.isEmpty()) {
                continue;
            }
            Element model = SecureXml.parse(inflateXml(packed, remainingBytes)).getDocumentElement();
            if (!"mxGraphModel".equals(readNodeName(model))) {
                throw new IllegalArgumentException("Trang sơ đồ không hợp lệ");
            }
            models.add(model);
        }
        return models;
    }

    /** Trang nén của Draw.io: base64 → raw deflate → URL-decode. */
    private static String inflateXml(String packed, int[] remainingBytes) {
        byte[] compressed;
        try {
            compressed = Base64.getDecoder().decode(packed.replaceAll("\\s", ""));
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("Trang sơ đồ không giải được", e);
        }
        Inflater inflater = new Inflater(true);
        try {
            inflater.setInput(compressed);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            while (!inflater.finished()) {
                int n = inflater.inflate(buffer);
                if (n == 0 && (inflater.needsInput() || inflater.needsDictionary())) {
                    break;
                }
                if (n > remainingBytes[0]) {
                    throw new IllegalArgumentException("Trang sơ đồ quá lớn");
                }
                remainingBytes[0] -= n;
                out.write(buffer, 0, n);
            }
            return URLDecoder.decode(out.toString(StandardCharsets.UTF_8), StandardCharsets.UTF_8);
        } catch (DataFormatException e) {
            throw new IllegalArgumentException("Trang sơ đồ không giải được", e);
        } finally {
            inflater.end();
        }
    }

    private static List<Cell> listCells(Element model) {
        List<Cell> cells = new ArrayList<>();
        NodeList all = model.getElementsByTagNameNS("*", "*");
        for (int i = 0; i < all.getLength(); i++) {
            Element element = (Element) all.item(i);
            if (!"mxCell".equals(readNodeName(element))) {
                continue;
            }
            boolean vertex = "1".equals(element.getAttribute("vertex"));
            boolean edge = "1".equals(element.getAttribute("edge"));
            if (!vertex && !edge) {
                continue;
            }
            String id = element.getAttribute("id");
            String label = element.getAttribute("value");
            Node parent = element.getParentNode();
            if (parent instanceof Element wrapper && ("UserObject".equals(readNodeName(wrapper)) || "object".equals(readNodeName(wrapper)))) {
                id = wrapper.getAttribute("id");
                label = wrapper.getAttribute("label");
            }
            String style = element.getAttribute("style");
            String shape = resolveShape(style);
            Map<String, String> properties = parseStyle(style);
            List<Element> geometries = listChildren(element, "mxGeometry");
            Element geometry = geometries.isEmpty() ? null : geometries.get(0);
            cells.add(new Cell(id, edge, element.getAttribute("source"), element.getAttribute("target"),
                    clean(label), shape, properties, element.getAttribute("parent"),
                    vertex ? readBounds(element) : null, vertex ? readRelativeX(element) : 0, geometry,
                    vertex ? describeNotation(properties, shape, label) : ""));
        }
        return cells;
    }

    /** Cặp {@code key=value} của style; token không có dấu bằng (tên shape) do {@link #resolveShape} đọc. */
    private static Map<String, String> parseStyle(String style) {
        Map<String, String> values = new HashMap<>();
        for (String token : style.split(";")) {
            int separator = token.indexOf('=');
            if (separator > 0) {
                values.put(token.substring(0, separator).strip(), token.substring(separator + 1).strip());
            }
        }
        return values;
    }

    /** x của geometry tương đối; với nhãn đường nối là vị trí dọc đường từ −1 (nguồn) tới 1 (đích). */
    private static double readRelativeX(Element cell) {
        for (Element geometry : listChildren(cell, "mxGeometry")) {
            if (!"1".equals(geometry.getAttribute("relative"))) {
                return 0;
            }
            try {
                return readCoordinate(geometry, "x");
            } catch (NumberFormatException e) {
                return 0;
            }
        }
        return 0;
    }

    /**
     * Hình chứa mỗi hình: cha trong XML nếu cha là một hình; nếu không thì hình nhỏ nhất bao trọn nó theo tọa độ,
     * vì khung system boundary thường chỉ nằm đè lên use case chứ không làm cha.
     */
    private static Map<String, String> mapContainers(List<Cell> cells) {
        Map<String, Cell> vertices = new HashMap<>();
        cells.stream().filter(c -> !c.edge()).forEach(c -> vertices.put(c.id(), c));
        List<Cell> topLevel = vertices.values().stream()
                .filter(c -> !vertices.containsKey(c.parent()) && c.bounds() != null).toList();
        Map<String, String> containers = new HashMap<>();
        for (Cell cell : vertices.values()) {
            if (vertices.containsKey(cell.parent())) {
                containers.put(cell.id(), cell.parent());
                continue;
            }
            // shortcut: so từng cặp O(n²); sơ đồ quá MAX_CONTAINMENT_SHAPES hình thì bỏ qua, nâng cấp nếu gặp sơ đồ lớn hơn.
            if (cell.bounds() == null || topLevel.size() > MAX_CONTAINMENT_SHAPES) {
                continue;
            }
            Cell best = null;
            for (Cell other : topLevel) {
                if (other != cell && isInside(cell.bounds(), other.bounds())
                        && (best == null || area(other.bounds()) < area(best.bounds()))) {
                    best = other;
                }
            }
            if (best != null) {
                containers.put(cell.id(), best.id());
            }
        }
        return containers;
    }

    private static boolean isInside(double[] inner, double[] outer) {
        return inner[0] >= outer[0] && inner[1] >= outer[1] && inner[0] + inner[2] <= outer[0] + outer[2]
                && inner[1] + inner[3] <= outer[1] + outer[3] && area(inner) < area(outer);
    }

    private static double area(double[] bounds) {
        return bounds[2] * bounds[3];
    }

    /** {x, y, rộng, cao} từ mxGeometry; thiếu rộng/cao hoặc không đọc được thì null. */
    private static double[] readBounds(Element cell) {
        for (Element geometry : listChildren(cell, "mxGeometry")) {
            try {
                Double width = finiteNumber(geometry.getAttribute("width"));
                Double height = finiteNumber(geometry.getAttribute("height"));
                return width != null && height != null && width > 0 && height > 0
                        ? new double[] {readCoordinate(geometry, "x"), readCoordinate(geometry, "y"), width, height}
                        : null;
            } catch (NumberFormatException e) {
                return null;
            }
        }
        return null;
    }

    private static double readCoordinate(Element geometry, String name) {
        String value = geometry.getAttribute(name);
        if (value.isBlank()) {
            return 0;
        }
        Double coordinate = finiteNumber(value);
        if (coordinate == null) {
            throw new NumberFormatException("Invalid diagram coordinate");
        }
        return coordinate;
    }

    private static String resolveShape(String style) {
        if (style == null || style.isBlank()) {
            return "";
        }
        for (String token : style.split(";")) {
            if (token.startsWith("shape=")) {
                return token.substring(6);
            }
        }
        String first = style.split(";")[0];
        return first.contains("=") ? "" : first;
    }

    /**
     * Bỏ thẻ HTML trong nhãn, giữ stereotype {@code <<include>>}, vạch {@code <hr>} của lớp vẽ trong một ô thành
     * {@code |}, gộp khoảng trắng; nhãn quá dài bị cắt và ghi rõ để AI biết thiếu.
     */
    static String clean(String label) {
        if (label == null) {
            return "";
        }
        // Nhãn không HTML được trình phân tích XML giải sẵn thành <<include>>; tạm đổi sang « » để không bị xóa như thẻ.
        String text = label.replaceAll("<<([^<>]{1,80})>>", "«$1»")
                .replaceAll("(?i)<hr[^>]*>", " | ")
                .replaceAll("(?i)<br\\s*/?>", " ").replaceAll("<[^>]*>", " ")
                .replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
                .replace("«", "<<").replace("»", ">>")
                .replaceAll("\\s+", " ").strip();
        return text.length() > MAX_LABEL ? text.substring(0, MAX_LABEL) + "…(nhãn bị cắt)" : text;
    }

    static String readNodeName(Node node) {
        return node.getLocalName() != null ? node.getLocalName() : node.getNodeName();
    }

    private static List<Element> listChildren(Element parent, String localName) {
        List<Element> result = new ArrayList<>();
        NodeList nodes = parent.getChildNodes();
        for (int i = 0; i < nodes.getLength(); i++) {
            if (nodes.item(i) instanceof Element child && localName.equals(readNodeName(child))) {
                result.add(child);
            }
        }
        return result;
    }

    private record Cell(String id, boolean edge, String source, String target, String label, String shape,
                Map<String, String> style, String parent, double[] bounds, double relativeX, Element geometry,
                String notation) {

        boolean isDashed() {
            return "1".equals(style.get("dashed")) || "true".equals(style.get("dashed"));
        }
    }
}
