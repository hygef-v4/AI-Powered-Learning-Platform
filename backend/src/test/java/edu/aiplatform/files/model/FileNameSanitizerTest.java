package edu.aiplatform.files.model;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class FileNameSanitizerTest {

    @Test
    void stripsPathAndControlCharacters() {
        assertThat(FileNameSanitizer.sanitize("C:\\fake\\..\\bai\u0000 tap.pdf")).isEqualTo("bai tap.pdf");
        assertThat(FileNameSanitizer.sanitize("/etc/passwd")).isEqualTo("passwd");
    }

    /** TC-SEC-058: ký tự đổi hướng không được giả mạo đuôi tệp; emoji ghép bằng ZWJ vẫn giữ nguyên. */
    @Test
    void stripsBidirectionalControlsButKeepsJoiners() {
        assertThat(FileNameSanitizer.sanitize("baitap‮xcod.exe")).isEqualTo("baitapxcod.exe");
        assertThat(FileNameSanitizer.sanitize("⁧a‫b‬‏c⁩؜.pdf")).isEqualTo("abc.pdf");
        String family = "gia dinh 👨‍👩‍👧.png";
        assertThat(FileNameSanitizer.sanitize(family)).isEqualTo(family);
        assertThat(FileNameSanitizer.sanitize("‮‭")).isEqualTo("tep");
    }

    @Test
    void fallsBackWhenNothingLeft() {
        assertThat(FileNameSanitizer.sanitize(null)).isEqualTo("tep");
        assertThat(FileNameSanitizer.sanitize("dir/..")).isEqualTo("tep");
        assertThat(FileNameSanitizer.sanitize("  \t ")).isEqualTo("tep");
    }

    @Test
    void cutsTo255Characters() {
        assertThat(FileNameSanitizer.sanitize("a".repeat(300) + ".pdf")).hasSize(255);
    }
}
