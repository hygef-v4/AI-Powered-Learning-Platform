package edu.aiplatform.materials.service;

import edu.aiplatform.jobs.contract.*;
import edu.aiplatform.materials.model.*;
import edu.aiplatform.materials.repository.*;
import edu.aiplatform.materials.integration.MaterialTextExtractor;
import java.time.*;
import java.util.*;
import org.springframework.stereotype.Component;

@Component
public class MaterialTextExtractJobHandler implements IJobHandler, IPendingSweeper {
    private final IMaterialRepository materialRepository;
    private final MaterialTextExtractor materialTextExtractor;

    public MaterialTextExtractJobHandler(
            IMaterialRepository materialRepository, MaterialTextExtractor materialTextExtractor) {
        this.materialRepository = materialRepository;
        this.materialTextExtractor = materialTextExtractor;
    }

    @Override
    public String jobType() {
        return JobTypes.MATERIAL_TEXT_EXTRACT;
    }

    @Override
    public JobQueue queue() {
        return JobQueue.TRIGGERED;
    }

    @Override
    public Duration timeout() {
        return Duration.ofSeconds(130);
    }

    @Override
    public void handle(JobMessage message) {
        UUID id = readMaterialId(message);
        int number = readVersionNo(message);
        var material = materialRepository.findMaterial(id);
        var version = materialRepository.findVersion(id, number);
        // Job có thể chạy lại hoặc đến muộn: bỏ qua nếu đã có phiên bản mới hơn hoặc phiên bản này
        // đã xử lý xong, để không ghi đè kết quả.
        if (material.isEmpty()
                || version.isEmpty()
                || material.get().currentVersionNo() != number
                || version.get().textStatus() != MaterialVersion.TextStatus.PENDING) return;
        MaterialTextExtractor.Result result;
        try {
            result = materialTextExtractor.extractText(version.get().fileId());
        } catch (RuntimeException e) {
            throw new RetryableJobException("Material extraction temporarily unavailable");
        }
        String text = result.text().substring(0, Math.min(1_000_000, result.text().length()));
        // Trung bình dưới 50 ký tự mỗi trang coi như không có lớp chữ (thường là PDF scan, vì OCR
        // bị tắt): lưu NO_TEXT để AI không nhận nguồn gần như rỗng.
        boolean hasText = (double) text.strip().length() / Math.max(1, result.pages()) >= 50;
        materialRepository.completeText(
                id,
                number,
                hasText ? MaterialVersion.TextStatus.EXTRACTED : MaterialVersion.TextStatus.NO_TEXT,
                hasText ? text : null);
    }

    /** Gọi khi job đã hết số lần thử lại: đánh FAILED để FE ngừng hiện "đang xử lý". */
    @Override
    public void onFailed(JobMessage message, String ignoredError) {
        materialRepository.completeText(
                readMaterialId(
                        message), readVersionNo(message), MaterialVersion.TextStatus.FAILED, null);
    }

    /** Tìm phiên bản PENDING quá lâu (job bị mất, worker tắt giữa chừng) để U03 enqueue lại. */
    @Override
    public List<PendingJob> findStalePending(Instant olderThan) {
        return materialRepository.listStalePendingVersions(olderThan).stream()
                .map(
                        v ->
                                new PendingJob(
                                        "material:" + v.materialId() + ":" + v.versionNo(),
                                        Map.of(
                                                "materialId",
                                                v.materialId().toString(),
                                                "versionNo",
                                                v.versionNo())))
                .toList();
    }

    private UUID readMaterialId(JobMessage message) {
        return UUID.fromString(Objects.toString(message.payload().get("materialId")));
    }

    private int readVersionNo(JobMessage message) {
        return Integer.parseInt(Objects.toString(message.payload().get("versionNo")));
    }
}
