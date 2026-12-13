package edu.aiplatform.assignments.service;

import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import edu.aiplatform.assignments.contract.BlockOrigin;
import edu.aiplatform.assignments.contract.BlockType;
import edu.aiplatform.assignments.contract.DocumentBlock;
import edu.aiplatform.assignments.contract.DocumentFiles;
import edu.aiplatform.assignments.contract.DocumentModel;
import edu.aiplatform.assignments.contract.DocxImportPreview;
import edu.aiplatform.assignments.contract.IDiagramResolver;
import edu.aiplatform.assignments.contract.ValidationIssue;
import edu.aiplatform.files.contract.ArtifactPurpose;
import edu.aiplatform.files.contract.FileRef;
import edu.aiplatform.files.contract.FileUpload;
import edu.aiplatform.files.contract.IArtifact;
import edu.aiplatform.identity.contract.Actor;
import edu.aiplatform.shared.error.ApiException;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.apache.poi.openxml4j.opc.PackagePart;
import org.apache.poi.openxml4j.opc.PackageRelationship;
import org.apache.poi.xwpf.usermodel.BodyElementType;
import org.apache.poi.xwpf.usermodel.IBodyElement;
import org.apache.poi.xwpf.usermodel.UnderlinePatterns;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFHeaderFooter;
import org.apache.poi.xwpf.usermodel.XWPFHyperlink;
import org.apache.poi.xwpf.usermodel.XWPFHyperlinkRun;
import org.apache.poi.xwpf.usermodel.XWPFParagraph;
import org.apache.poi.xwpf.usermodel.XWPFPicture;
import org.apache.poi.xwpf.usermodel.XWPFRun;
import org.apache.poi.xwpf.usermodel.XWPFStyle;
import org.apache.poi.xwpf.usermodel.XWPFTable;
import org.apache.poi.xwpf.usermodel.XWPFTableCell;
import org.apache.poi.xwpf.usermodel.XWPFTableRow;
import org.openxmlformats.schemas.drawingml.x2006.main.CTNonVisualDrawingProps;
import org.openxmlformats.schemas.drawingml.x2006.wordprocessingDrawing.CTAnchor;
import org.openxmlformats.schemas.drawingml.x2006.wordprocessingDrawing.CTInline;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTDrawing;
import org.w3c.dom.Element;
import org.w3c.dom.NamedNodeMap;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

/**
 * Nhập DOCX thành bản xem trước (BR-U07-61, 62; NFR-U07-31): đọc trong bộ nhớ, chặn file nén bất thường; style Word
 * thành heading; đoạn, danh sách, bảng, ảnh thành block. Mỗi ảnh tìm sơ đồ theo mã trong alt text, hyperlink, chunk
 * {@code mxfile} của PNG rồi thuộc tính {@code content} của SVG; không có thì giữ là ảnh (lưu tạm qua U03).
 */
final class DocxImporter {

    static final int MAX_DOCX_BYTES = 20 * 1024 * 1024;
    static final long MAX_UNPACKED_BYTES = 100L * 1024 * 1024;
    static final int MAX_ENTRIES = 2_000;
    private static final Pattern CODE = Pattern.compile("\\[drawio:([^\\]\\s]+)]");
    private static final Pattern LINK = Pattern.compile("/(assignments|attempts)/([0-9a-fA-F-]{36})/diagrams/([0-9a-fA-F-]{36})");
    private static final Set<String> MONO = Set.of("consolas", "courier new", "courier", "monaco", "menlo",
            "source code pro", "roboto mono", "jetbrains mono", "fira code");
    /**
     * Dấu đánh số đầu mục viết tay (yêu cầu 2026-11-05): "1.1", "1.1.2" (có hoặc không dấu chấm cuối), "I.", "1.", "1)",
     * "a.", "A)", "aa." (tầng 4 trình soạn xuất ra, yêu cầu 2026-12-06); và số ghép kiểu cũ "I.1.", "I.1.a.", "I.1.a.aa."
     * (yêu cầu 2026-11-10). Sau dấu là khoảng trắng
     * hoặc hết dòng, để không nhầm "1.5kg".
     */
    private static final String MARKER_NUMBER =
            "(?:(?<multi>\\d{1,2}(?:\\.\\d{1,2})+)\\.?|(?<compound>[IVXLC]{1,6}\\.\\d{1,3}(?:\\.[a-z]{1,3}(?:\\.[a-z]{2,6})?)?)\\.?"
                    + "|(?<roman>[IVXLC]{1,6})[.)]|(?<lroman>[ivx]{2,6})[.)]"
                    + "|(?<dec>\\d{1,2})[.)]|(?<letter>[A-Za-z])[.)]|(?<pair>(?<pairChar>[a-z])\\k<pairChar>)[.)])";
    static final Pattern MARKER = Pattern.compile("^\\s*" + MARKER_NUMBER + "(?:\\s+(?<rest>\\S.*))?$");
    /** Dấu đánh số viết tay ở đầu một đoạn dài hơn (đoạn chỉ in đậm phần số). */
    private static final Pattern MARKER_START = Pattern.compile("^\\s*" + MARKER_NUMBER + "(?=\\s|$)");
    /**
     * Nhãn câu hỏi có từ khóa ở đầu đầu mục: "Câu 1", "Câu hỏi 2", "Bài 1.a", "Question 3", "Part II", "Q4", có thể kèm
     * điểm trong ngoặc ("(2 điểm)", "[0.5 point]"). Nhãn là dấu mục như "1." (yêu cầu 2026-12-03) và được bỏ khỏi tiêu
     * đề, vì trình soạn tự đánh số mục.
     * <ul>
     * <li>Bắt buộc có số sau từ khóa: chữ số, số La Mã từ I đến XXXIX hoặc một chữ cái, để giữ "Câu hỏi: ...",
     * "Lưu ý: ..." và "Phần CLI: ..."; chữ cái phải cách từ khóa, để không nhầm "Tasks: ..." hay "Phần mềm ...".</li>
     * <li>Sau nhãn phải là dấu ngăn: ":" hoặc "："; ".", ")" hoặc gạch ngang kèm khoảng trắng phía sau; hoặc hết dòng.
     * Nhờ vậy "Câu 1.5kg", "Q1-2 ..." và "Q1 Use case" (không có dấu ngăn) giữ nguyên.</li>
     * <li>Trước dấu hai chấm, mọi ngoặc sau nhãn đều bỏ cùng nhãn ("Câu 1 (tiếp theo): ..."). Trước dấu ngăn khác, ngoặc
     * chỉ được bỏ khi chứa một con số (điểm), vì không có dấu hai chấm thì ngoặc có thể là đầu nội dung câu.</li>
     * </ul>
     */
    static final Pattern QUESTION_LABEL = Pattern.compile(
            "(?iu)^(?<key>câu(?:\\s+hỏi)?|bài(?:\\s+tập)?|phần|question|part|task|exercise|problem|q)"
                    + "(?:\\s*(?<dec>\\d{1,3})|\\s+(?<word>x{1,3}(?:ix|iv|v?i{0,3})|ix|iv|vi{0,3}|i{1,3}|[a-z]))"
                    + "(?<sub>(?:\\s*[.)]\\s*(?:\\d{1,3}|[a-z]))*)"
                    + "(?:\\s*[(\\[][^()\\[\\]:：]{0,60}[)\\]]\\s*[.)]?\\s*[:：]\\s*"
                    + "|(?:\\s*[(\\[]\\s*\\d+(?:[.,]\\d+)?\\s*(?:điểm|đ|points?|pts?|marks?)?\\s*[)\\]])?"
                    + "(?:\\s*[.)]?\\s*[:：]\\s*|\\s*[.)]\\s+|\\s*[-–—]\\s+|\\s*[.):：\\-–—]?\\s*$))");
    /**
     * Số hoặc dấu kiểu danh sách gõ tay ở đầu dòng ("1.", "a)", "(2)", "•", "-"), chỉ bỏ qua khi ngay sau là một pattern
     * mục: nhãn có từ khóa ("1. Q1 (0.5 point):") hoặc số nhiều cấp ("1. 2.1.") (yêu cầu 2026-12-06).
     */
    private static final Pattern LIST_PREFIX = Pattern.compile(
            "^\\s*(?:(?:\\d{1,2}|[IVXLC]{1,6}|[ivx]{1,6}|[A-Za-z])[.)]|\\(\\d{1,2}\\)|[•●○◦▪■·*\\-–—➢➤❖✓✔])\\s+");
    static final int MAX_LEVEL = edu.aiplatform.assignments.model.SectionNumbering.MAX_DEPTH;
    static final int MAX_MARKED_CHARS = 200;
    private static final String W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    /** Màu bút highlight có sẵn của Word. */
    private static final Map<String, String> HIGHLIGHTS = Map.ofEntries(
            Map.entry("yellow", "#FFFF00"), Map.entry("green", "#00FF00"), Map.entry("cyan", "#00FFFF"),
            Map.entry("magenta", "#FF00FF"), Map.entry("blue", "#0000FF"), Map.entry("red", "#FF0000"),
            Map.entry("darkBlue", "#000080"), Map.entry("darkCyan", "#008080"), Map.entry("darkGreen", "#008000"),
            Map.entry("darkMagenta", "#800080"), Map.entry("darkRed", "#800000"), Map.entry("darkYellow", "#808000"),
            Map.entry("darkGray", "#808080"), Map.entry("lightGray", "#C0C0C0"), Map.entry("black", "#000000"));
    private static final Map<String, String> UNSUPPORTED = Map.of("txbxContent", "hộp văn bản", "oMath", "công thức",
            "oMathPara", "công thức", "smartArt", "SmartArt", "chart", "biểu đồ");

