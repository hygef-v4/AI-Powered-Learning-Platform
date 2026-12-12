package edu.aiplatform.shared.testsupport;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import org.apache.poi.hssf.usermodel.HSSFWorkbook;
import org.apache.poi.openxml4j.opc.OPCPackage;
import org.apache.poi.poifs.crypt.EncryptionInfo;
import org.apache.poi.poifs.crypt.EncryptionMode;
import org.apache.poi.poifs.filesystem.POIFSFileSystem;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

/** Tệp bảng tính dùng trong test nhập: xlsx thường, xlsx có mật khẩu (vỏ OLE2) và .xls cũ. */
public final class SpreadsheetFiles {

    private SpreadsheetFiles() {
    }

    public static byte[] createWorkbook(String... header) throws IOException {
        try (var workbook = new XSSFWorkbook(); var output = new ByteArrayOutputStream()) {
            var row = workbook.createSheet("Sheet1").createRow(0);
            for (int i = 0; i < header.length; i++) {
                row.createCell(i).setCellValue(header[i]);
            }
            workbook.write(output);
            return output.toByteArray();
        }
    }

    /** Giống Excel "Encrypt with Password": gói xlsx được mã hóa và đặt trong vỏ OLE2. */
    public static byte[] createEncryptedWorkbook(String... header) throws Exception {
        byte[] plain = createWorkbook(header);
        try (var container = new POIFSFileSystem(); var output = new ByteArrayOutputStream()) {
            var encryptor = new EncryptionInfo(EncryptionMode.agile).getEncryptor();
            encryptor.confirmPassword("test-password");
            try (var pkg = OPCPackage.open(new ByteArrayInputStream(plain));
                 OutputStream encrypted = encryptor.getDataStream(container)) {
                pkg.save(encrypted);
            }
            container.writeFilesystem(output);
            return output.toByteArray();
        }
    }

    public static byte[] createLegacyWorkbook(String... header) throws IOException {
        try (var workbook = new HSSFWorkbook(); var output = new ByteArrayOutputStream()) {
            var row = workbook.createSheet("Sheet1").createRow(0);
            for (int i = 0; i < header.length; i++) {
                row.createCell(i).setCellValue(header[i]);
            }
            workbook.write(output);
            return output.toByteArray();
        }
    }
}
