package edu.aiplatform.shared.content;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import org.apache.poi.poifs.filesystem.POIFSFileSystem;

/**
 * Nhận dạng tệp bảng tính theo chữ ký đầu tệp, trước khi đọc nội dung.
 * Excel lưu .xlsx có mật khẩu và .xls cũ trong vỏ OLE2, nên chúng không phải ZIP và không được đọc như CSV.
 */
public final class SpreadsheetSignature {

    /** Loại tệp theo chữ ký: ZIP (xlsx), xlsx có mật khẩu, .xls cũ, hoặc tệp khác (CSV, văn bản...). */
    public enum SpreadsheetKind { ZIP, ENCRYPTED_XLSX, LEGACY_XLS, OTHER }

    private static final byte[] OLE2_HEADER = {
        (byte) 0xD0, (byte) 0xCF, 0x11, (byte) 0xE0, (byte) 0xA1, (byte) 0xB1, 0x1A, (byte) 0xE1
    };

    private SpreadsheetSignature() {
    }

    public static SpreadsheetKind detectSpreadsheetKind(byte[] file) {
        if (file == null) {
            return SpreadsheetKind.OTHER;
        }
        if (file.length >= 4 && file[0] == 'P' && file[1] == 'K') {
            return SpreadsheetKind.ZIP;
        }
        if (!hasOle2Header(file)) {
            return SpreadsheetKind.OTHER;
        }
        try (var container = new POIFSFileSystem(new ByteArrayInputStream(file))) {
            var root = container.getRoot();
            return root.hasEntry("EncryptionInfo") || root.hasEntry("EncryptedPackage")
                    ? SpreadsheetKind.ENCRYPTED_XLSX : SpreadsheetKind.LEGACY_XLS;
        } catch (IOException | RuntimeException unreadable) {
            // Vỏ OLE2 hỏng: không phải xlsx; báo như tệp Excel cũ để người dùng lưu lại dạng .xlsx.
            return SpreadsheetKind.LEGACY_XLS;
        }
    }

    private static boolean hasOle2Header(byte[] file) {
        if (file.length < OLE2_HEADER.length) {
            return false;
        }
        for (int i = 0; i < OLE2_HEADER.length; i++) {
            if (file[i] != OLE2_HEADER[i]) {
                return false;
            }
        }
        return true;
    }
}