    private final IArtifact artifacts;

    DocxImporter(IArtifact artifacts) {
        this.artifacts = artifacts;
    }

    DocxImportPreview preview(Actor actor, byte[] bytes, BlockOrigin origin, boolean diagramEnabled,
                              IDiagramResolver resolver) {
        if (bytes == null || bytes.length == 0) {
            throw ApiException.createBadRequest("DOCX_INVALID", "Chưa chọn tệp DOCX");
        }
        if (bytes.length > MAX_DOCX_BYTES) {
            throw ApiException.createPayloadTooLarge("DOCX_TOO_LARGE", "Tệp DOCX tối đa 20 MB");
        }
        checkZip(bytes);
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(bytes))) {
            Reader reader = new Reader(actor, doc, origin, diagramEnabled, resolver);
            reader.readDocument();
            return new DocxImportPreview(new DocumentModel(List.copyOf(reader.blocks)), reader.listWarnings());
        } catch (ApiException e) {
            throw e;
        } catch (IOException | RuntimeException e) {
            throw ApiException.createBadRequest("DOCX_INVALID", "Không đọc được tệp DOCX");
        }
    }

    /** Chặn file nén bất thường: số mục, tổng dung lượng giải nén (đếm byte thật). */
    static void checkZip(byte[] bytes) {
        int entries = 0;
        long total = 0;
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(bytes))) {
            byte[] buffer = new byte[8192];
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                if (++entries > MAX_ENTRIES) {
                    throw ApiException.createBadRequest("DOCX_TOO_MANY_PARTS", "Tệp DOCX có quá nhiều thành phần");
                }
                if (entry.getName().contains("..")) {
                    throw ApiException.createBadRequest("DOCX_INVALID", "Tệp DOCX không hợp lệ");
                }
                int n;
                while ((n = zip.read(buffer)) > 0) {
                    total += n;
                    if (total > MAX_UNPACKED_BYTES) {
                        throw ApiException.createBadRequest("DOCX_UNPACKED_TOO_LARGE", "Tệp DOCX giải nén vượt 100 MB");
                    }
                }
            }
        } catch (IOException e) {
            throw ApiException.createBadRequest("DOCX_INVALID", "Không đọc được tệp DOCX");
        }
        if (entries == 0) {
            throw ApiException.createBadRequest("DOCX_INVALID", "Không đọc được tệp DOCX");
        }
    }

    private final class Reader {
        private final Actor actor;
        private final XWPFDocument doc;
        private final BlockOrigin origin;
        private final boolean diagramEnabled;
        private final IDiagramResolver resolver;
        private final List<DocumentBlock> blocks = new ArrayList<>();
        private final List<ValidationIssue> issues = new ArrayList<>();
        private final Map<String, Integer> unsupported = new LinkedHashMap<>();
        private ObjectNode list;
        private BigInteger listId;
        /** Các mục đang mở từ ngoài vào trong, để xếp cấp mục mới theo số của nhãn (yêu cầu 2026-12-06). */
        private final SectionTree sections = new SectionTree();
        private int skippedImages;
        private boolean truncated;

        Reader(Actor actor, XWPFDocument doc, BlockOrigin origin, boolean diagramEnabled, IDiagramResolver resolver) {
            this.actor = actor;
            this.doc = doc;
            this.origin = origin;
            this.diagramEnabled = diagramEnabled;
            this.resolver = resolver;
        }

        void readDocument() {
            for (IBodyElement element : doc.getBodyElements()) {
                if (element.getElementType() == BodyElementType.PARAGRAPH) {
                    readParagraph((XWPFParagraph) element);
                } else if (element.getElementType() == BodyElementType.TABLE) {
                    endList();
                    readTable((XWPFTable) element);
                } else {
                    endList();
                    unsupported.merge("khối điều khiển nội dung (ví dụ mục lục)", 1, Integer::sum);
                }
            }
            endList();
            boolean headerText = false;
            for (XWPFHeaderFooter part : doc.getHeaderList()) {
                headerText |= part.getText() != null && !part.getText().isBlank();
            }
            for (XWPFHeaderFooter part : doc.getFooterList()) {
                headerText |= part.getText() != null && !part.getText().isBlank();
            }
            if (headerText) {
                unsupported.merge("đầu trang, chân trang", 1, Integer::sum);
            }
        }

        List<ValidationIssue> listWarnings() {
            List<ValidationIssue> all = new ArrayList<>(issues);
            if (!unsupported.isEmpty()) {
                List<String> parts = new ArrayList<>();
                unsupported.forEach((name, count) -> parts.add(count + " " + name));
                all.add(new ValidationIssue("UNSUPPORTED_CONTENT", null, "Đã bỏ: " + String.join(", ", parts)));
            }
            if (skippedImages > 0) {
                all.add(new ValidationIssue("IMAGE_SKIPPED", null,
                        "Bỏ " + skippedImages + " ảnh không đúng loại hoặc quá lớn"));
            }
            if (truncated) {
                all.add(new ValidationIssue("TOO_MANY_BLOCKS", null, "Tài liệu dài quá 2.000 block, phần sau bị bỏ"));
            }
            return List.copyOf(all);
        }

        /** Căn lề của đoạn đang đọc. */
        private String align;

        private void readParagraph(XWPFParagraph p) {
            countUnsupported(p.getCTP().getDomNode());
            String heading = resolveHeadingStyle(p);
            String text = p.getText() == null ? "" : p.getText().replaceAll("\\s+", " ").strip();
            // Mục có đánh số (I., 1., 2.1. viết tay, nhãn "Câu 1:"; số đầu dòng kiểu danh sách trước pattern được bỏ qua)
            // thành mục của cây;
            // bỏ số gốc và nhãn vì trình soạn tự đánh 1., 1.1. (yêu cầu 2026-11-05, 2026-12-03, 2026-12-06).
            Marker marker = detectMarker(p, heading != null, text);
            if (marker != null) {
                endList();
                int level = sections.placeSection(marker);
                {
                    // Mục chưa đặt tên ("2." đứng riêng) vẫn là một mục.
                    ObjectNode content = JsonNodeFactory.instance.objectNode();
                    content.put("style", "H" + level);
                    content.put("text", limitHeading(marker.text()));
                    addBlock(BlockType.HEADING, content);
                }
                readPictures(p);
                return;
            }
            if (heading != null) {
                // Tiêu đề không đánh số là văn bản thường (in đậm như trong tệp).
                endList();
                alignOf(p);
                ArrayNode runs = JsonNodeFactory.instance.arrayNode();
                for (XWPFRun run : p.getRuns()) {
                    appendRun(runs, run);
                }
                runs.forEach(run -> ((ObjectNode) run).put("bold", true));
                flushParagraph(runs);
                readPictures(p);
                return;
            }
            if (p.getNumID() != null) {
                alignOf(p);
                if (findLabel(text) == null || !readBoldLabel(p)) {
                    listItem(p);
                    readPictures(p);
                }
                return;
            }
            endList();
            alignOf(p);
            if (readBoldLabel(p)) {
                return;
            }
            ArrayNode runs = JsonNodeFactory.instance.arrayNode();
            for (XWPFRun run : p.getRuns()) {
                if (!run.getEmbeddedPictures().isEmpty()) {
                    flushParagraph(runs);
                    runs = JsonNodeFactory.instance.arrayNode();
                    readPictures(run);
                }
                appendRun(runs, run);
            }
            flushParagraph(runs);
        }

        private void alignOf(XWPFParagraph p) {
            align = switch (p.getAlignment()) {
                case CENTER -> "CENTER";
                case RIGHT -> "RIGHT";
                case BOTH -> "JUSTIFY";
                default -> null;
            };
        }

        /**
         * Dấu mục của một dòng, chỉ theo pattern ở đầu dòng (yêu cầu 2026-12-06: nhiều người không dùng kiểu tiêu đề):
         * <ul>
         * <li>Nhãn có từ khóa ("Câu 1:", "Question 2 (3 points) –", "Q 3:") là mục kể cả không in đậm, không có kiểu
         * tiêu đề. Dòng có chữ in đậm xen kẽ để {@link #readBoldLabel} tách tên mục và đề bài.</li>
         * <li>Số nhiều cấp ("2.1.") là mục con khi mục cha có số đó đang mở ("2.1." dưới "Q2"), kể cả chữ thường.</li>
         * <li>Số một cấp ("1.", "I.", "a)") phải in đậm cả dòng hoặc nằm trong đoạn kiểu tiêu đề, để các ý liệt kê viết
         * thường trong đề không thành mục. Kiểu tiêu đề chỉ là dấu nhấn như in đậm; cấp của mục vẫn theo số.</li>
         * </ul>
         */
        private Marker detectMarker(XWPFParagraph p, boolean heading, String text) {
            if (text.isEmpty()) {
                return null;
            }
            // Đánh số tự động của Word không còn là dấu mục (yêu cầu 2026-12-06): số đó không nằm trong chữ, nên chỉ
            // xét chữ phía sau ("1. Q1 (0.5 point):" tự động là mục theo "Q1"); không có pattern thì là danh sách.
            boolean emphasized = heading || (isAllBold(p) && text.length() <= MAX_MARKED_CHARS);
            if (emphasized) {
                return parseMarker(text);
            }
            if (text.length() > MAX_MARKED_CHARS || hasBold(p)) {
                return null;
            }
            Marker marker = parseMarker(text);
            if (marker == null) {
                return null;
            }
            return marker.keyword() || (marker.path().size() > 1 && sections.findParent(marker.path()) != null) ? marker : null;
        }

        private boolean hasBold(XWPFParagraph p) {
            for (XWPFRun run : p.getRuns()) {
                String t = run.text();
                if (t != null && !t.isBlank() && run.isBold()) {
                    return true;
                }
            }
            return false;
        }

        /**
         * Đoạn bắt đầu bằng nhãn và còn đề bài phía sau ("<b>Câu 1:</b> Vẽ use case ...", "<b>Question 1</b> (0.5 point):
         * ...") thành mục, phần chữ thường sau nhãn thành đoạn đề bài; chữ in đậm còn lại sau nhãn là tên mục (yêu cầu
         * 2026-12-03). Nhãn có từ khóa không cần in đậm (yêu cầu 2026-12-06); số viết tay ("1.") phải in đậm. Đoạn in đậm
         * cả đoạn mà dài thì mục không có tên, cả phần sau nhãn là đề bài. Đoạn có ảnh giữ cách đọc cũ.
         */
        private boolean readBoldLabel(XWPFParagraph p) {
            if (p.getRuns().stream().anyMatch(run -> !run.getEmbeddedPictures().isEmpty())) {
                return false;
            }
            ArrayNode runs = JsonNodeFactory.instance.arrayNode();
            for (XWPFRun run : p.getRuns()) {
                appendRun(runs, run);
            }
            StringBuilder raw = new StringBuilder();
            int boldEnd = 0;
            boolean inBold = true;
            for (var run : runs) {
                String nfc = java.text.Normalizer.normalize(run.path("text").asText(""), java.text.Normalizer.Form.NFC);
                ((ObjectNode) run).put("text", nfc);
                raw.append(nfc);
                inBold &= run.path("bold").asBoolean(false) || nfc.isBlank();
                boldEnd += inBold ? nfc.length() : 0;
            }
            LabelSpan label = findLabel(raw.toString());
            if (label == null || (!label.marker().keyword() && label.numberEnd() > boldEnd)) {
                return false;
            }
            // In đậm hết cả đoạn thì không tách được tên mục: mục không tên, phần sau nhãn là đề bài.
            int titleEnd = boldEnd >= raw.length() ? label.end() : Math.max(label.end(), boldEnd);
            if (raw.substring(titleEnd).isBlank()) {
                return false;
            }
            endList();
            ObjectNode content = JsonNodeFactory.instance.objectNode();
            content.put("style", "H" + sections.placeSection(label.marker()));
            content.put("text", limitHeading(raw.substring(label.end(), titleEnd).replaceAll("\\s+", " ").strip()));
            addBlock(BlockType.HEADING, content);
            flushParagraph(dropLeadingText(runs, titleEnd));
            return true;
        }

        private boolean isAllBold(XWPFParagraph p) {
            boolean any = false;
            for (XWPFRun run : p.getRuns()) {
                String t = run.text();
                if (t == null || t.isBlank()) {
                    continue;
                }
                if (!run.isBold()) {
                    return false;
                }
                any = true;
            }
            return any;
        }

        private void flushParagraph(ArrayNode runs) {
            boolean hasText = false;
            for (var run : runs) {
                hasText |= !run.path("text").asText("").isBlank();
            }
            if (hasText) {
                ObjectNode content = JsonNodeFactory.instance.objectNode();
                content.set("runs", runs);
                if (align != null) {
                    content.put("align", align);
                }
                addBlock(BlockType.PARAGRAPH, content);
            }
        }

        private void listItem(XWPFParagraph p) {
            if (list == null || !p.getNumID().equals(listId)) {
                endList();
                list = JsonNodeFactory.instance.objectNode();
                String format = p.getNumFmt();
                list.put("ordered", format != null && !format.equalsIgnoreCase("bullet") && !format.equalsIgnoreCase("none"));
                list.putArray("items");
                listId = p.getNumID();
            }
            ArrayNode items = (ArrayNode) list.get("items");
            if (items.size() >= DocumentModelService.MAX_ITEMS) {
                return;
            }
            ObjectNode item = items.addObject();
            item.put("level", p.getNumIlvl() == null ? 0 : Math.max(0, Math.min(4, p.getNumIlvl().intValue())));
            ArrayNode runs = item.putArray("runs");
            for (XWPFRun run : p.getRuns()) {
                appendRun(runs, run);
            }
        }

        private void endList() {
            if (list != null) {
                addBlock(BlockType.LIST, list);
                list = null;
                listId = null;
            }
        }

        private void readTable(XWPFTable table) {
            ObjectNode content = JsonNodeFactory.instance.objectNode();
            List<XWPFTableRow> rows = table.getRows();
            content.put("headerRow", !rows.isEmpty() && rows.get(0).isRepeatHeader());
            ArrayNode outRows = content.putArray("rows");
            for (XWPFTableRow row : rows.subList(0, Math.min(rows.size(), DocumentModelService.MAX_ROWS))) {
                ArrayNode outRow = outRows.addArray();
                List<XWPFTableCell> cells = row.getTableCells();
                for (XWPFTableCell cell : cells.subList(0, Math.min(cells.size(), DocumentModelService.MAX_CELLS))) {
                    ArrayNode runs = outRow.addObject().putArray("runs");
                    List<XWPFParagraph> paragraphs = cell.getParagraphs();
                    for (int i = 0; i < paragraphs.size(); i++) {
                        if (i > 0) {
                            runs.addObject().put("text", "\n");
                        }
                        for (XWPFRun run : paragraphs.get(i).getRuns()) {
                            if (!run.getEmbeddedPictures().isEmpty()) {
                                unsupported.merge("ảnh trong bảng", run.getEmbeddedPictures().size(), Integer::sum);
                            }
                            appendRun(runs, run);
                        }
                    }
                    if (!cell.getTables().isEmpty()) {
                        unsupported.merge("bảng lồng trong bảng", cell.getTables().size(), Integer::sum);
                    }
                }
                if (outRow.isEmpty()) {
                    outRow.addObject().putArray("runs");
                }
            }
            if (outRows.isEmpty()) {
                return;
            }
            if (rows.size() > DocumentModelService.MAX_ROWS) {
                unsupported.merge("hàng bảng vượt " + DocumentModelService.MAX_ROWS, 1, Integer::sum);
            }
            addBlock(BlockType.TABLE, content);
        }

        private void appendRun(ArrayNode runs, XWPFRun run) {
            String text = run.text();
            if (text == null || text.isEmpty()) {
                return;
            }
            // Định dạng đặt bằng kiểu ký tự của Word (Strong, Emphasis) cũng giữ lại (yêu cầu 2026-11-25).
            String charStyle = run.getStyle();
            boolean bold = run.isBold() || "Strong".equalsIgnoreCase(charStyle);
            boolean italic = run.isItalic() || "Emphasis".equalsIgnoreCase(charStyle);
            boolean underline = run.getUnderline() != null && run.getUnderline() != UnderlinePatterns.NONE;
            String font = run.getFontFamily();
            boolean code = font != null && MONO.contains(font.toLowerCase(Locale.ROOT));
            boolean strike = run.isStrikeThrough();
            String rawColor = run.getColor();
            String color = rawColor != null && rawColor.matches("[0-9a-fA-F]{6}") && !rawColor.equals("000000")
                    ? "#" + rawColor.toUpperCase(Locale.ROOT) : null;
            String highlight = readHighlight(run);
            if (!runs.isEmpty()) {
                ObjectNode last = (ObjectNode) runs.get(runs.size() - 1);
                if (last.path("bold").asBoolean(false) == bold && last.path("italic").asBoolean(false) == italic
                        && last.path("underline").asBoolean(false) == underline
                        && last.path("code").asBoolean(false) == code
                        && last.path("strike").asBoolean(false) == strike
                        && java.util.Objects.equals(last.path("color").asText(null), color)
                        && java.util.Objects.equals(last.path("highlight").asText(null), highlight)) {
                    last.put("text", last.path("text").asText("") + text);
                    return;
                }
            }
            ObjectNode next = runs.addObject();
            next.put("text", text);
            if (bold) {
                next.put("bold", true);
            }
            if (italic) {
                next.put("italic", true);
            }
            if (underline) {
                next.put("underline", true);
            }
            if (code) {
                next.put("code", true);
            }
            if (strike) {
                next.put("strike", true);
            }
            if (color != null) {
                next.put("color", color);
            }
            if (highlight != null) {
                next.put("highlight", highlight);
            }
        }

        /** Màu tô nền của chữ: tô bằng shading (tệp xuất từ nền tảng) hoặc bút highlight của Word; không tô thì null. */
        private static String readHighlight(XWPFRun run) {
            org.w3c.dom.Node rPr = null;
            for (org.w3c.dom.Node child = run.getCTR().getDomNode().getFirstChild(); child != null; child = child.getNextSibling()) {
                if ("rPr".equals(child.getLocalName())) {
                    rPr = child;
                }
            }
            if (rPr == null) {
                return null;
            }
            for (org.w3c.dom.Node child = rPr.getFirstChild(); child != null; child = child.getNextSibling()) {
                if (!(child instanceof org.w3c.dom.Element element)) {
                    continue;
                }
                if ("shd".equals(element.getLocalName())) {
                    String fill = element.getAttributeNS(W_NS, "fill");
                    if (fill.matches("[0-9a-fA-F]{6}") && !fill.equalsIgnoreCase("FFFFFF")) {
                        return "#" + fill.toUpperCase(Locale.ROOT);
                    }
                }
                if ("highlight".equals(element.getLocalName())) {
                    String named = HIGHLIGHTS.get(element.getAttributeNS(W_NS, "val"));
                    if (named != null) {
                        return named;
                    }
                }
            }
            return null;
        }

        private void readPictures(XWPFParagraph p) {
            for (XWPFRun run : p.getRuns()) {
                if (!run.getEmbeddedPictures().isEmpty()) {
                    readPictures(run);
                }
            }
        }

        private void readPictures(XWPFRun run) {
            List<DrawingInfo> drawings = listDrawings(run);
            String runLink = run instanceof XWPFHyperlinkRun hyperlinkRun ? resolveUrl(hyperlinkRun) : null;
            List<XWPFPicture> pictures = run.getEmbeddedPictures();
            for (int i = 0; i < pictures.size(); i++) {
                XWPFPicture picture = pictures.get(i);
                DrawingInfo info = i < drawings.size() ? drawings.get(i) : new DrawingInfo(null, null);
                String alt = info.description() != null && !info.description().isBlank() ? info.description()
                        : picture.getDescription();
                readPicture(picture, alt == null ? "" : alt, info.link() != null ? info.link() : runLink);
            }
        }

        private void readPicture(XWPFPicture picture, String alt, String link) {
            byte[] data = picture.getPictureData() == null ? null : picture.getPictureData().getData();
            String cleanAlt = CODE.matcher(alt).replaceAll("").strip();
            if (cleanAlt.length() > DocumentModelService.MAX_ALT) {
                cleanAlt = cleanAlt.substring(0, DocumentModelService.MAX_ALT);
            }
            Matcher code = CODE.matcher(alt);
            String xml = null;
            String how = null;
            boolean looked = false;
            if (code.find()) {
                looked = true;
                xml = resolve(code.group(1));
                how = "DIAGRAM_RESTORED_BY_CODE";
            }
            if (xml == null && link != null) {
                Matcher matcher = LINK.matcher(link);
                if (matcher.find()) {
                    looked = true;
                    xml = resolve((matcher.group(1).equals("attempts") ? "attempt/" : "") + matcher.group(2) + "/"
                            + matcher.group(3));
                    how = "DIAGRAM_RESTORED_BY_LINK";
                }
            }
            if (xml == null && data != null) {
                xml = PngChunks.readMxfile(data).filter(x -> DiagramXml.validate(x).isEmpty()).orElse(null);
                how = "DIAGRAM_RESTORED_BY_PNG";
            }
            String svg = extractSvg(picture, data);
            if (xml == null && svg != null) {
                xml = extractSvgContent(svg);
                how = "DIAGRAM_RESTORED_BY_SVG";
            }
            UUID id = UUID.randomUUID();
            if (xml != null && diagramEnabled) {
                ObjectNode content = JsonNodeFactory.instance.objectNode();
                content.put("diagramType", "OTHER");
                content.put("xml", xml);
                content.put("alt", cleanAlt);
                if (svg != null) {
                    SvgSanitizer.sanitize(svg).ifPresent(clean -> content.put("svgPreview", clean));
                }
                // Ảnh PNG của sơ đồ trong tệp Word là ảnh thật của sơ đồ: giữ để tải DOCX lại có đúng ảnh (yêu cầu
                // 2026-11-27); bỏ qua ảnh đại diện hay ảnh trắng do chính hệ thống dựng khi xuất.
                if (data != null && PngChunks.isPng(data) && data.length <= PngChunks.MAX_DIAGRAM_PNG_BYTES
                        && !java.util.Arrays.equals(data, PngChunks.drawDiagramPlaceholder(xml))
                        && !java.util.Arrays.equals(data, PngChunks.drawBlankDiagram(xml))) {
                    content.put("pngPreview", "data:image/png;base64," + java.util.Base64.getEncoder().encodeToString(data));
                }
                if (addBlock(id, BlockType.DIAGRAM, content)) {
                    issues.add(new ValidationIssue(how, id, "Khôi phục sơ đồ"));
                }
                return;
            }
            if (xml != null || looked) {
                issues.add(new ValidationIssue("DIAGRAM_KEPT_AS_IMAGE", id, xml != null
                        ? "Bài chưa bật sơ đồ, sơ đồ được nhập thành ảnh" : "Không đọc được sơ đồ gốc, giữ là ảnh"));
            }
            store(id, picture, data, cleanAlt);
        }

        private void store(UUID id, XWPFPicture picture, byte[] data, String alt) {
            if (data == null || data.length == 0) {
                skippedImages++;
                return;
            }
            String name = picture.getPictureData().getFileName();
            FileRef ref;
            try (InputStream in = new ByteArrayInputStream(data)) {
                ref = artifacts.store(actor, ArtifactPurpose.DOCUMENT_IMAGE,
                        new FileUpload(name == null ? "image" : name, data.length, in));
            } catch (IOException | RuntimeException e) {
                skippedImages++;
                return;
            }
            ObjectNode content = JsonNodeFactory.instance.objectNode();
            content.put(DocumentFiles.FILE_REF, ref.value());
            content.put("alt", alt);
            PngChunks.readSize(data).ifPresent(size -> content.put("width", Math.max(16, Math.min(600, size[0]))));
            addBlock(id, BlockType.IMAGE, content);
        }

        private String resolve(String ref) {
            try {
                return resolver == null ? null : resolver.resolveXml(ref)
                        .filter(x -> DiagramXml.validate(x).isEmpty()).orElse(null);
            } catch (RuntimeException e) {
                return null;
            }
        }

        /** SVG của ảnh: chính ảnh nếu là SVG, hoặc phần {@code svgBlip} Word lưu kèm ảnh PNG dự phòng. */
        private String extractSvg(XWPFPicture picture, byte[] data) {
            if (data != null && looksLikeSvg(data)) {
                return new String(data, java.nio.charset.StandardCharsets.UTF_8);
            }
            Element blip = findElement(picture.getCTPicture().getDomNode(), "svgBlip");
            if (blip == null) {
                return null;
            }
            String rid = readAttribute(blip, "embed");
            if (rid == null) {
                return null;
            }
            try {
                PackagePart part = doc.getPackagePart();
                PackageRelationship relationship = part.getRelationship(rid);
                if (relationship == null) {
                    return null;
                }
                try (InputStream in = part.getRelatedPart(relationship).getInputStream()) {
                    byte[] bytes = in.readNBytes(SvgSanitizer.MAX_SVG_BYTES + 1);
                    return bytes.length > SvgSanitizer.MAX_SVG_BYTES ? null
                            : new String(bytes, java.nio.charset.StandardCharsets.UTF_8);
                }
            } catch (Exception e) {
                return null;
            }
        }

        private String extractSvgContent(String svg) {
            try {
                Element root = SecureXml.parse(SecureXml.stripPrologue(svg)).getDocumentElement();
                String content = root.getAttribute("content");
                return content != null && !content.isBlank() && DiagramXml.validate(content).isEmpty() ? content : null;
            } catch (IllegalArgumentException e) {
                return null;
            }
        }

        private List<DrawingInfo> listDrawings(XWPFRun run) {
            List<DrawingInfo> result = new ArrayList<>();
            for (CTDrawing drawing : run.getCTR().getDrawingList()) {
                for (CTInline inline : drawing.getInlineList()) {
                    result.add(readDrawingInfo(inline.getDocPr()));
                }
                for (CTAnchor anchor : drawing.getAnchorList()) {
                    result.add(readDrawingInfo(anchor.getDocPr()));
                }
            }
            return result;
        }

        private DrawingInfo readDrawingInfo(CTNonVisualDrawingProps props) {
            if (props == null) {
                return new DrawingInfo(null, null);
            }
            String link = null;
            if (props.isSetHlinkClick() && props.getHlinkClick().getId() != null) {
                try {
                    PackageRelationship relationship = doc.getPackagePart().getRelationship(props.getHlinkClick().getId());
                    link = relationship == null ? null : relationship.getTargetURI().toString();
                } catch (RuntimeException e) {
                    link = null;
                }
            }
            return new DrawingInfo(props.getDescr(), link);
        }

        private String resolveUrl(XWPFHyperlinkRun run) {
            try {
                XWPFHyperlink hyperlink = run.getHyperlink(doc);
                return hyperlink == null ? null : hyperlink.getURL();
            } catch (RuntimeException e) {
                return null;
            }
        }

        private String resolveHeadingStyle(XWPFParagraph p) {
            String id = p.getStyleID();
            if (id == null) {
                return null;
            }
            String name = id;
            XWPFStyle style = doc.getStyles() == null ? null : doc.getStyles().getStyle(id);
            if (style != null && style.getName() != null) {
                name = style.getName();
            }
            String key = name.toLowerCase(Locale.ROOT).replace(" ", "");
            String idKey = id.toLowerCase(Locale.ROOT).replace(" ", "");
            for (String candidate : List.of(key, idKey)) {
                if (candidate.equals("title")) {
                    return "TITLE";
                }
                if (candidate.equals("subtitle")) {
                    return "SUBTITLE";
                }
                if (candidate.length() == 8 && candidate.startsWith("heading") && candidate.charAt(7) >= '1'
                        && candidate.charAt(7) <= '6') {
                    return "H" + candidate.charAt(7);
                }
            }
            return null;
        }

        private void countUnsupported(Node node) {
            NodeList children = node.getChildNodes();
            for (int i = 0; i < children.getLength(); i++) {
                Node child = children.item(i);
                if (child instanceof Element element) {
                    String name = DiagramXml.readNodeName(element);
                    if (UNSUPPORTED.containsKey(name)) {
                        unsupported.merge(UNSUPPORTED.get(name), 1, Integer::sum);
                        continue;
                    }
                    if (name.equals("graphicData")) {
                        String uri = element.getAttribute("uri");
                        if (uri.endsWith("/diagram")) {
                            unsupported.merge("SmartArt", 1, Integer::sum);
                        } else if (uri.endsWith("/chart")) {
                            unsupported.merge("biểu đồ", 1, Integer::sum);
                        }
                    }
                    countUnsupported(element);
                }
            }
        }

        private void addBlock(BlockType type, ObjectNode content) {
            addBlock(UUID.randomUUID(), type, content);
        }

        private boolean addBlock(UUID id, BlockType type, ObjectNode content) {
            if (blocks.size() >= DocumentModelService.MAX_BLOCKS) {
                truncated = true;
                return false;
            }
            blocks.add(new DocumentBlock(id, origin, type, content));
            return true;
        }
    }

    private record DrawingInfo(String description, String link) {
    }

    private static String limitHeading(String text) {
        return text.length() > DocumentModelService.MAX_HEADING ? text.substring(0, DocumentModelService.MAX_HEADING) : text;
    }

    /**
     * Một dấu mục: kiểu (ROMAN, DEC, UPPER, LOWER, LROMAN; nhãn có từ khóa thêm từ khóa phía trước như "question DEC"),
     * chữ sau dấu và đường số đã chuẩn hóa ("Question 2" là [2], "2.1." là [2, 1], "II.1.a" là [2, 1, a]; số La Mã đổi
     * thành số, chữ cái viết thường). Đánh số tự động của Word không có đường số.
     */
    record Marker(String kind, String text, List<String> path) {

        /** Nhãn có từ khóa ("Câu 1", "Q2"): là mục kể cả khi không in đậm. */
        boolean keyword() {
            return kind.indexOf(' ') > 0;
        }
    }

    /** Các mục đang mở khi đọc đề theo thứ tự; dùng chung cho nhập DOCX và nhập ảnh/PDF (yêu cầu 2026-12-09). */
    static final class SectionTree {
        private final List<OpenSection> open = new ArrayList<>();

        /**
         * Cấp của mục mới theo số của nhãn (yêu cầu 2026-12-06), rồi mở mục đó:
         * <ol>
         * <li>Số nhiều cấp tìm mục cha có số trùng phần đầu: "2.1." nằm dưới mục số 2 ("Q2", "Câu 2", "2."), "2.1.a"
         * nằm dưới "2.1".</li>
         * <li>Không có mục cha như vậy thì mục đang mở cùng kiểu nhãn và cùng số cấp là mục anh em: "Q2" sau "Q1",
         * "2.2." sau "2.1.".</li>
         * <li>Kiểu nhãn mới thì là mục con của mục trong cùng đang mở ("a)" dưới "Q2", "Câu 1" dưới "Phần I").</li>
         * </ol>
         */
        int placeSection(Marker marker) {
            int level = Math.max(1, Math.min(MAX_LEVEL, resolveLevel(marker)));
            while (!open.isEmpty() && open.get(open.size() - 1).level() >= level) {
                open.remove(open.size() - 1);
            }
            open.add(new OpenSection(marker.kind(), marker.path(), level));
            return level;
        }

        private int resolveLevel(Marker marker) {
            List<String> path = marker.path();
            OpenSection parent = findParent(path);
            if (parent != null) {
                return parent.level() + path.size() - parent.path().size();
            }
            for (int i = open.size() - 1; i >= 0; i--) {
                OpenSection section = open.get(i);
                if (section.kind().equals(marker.kind()) && section.path().size() == path.size()) {
                    return section.level();
                }
            }
            return open.isEmpty() ? 1 : open.get(open.size() - 1).level() + 1;
        }

        /** Mục đang mở trong cùng có số là phần đầu của {@code path} ("2" của "2.1"); null nếu không có. */
        OpenSection findParent(List<String> path) {
            if (path.size() < 2) {
                return null;
            }
            for (int i = open.size() - 1; i >= 0; i--) {
                List<String> own = open.get(i).path();
                if (!own.isEmpty() && own.size() < path.size() && path.subList(0, own.size()).equals(own)) {
                    return open.get(i);
                }
            }
            return null;
        }

        boolean hasParent(List<String> path) {
            return findParent(path) != null;
        }
    }

    /** Một mục đang mở khi đọc tệp: kiểu nhãn, đường số và cấp. */
    private record OpenSection(String kind, List<String> path, int level) {
    }

    /** Số của nhãn thành khóa so sánh: "02" thành "2", số La Mã thành số, chữ cái viết thường. */
    static String numberKey(String token, boolean roman) {
        String value = token.strip();
        if (!value.isEmpty() && value.chars().allMatch(Character::isDigit)) {
            return String.valueOf(Integer.parseInt(value));
        }
        return roman ? String.valueOf(romanValue(value)) : value.toLowerCase(Locale.ROOT);
    }

    static int romanValue(String roman) {
        int total = 0;
        int previous = 0;
        for (int i = roman.length() - 1; i >= 0; i--) {
            int value = switch (Character.toUpperCase(roman.charAt(i))) {
                case 'I' -> 1;
                case 'V' -> 5;
                case 'X' -> 10;
                case 'L' -> 50;
                case 'C' -> 100;
                default -> 0;
            };
            total += value < previous ? -value : value;
            previous = Math.max(previous, value);
        }
        return total;
    }

    /** Các số con sau số đầu ("2.1.a" thành [1, a]). */
    private static List<String> subKeys(String dotted) {
        List<String> keys = new ArrayList<>();
        for (String part : dotted.split("[.)]")) {
            if (!part.isBlank()) {
                keys.add(numberKey(part, false));
            }
        }
        return keys;
    }

    /**
     * Dấu mục ở đầu dòng: số viết tay ("1.", "I.", "a)") theo {@link #MARKER}, hoặc nhãn câu hỏi có từ khóa ("Câu 1:",
     * "Q1.", "Part II -") theo {@link #QUESTION_LABEL} (yêu cầu 2026-12-03). Số kiểu danh sách trước một pattern
     * ("1. Câu 1: Vẽ", "• 2.1.") chỉ là trang trí: mục theo pattern phía sau (yêu cầu 2026-12-06).
     */
    static Marker parseMarker(String text) {
        int prefix = listPrefixEnd(text);
        if (prefix > 0) {
            return parseMarker(text.substring(prefix));
        }
        Matcher m = MARKER.matcher(text);
        if (!m.matches()) {
            return parseQuestionLabel(text);
        }
        String rest = stripQuestionLabel(m.group("rest") == null ? "" : m.group("rest").strip());
        if (m.group("compound") != null) {
            String compound = m.group("compound");
            int dot = compound.indexOf('.');
            List<String> path = new ArrayList<>(List.of(numberKey(compound.substring(0, dot), true)));
            path.addAll(subKeys(compound.substring(dot)));
            return new Marker("ROMAN", rest, List.copyOf(path));
        }
        if (m.group("multi") != null) {
            return new Marker("DEC", rest, List.copyOf(subKeys(m.group("multi"))));
        }
        if (m.group("dec") != null) {
            return new Marker("DEC", rest, List.of(numberKey(m.group("dec"), false)));
        }
        if (m.group("roman") != null) {
            String roman = m.group("roman");
            // Một chữ cái khác I, V, X (ví dụ "C.") là chữ cái, không phải số La Mã.
            if (roman.length() == 1 && "IVX".indexOf(roman.charAt(0)) < 0) {
                return new Marker("UPPER", rest, List.of(numberKey(roman, false)));
            }
            return new Marker("ROMAN", rest, List.of(numberKey(roman, true)));
        }
        if (m.group("lroman") != null) {
            return new Marker("LROMAN", rest, List.of(numberKey(m.group("lroman"), true)));
        }
        if (m.group("pair") != null) {
            return new Marker("PAIR", rest, List.of(numberKey(m.group("pairChar"), false)));
        }
        String letter = m.group("letter");
        return new Marker(Character.isUpperCase(letter.charAt(0)) ? "UPPER" : "LOWER", rest,
                List.of(numberKey(letter, false)));
    }

    /**
     * Nhãn câu hỏi có từ khóa thành dấu mục. Kiểu gồm cả từ khóa, để "Phần I" và "Câu 1" thành hai cấp; số con
     * ("Bài 1.a") nằm trong đường số nên sâu thêm một cấp như "1.1".
     */
    static Marker parseQuestionLabel(String text) {
        String normalized = java.text.Normalizer.normalize(text, java.text.Normalizer.Form.NFC);
        Matcher label = QUESTION_LABEL.matcher(normalized);
        if (!label.lookingAt()) {
            return null;
        }
        String keyword = label.group("key").toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
        String word = label.group("word");
        String number = word == null ? "DEC"
                : word.length() > 1 || "IVXivx".indexOf(word.charAt(0)) >= 0 ? "ROMAN"
                : Character.isUpperCase(word.charAt(0)) ? "UPPER" : "LOWER";
        List<String> path = new ArrayList<>();
        path.add(word == null ? numberKey(label.group("dec"), false) : numberKey(word, "ROMAN".equals(number)));
        path.addAll(subKeys(label.group("sub")));
        return new Marker(keyword + " " + number, normalized.substring(label.end()).strip(), List.copyOf(path));
    }

    /** Nhãn ở đầu một đoạn: dấu mục, vị trí hết phần số (phải in đậm) và vị trí hết cả nhãn, kể cả dấu ngăn. */
    record LabelSpan(Marker marker, int numberEnd, int end) {
    }

    /** Nhãn ở đầu đoạn: số viết tay ("1.", "a)"), có thể kèm nhãn có từ khóa sau đó, hoặc nhãn có từ khóa ("Câu 1:"). */
    static LabelSpan findLabel(String raw) {
        int prefix = listPrefixEnd(raw);
        if (prefix > 0) {
            LabelSpan inner = findLabel(raw.substring(prefix));
            return new LabelSpan(inner.marker(), prefix + inner.numberEnd(), prefix + inner.end());
        }
        Matcher number = MARKER_START.matcher(raw);
        if (number.lookingAt()) {
            Marker marker = parseMarker(raw.substring(0, number.end()).strip());
            int end = number.end();
            while (end < raw.length() && Character.isWhitespace(raw.charAt(end))) {
                end++;
            }
            Matcher label = QUESTION_LABEL.matcher(raw).region(end, raw.length());
            return new LabelSpan(marker, number.end(), label.lookingAt() ? label.end() : end);
        }
        Matcher label = QUESTION_LABEL.matcher(raw);
        if (!label.lookingAt()) {
            return null;
        }
        int numberEnd = label.end(label.group("dec") != null ? "dec" : "word");
        return new LabelSpan(parseQuestionLabel(raw.substring(0, label.end())), numberEnd, label.end());
    }

    /** Độ dài số kiểu danh sách ở đầu dòng ({@link #LIST_PREFIX}) khi sau nó là một pattern mục; 0 nếu không. */
    static int listPrefixEnd(String text) {
        Matcher prefix = LIST_PREFIX.matcher(text);
        if (!prefix.lookingAt()) {
            return 0;
        }
        String rest = text.substring(prefix.end());
        if (QUESTION_LABEL.matcher(java.text.Normalizer.normalize(rest, java.text.Normalizer.Form.NFC)).lookingAt()) {
            return prefix.end();
        }
        Matcher number = MARKER_START.matcher(rest);
        return number.lookingAt() && (number.group("multi") != null || number.group("compound") != null) ? prefix.end() : 0;
    }

    /** Bỏ {@code count} ký tự đầu của các run (giữ định dạng phần còn lại) và khoảng trắng đầu đoạn còn lại. */
    static ArrayNode dropLeadingText(ArrayNode runs, int count) {
        ArrayNode kept = JsonNodeFactory.instance.arrayNode();
        int skip = count;
        for (var run : runs) {
            String text = run.path("text").asText("");
            String rest = skip >= text.length() ? "" : text.substring(skip);
            skip = Math.max(0, skip - text.length());
            if (kept.isEmpty()) {
                rest = rest.stripLeading();
            }
            if (!rest.isEmpty()) {
                kept.add(((ObjectNode) run.deepCopy()).put("text", rest));
            }
        }
        return kept;
    }

    /**
     * Bỏ nhãn câu hỏi ở đầu tiêu đề ("Câu 1: Vẽ use case", "Q1. Vẽ use case" thành "Vẽ use case"). Chỉ có nhãn ("Câu 1:")
     * thì tiêu đề trống: mục vẫn có số của trình soạn.
     */
    static String stripQuestionLabel(String title) {
        String normalized = java.text.Normalizer.normalize(title, java.text.Normalizer.Form.NFC);
        Matcher label = QUESTION_LABEL.matcher(normalized);
        return label.lookingAt() ? normalized.substring(label.end()).strip() : title;
    }

    private static boolean looksLikeSvg(byte[] data) {
        int length = Math.min(data.length, 512);
        String head = new String(data, 0, length, java.nio.charset.StandardCharsets.UTF_8).toLowerCase(Locale.ROOT);
        return head.contains("<svg");
    }

    private static Element findElement(Node node, String localName) {
        if (node instanceof Element element && localName.equals(DiagramXml.readNodeName(element))) {
            return element;
        }
        NodeList children = node.getChildNodes();
        for (int i = 0; i < children.getLength(); i++) {
            Element found = findElement(children.item(i), localName);
            if (found != null) {
                return found;
            }
        }
        return null;
    }

    private static String readAttribute(Element element, String localName) {
        NamedNodeMap attributes = element.getAttributes();
        for (int i = 0; i < attributes.getLength(); i++) {
            Node attribute = attributes.item(i);
            if (localName.equals(DiagramXml.readNodeName(attribute))) {
                return attribute.getNodeValue();
            }
        }
        return null;
    }

    static Optional<String> parseCode(String alt) {
        Matcher matcher = CODE.matcher(alt == null ? "" : alt);
        return matcher.find() ? Optional.of(matcher.group(1)) : Optional.empty();
    }
}
