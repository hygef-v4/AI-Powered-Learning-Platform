package edu.aiplatform.shared.content;

import static edu.aiplatform.shared.content.SpreadsheetSignature.detectSpreadsheetKind;
import static org.assertj.core.api.Assertions.assertThat;

import edu.aiplatform.shared.content.SpreadsheetSignature.SpreadsheetKind;
import edu.aiplatform.shared.testsupport.SpreadsheetFiles;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class SpreadsheetSignatureTest {

    @Test
    void recognisesXlsxPasswordProtectedXlsxAndLegacyXls() throws Exception {
        assertThat(detectSpreadsheetKind(SpreadsheetFiles.createWorkbook("email"))).isEqualTo(SpreadsheetKind.ZIP);
        assertThat(detectSpreadsheetKind(SpreadsheetFiles.createEncryptedWorkbook("email")))
                .isEqualTo(SpreadsheetKind.ENCRYPTED_XLSX);
        assertThat(detectSpreadsheetKind(SpreadsheetFiles.createLegacyWorkbook("email")))
                .isEqualTo(SpreadsheetKind.LEGACY_XLS);
    }

    @Test
    void treatsTextAndShortOrBrokenFilesAsOther() {
        assertThat(detectSpreadsheetKind("email,name\n".getBytes(StandardCharsets.UTF_8)))
                .isEqualTo(SpreadsheetKind.OTHER);
        assertThat(detectSpreadsheetKind(new byte[] {'P'})).isEqualTo(SpreadsheetKind.OTHER);
        assertThat(detectSpreadsheetKind(new byte[0])).isEqualTo(SpreadsheetKind.OTHER);
        assertThat(detectSpreadsheetKind(null)).isEqualTo(SpreadsheetKind.OTHER);
        byte[] brokenOle2 = {(byte) 0xD0, (byte) 0xCF, 0x11, (byte) 0xE0, (byte) 0xA1, (byte) 0xB1, 0x1A,
            (byte) 0xE1, 0, 0};
        assertThat(detectSpreadsheetKind(brokenOle2)).isEqualTo(SpreadsheetKind.LEGACY_XLS);
    }
}
