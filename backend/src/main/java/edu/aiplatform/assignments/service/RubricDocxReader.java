package edu.aiplatform.assignments.service;

import edu.aiplatform.shared.error.ApiException;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;
import org.apache.poi.xwpf.usermodel.IBodyElement;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFParagraph;
import org.apache.poi.xwpf.usermodel.XWPFTable;
import org.apache.poi.xwpf.usermodel.XWPFTableCell;
import org.apache.poi.xwpf.usermodel.XWPFTableRow;

/**
 * Đọc tệp rubric theo mẫu tệp tải xuống ({@link DocxExporter#exportRubric}): mỗi phần là một dòng tiêu đề "Tên phần (x điểm)"
 * rồi một bảng "Mục chấm | Điểm" (yêu cầu 2026-11-29). Tiêu đề phần là đoạn có chữ gần nhất đứng trước bảng.
 */
final class RubricDocxReader {
    /** Điểm ở cuối tiêu đề phần, như "(4 điểm)" hay "(2.5 points)". */
    private static final Pattern TRAILING_POINTS = Pattern.compile("\\s*\\(\\s*[0-9]+(?:[.,][0-9]+)?\\s*(?:điểm|diem|points?|pts?)\\s*\\)\\s*$",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern NUMBER = Pattern.compile("^[0-9]+(?:[.,][0-9]+)?$");

    /** Một dòng của bảng: {@code points} rỗng khi ô điểm trống hoặc không phải số ({@code rawPoints} giữ chữ gốc). */
    record Row(int rowNo, String text, BigDecimal points, String rawPoints) {
    }

    record Section(String title, List<Row> rows) {
    }

    private RubricDocxReader() {
    }

    static List<Section> read(byte[] bytes) {
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(bytes))) {
            List<Section> sections = new ArrayList<>();
            String lastText = null;
            for (IBodyElement element : doc.getBodyElements()) {
                if (element instanceof XWPFParagraph paragraph) {
                    String text = clean(paragraph.getText());
                    if (!text.isEmpty()) {
                        lastText = text;
                    }
                } else if (element instanceof XWPFTable table) {
                    sections.add(new Section(stripPoints(lastText == null ? "" : lastText), readRows(table)));
                    lastText = null;
                }
            }
            return sections;
        } catch (IOException | RuntimeException e) {
            throw ApiException.createBadRequest("DOCX_INVALID", "Không đọc được tệp DOCX");
        }
    }

    private static List<Row> readRows(XWPFTable table) {
        List<Row> rows = new ArrayList<>();
        List<XWPFTableRow> all = table.getRows();
        for (int i = 0; i < all.size(); i++) {
            List<XWPFTableCell> cells = all.get(i).getTableCells();
            String text = cells.isEmpty() ? "" : clean(cells.get(0).getText());
            String raw = cells.size() < 2 ? "" : clean(cells.get(cells.size() - 1).getText());
            if (i == 0 && isHeader(text, raw)) {
                continue;
            }
            if (text.isEmpty() && raw.isEmpty()) {
                continue;
            }
            rows.add(new Row(i + 1, text, parsePoints(raw), raw));
        }
        return rows;
    }

    private static boolean isHeader(String text, String points) {
        String a = normalize(text);
        String b = normalize(points);
        return (a.equals("muc cham") || a.equals("tieu chi") || a.equals("criterion") || a.equals("criteria")
                || a.equals("item")) && (b.equals("diem") || b.equals("points") || b.equals("point") || b.isEmpty());
    }

    static BigDecimal parsePoints(String raw) {
        String value = raw.replace(" ", "").replace(',', '.');
        if (!NUMBER.matcher(value).matches()) {
            return null;
        }
        return new BigDecimal(value);
    }

    static String stripPoints(String title) {
        return TRAILING_POINTS.matcher(title).replaceFirst("").strip();
    }

    /** So tiêu đề không phân biệt hoa thường, dấu, khoảng trắng thừa. */
    static String normalize(String value) {
        if (value == null) {
            return "";
        }
        String plain = Normalizer.normalize(value, Normalizer.Form.NFD).replaceAll("\\p{M}", "")
                .replace('đ', 'd').replace('Đ', 'D');
        return plain.toLowerCase(Locale.ROOT).replaceAll("\\s+", " ").strip();
    }

    private static String clean(String value) {
        return value == null ? "" : value.replace(' ', ' ').replaceAll("\\s+", " ").strip();
    }
}
