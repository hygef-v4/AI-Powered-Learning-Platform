package edu.aiplatform.files.service;

import static org.assertj.core.api.Assertions.assertThat;

import edu.aiplatform.files.model.FileType;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class ContentInspectorTest {

    @TempDir
    Path dir;

    final ContentInspector inspector = new ContentInspector();

    @Test
    void detectsRealXlsxFromPackageContentDespiteMisleadingExtension() throws Exception {
        try (var workbook = new org.apache.poi.xssf.usermodel.XSSFWorkbook();
                var output = new java.io.ByteArrayOutputStream()) {
            workbook.createSheet("Evidence").createRow(0).createCell(0).setCellValue("Workbook source");
            workbook.write(output);
            assertThat(inspector.detect(write("renamed.pdf", output.toByteArray()), "renamed.pdf"))
                    .contains(FileType.XLSX);
        }
    }

    @Test
    void macroEnabledWorkbookCannotEnterFixedMaterialWhitelistByRenamingToXlsx() throws Exception {
        try (var workbook = new org.apache.poi.xssf.usermodel.XSSFWorkbook();
                var output = new java.io.ByteArrayOutputStream()) {
            workbook.setWorkbookType(org.apache.poi.xssf.usermodel.XSSFWorkbookType.XLSM);
            workbook.createSheet("Evidence").createRow(0).createCell(0).setCellValue("Macro-enabled package");
            workbook.write(output);
            assertThat(inspector.detect(write("renamed.xlsx", output.toByteArray()), "renamed.xlsx"))
                    .isEmpty();
        }
    }

    @Test
    void detectsByContentNotByExtension() throws Exception {
        assertThat(inspector.detect(write("anh.pdf", TestFiles.PNG), "anh.pdf")).contains(FileType.PNG);
        assertThat(inspector.detect(write("de.pdf", TestFiles.PDF), "de.pdf")).contains(FileType.PDF);
        assertThat(inspector.detect(write("so-do.svg", TestFiles.SVG), "so-do.svg")).contains(FileType.SVG);
        assertThat(inspector.detect(write("bai.docx", TestFiles.docx()), "bai.docx")).contains(FileType.DOCX);
    }

    @Test
    void detectsWebpByItsRiffSignature() throws Exception {
        byte[] webp = {'R', 'I', 'F', 'F', 0x1A, 0, 0, 0, 'W', 'E', 'B', 'P', 'V', 'P', '8', 'L', 0x0D, 0, 0, 0, 0x2F,
                0, 0, 0, 0x10, 0x07, 0x10, 0x11, 0x11, (byte) 0x88, (byte) 0x88, (byte) 0xFE, 0x07, 0};

        assertThat(inspector.detect(write("de.png", webp), "de.png")).contains(FileType.WEBP);
    }

    @Test
    void textRenamedAsPdfIsRecognizedByItsActualContent() throws Exception {
        assertThat(inspector.detect(write("gia.pdf", TestFiles.TEXT), "gia.pdf")).contains(FileType.TXT);
    }

    @Test
    void detectsPlainTextForAssignmentSources() throws Exception {
        assertThat(inspector.detect(write("exam.txt", "Exam context and requirements".getBytes()), "exam.txt"))
                .contains(FileType.TXT);
    }

    @Test
    void acceptsIntactFilesAndRejectsBrokenStructure() throws Exception {
        assertThat(inspector.isIntact(write("ok.png", TestFiles.PNG), FileType.PNG)).isTrue();
        assertThat(inspector.isIntact(write("ok.pdf", TestFiles.PDF), FileType.PDF)).isTrue();
        assertThat(inspector.isIntact(write("ok.docx", TestFiles.docx()), FileType.DOCX)).isTrue();
        assertThat(inspector.isIntact(write("ok.svg", TestFiles.SVG), FileType.SVG)).isTrue();

        byte[] cutPng = java.util.Arrays.copyOf(TestFiles.PNG, TestFiles.PNG.length - 12);
        assertThat(inspector.isIntact(write("cut.png", cutPng), FileType.PNG)).isFalse();
        byte[] brokenPdf = "%PDF-1.7\ngarbage".getBytes(java.nio.charset.StandardCharsets.US_ASCII);
        assertThat(inspector.isIntact(write("broken.pdf", brokenPdf), FileType.PDF)).isFalse();
        assertThat(inspector.isIntact(write("fake.docx", TestFiles.TEXT), FileType.DOCX)).isFalse();
        byte[] cutWebp = {'R', 'I', 'F', 'F', 0x1A, 0, 0, 0, 'W', 'E', 'B', 'P'};
        assertThat(inspector.isIntact(write("cut.webp", cutWebp), FileType.WEBP)).isFalse();
    }

    @Test
    void checksGifWebpEncryptedPdfAndTruncatedOfficeZip() throws Exception {
        byte[] gif = {'G', 'I', 'F', '8', '9', 'a', 1, 0, 1, 0, 0, 0, 0, ',', 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 'D', 1, 0, 0x3B};
        assertThat(inspector.isIntact(write("ok.gif", gif), FileType.GIF)).isTrue();
        assertThat(inspector.isIntact(write("cut.gif", java.util.Arrays.copyOf(gif, gif.length - 1)), FileType.GIF)).isFalse();

        byte[] webp = {'R', 'I', 'F', 'F', 0x1A, 0, 0, 0, 'W', 'E', 'B', 'P', 'V', 'P', '8', 'L', 0x0D, 0, 0, 0, 0x2F,
                0, 0, 0, 0x10, 0x07, 0x10, 0x11, 0x11, (byte) 0x88, (byte) 0x88, (byte) 0xFE, 0x07, 0};
        assertThat(inspector.isIntact(write("ok.webp", webp), FileType.WEBP)).isTrue();
        byte[] emptyRiff = {'R', 'I', 'F', 'F', 4, 0, 0, 0, 'W', 'E', 'B', 'P'};
        assertThat(inspector.isIntact(write("empty.webp", emptyRiff), FileType.WEBP)).isFalse();

        assertThat(inspector.isIntact(write("locked.pdf", encryptedPdf()), FileType.PDF)).isTrue();

        byte[] docx = TestFiles.docx();
        assertThat(inspector.isIntact(write("cut.docx", java.util.Arrays.copyOf(docx, 10)), FileType.DOCX)).isFalse();
        assertThat(inspector.isIntact(write("half.docx", java.util.Arrays.copyOf(docx, docx.length / 2)), FileType.DOCX))
                .isFalse();
    }

    private static byte[] encryptedPdf() throws Exception {
        try (var document = new org.apache.pdfbox.pdmodel.PDDocument(); var bytes = new java.io.ByteArrayOutputStream()) {
            document.addPage(new org.apache.pdfbox.pdmodel.PDPage());
            var policy = new org.apache.pdfbox.pdmodel.encryption.StandardProtectionPolicy("owner", "user",
                    new org.apache.pdfbox.pdmodel.encryption.AccessPermission());
            document.protect(policy);
            document.save(bytes);
            return bytes.toByteArray();
        }
    }

    private Path write(String name, byte[] content) throws Exception {
        return Files.write(dir.resolve(name), content);
    }
}
