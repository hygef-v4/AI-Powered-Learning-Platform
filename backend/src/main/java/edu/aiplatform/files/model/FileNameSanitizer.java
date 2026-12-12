package edu.aiplatform.files.model;

/**
 * Làm sạch tên tệp gốc: bỏ đường dẫn, ký tự điều khiển (gồm ký tự điều khiển hướng chữ), cắt còn 255 ký tự
 * (BR-U03-08).
 */
public final class FileNameSanitizer {

    static final int MAX_LENGTH = 255;
    static final String FALLBACK = "tep";

    private FileNameSanitizer() {
    }

    public static String sanitize(String name) {
        if (name == null) {
            return FALLBACK;
        }
        String base = name.substring(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
        String cleaned = base.codePoints()
                .filter(cp -> !Character.isISOControl(cp) && !isBidiControl(cp))
                .collect(StringBuilder::new, StringBuilder::appendCodePoint, StringBuilder::append)
                .toString().strip();
        if (cleaned.isEmpty() || cleaned.equals(".") || cleaned.equals("..")) {
            return FALLBACK;
        }
        if (cleaned.length() > MAX_LENGTH) {
            int end = Character.isHighSurrogate(cleaned.charAt(MAX_LENGTH - 1)) ? MAX_LENGTH - 1 : MAX_LENGTH;
            cleaned = cleaned.substring(0, end);
        }
        return cleaned;
    }

    /**
     * Ký tự đổi hướng hiển thị (vd. U+202E làm "baitap‮xcod.exe" hiện như "baitapexe.docx"), dùng để giả mạo
     * đuôi tệp. Giữ U+200D (ZWJ) vì emoji và một số chữ viết cần nó (system test 2026-12-12, TC-SEC-058).
     */
    private static boolean isBidiControl(int cp) {
        return (cp >= 0x202A && cp <= 0x202E) || (cp >= 0x2066 && cp <= 0x2069)
                || cp == 0x200E || cp == 0x200F || cp == 0x061C;
    }
}
