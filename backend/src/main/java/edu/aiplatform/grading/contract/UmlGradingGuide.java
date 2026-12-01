package edu.aiplatform.grading.contract;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;

/**
 * Quy chuẩn ký pháp sơ đồ SWR302/SWD392, nạp một lần từ classpath. Prompt chấm điểm
 * và góp ý luyện tập dùng chung để hai nơi đánh giá ký pháp như nhau.
 */
public final class UmlGradingGuide {

    public static final String TEXT = loadGuide();

    private UmlGradingGuide() {
    }

    private static String loadGuide() {
        try (InputStream in = UmlGradingGuide.class.getResourceAsStream("/grading/uml-grading-guide.md")) {
            if (in == null) {
                throw new IllegalStateException("Missing classpath resource grading/uml-grading-guide.md");
            }
            return extractPromptText(new String(in.readAllBytes(), StandardCharsets.UTF_8));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /**
     * Ảnh minh họa và chú thích HTML chỉ dành cho người đọc file md; prompt chỉ nhận chữ. Dòng chỉ có ảnh hoặc chú
     * thích (kể cả thụt lề) bị bỏ cả dòng; chú thích nằm cuối dòng chữ chỉ bỏ phần chú thích, giữ xuống dòng.
     */
    public static String extractPromptText(String markdown) {
        return markdown
                .replaceAll("(?m)^[ \\t]*!\\[[^\\]]*\\]\\([^)]*\\)[ \\t]*\\R?", "")
                .replaceAll("(?m)^[ \\t]*<!--(?s:.*?)-->[ \\t]*\\R?", "")
                .replaceAll("(?s)[ \\t]*<!--.*?-->", "")
                .replaceAll("\\R{3,}", "\n\n").strip();
    }
}
