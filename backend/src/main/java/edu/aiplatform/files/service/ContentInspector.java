package edu.aiplatform.files.service;

import edu.aiplatform.files.model.FileType;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.channels.FileChannel;
import java.util.Arrays;
import java.util.Optional;
import java.util.zip.ZipFile;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.io.IOUtils;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.encryption.InvalidPasswordException;
import org.apache.tika.Tika;
import org.springframework.stereotype.Component;

/**
 * Nhận dạng loại tệp bằng magic bytes (Tika, P3). Tên tệp chỉ dùng để phân biệt các loại Office cùng nền ZIP;
 * tệp đổi đuôi (ví dụ ảnh PNG đặt tên .pdf) vẫn nhận ra đúng là PNG.
 */
@Component
public class ContentInspector {

    private final Tika tika = new Tika();

    public Optional<FileType> detect(Path file, String originalFileName) {
        try (InputStream in = Files.newInputStream(file)) {
            String mediaType = tika.detect(in, originalFileName);
            return FileType.findByMediaType(mediaType);
        } catch (IOException e) {
            return Optional.empty();
        }
    }

    private static final byte[] PNG_IEND = {0, 0, 0, 0, 'I', 'E', 'N', 'D', (byte) 0xAE, 0x42, 0x60, (byte) 0x82};

    /**
     * Kiểm cấu trúc sau khi đã biết loại (W4-04): PDF mở được, gói Office là ZIP có {@code [Content_Types].xml},
     * PNG/GIF/WebP không bị cắt cụt. Không giải mã ảnh để tránh tốn bộ nhớ với ảnh lớn.
     * shortcut: JPEG cắt cụt vẫn nhận vì trình duyệt hiện được một phần; cần thì giải mã thử bằng ImageIO.
     */
    public boolean isIntact(Path file, FileType type) {
        try {
            return switch (type) {
                case PDF -> isReadablePdf(file);
                case DOCX, PPTX, XLSX -> hasOfficeManifest(file);
                case PNG -> Arrays.equals(readTail(file, PNG_IEND.length), PNG_IEND);
                case GIF -> Arrays.equals(readTail(file, 1), new byte[] {0x3B});
                case WEBP -> hasCompleteRiff(file);
                default -> true;
            };
        } catch (IOException | RuntimeException e) {
            return false;
        }
    }

    private static boolean isReadablePdf(Path file) throws IOException {
        try (PDDocument ignored = Loader.loadPDF(file.toFile(), IOUtils.createTempFileOnlyStreamCache())) {
            return true;
        } catch (InvalidPasswordException encrypted) {
            return true; // PDF có mật khẩu vẫn là tệp nguyên vẹn, giữ hành vi nhận như trước.
        }
    }

    private static boolean hasOfficeManifest(Path file) throws IOException {
        try (ZipFile zip = new ZipFile(file.toFile())) {
            return zip.getEntry("[Content_Types].xml") != null;
        }
    }

    private static boolean hasCompleteRiff(Path file) throws IOException {
        try (FileChannel channel = FileChannel.open(file)) {
            ByteBuffer header = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN);
            if (channel.read(header, 0) < 8) {
                return false;
            }
            long riffSize = Integer.toUnsignedLong(header.getInt(4));
            // Tối thiểu nhãn "WEBP" và một chunk header (8 byte) mới là ảnh có nội dung.
            return riffSize >= 12 && channel.size() >= riffSize + 8;
        }
    }

    private static byte[] readTail(Path file, int length) throws IOException {
        try (FileChannel channel = FileChannel.open(file)) {
            if (channel.size() < length) {
                return new byte[0];
            }
            ByteBuffer tail = ByteBuffer.allocate(length);
            channel.read(tail, channel.size() - length);
            return tail.array();
        }
    }
}
