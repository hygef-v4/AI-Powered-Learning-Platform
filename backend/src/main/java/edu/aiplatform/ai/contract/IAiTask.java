package edu.aiplatform.ai.contract;

import edu.aiplatform.identity.contract.Actor;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** Gửi task AI theo nguồn người dùng chọn, giữ chỗ quota, chạy nền, trả trạng thái. Dùng bởi U07, U08, U09, U10. */
public interface IAiTask {

    AiTaskView submit(AiTaskRequest request);

    /**
     * Gửi một mục của lô (chấm AI hàng loạt): vượt giới hạn 3 task đang chờ/chạy thì vẫn xếp hàng, worker chạy dần
     * thay vì báo lỗi {@code AI_TOO_MANY_TASKS}. Mục của lô không tính vào giới hạn 3 của yêu cầu đơn lẻ.
     */
    default AiTaskView submitBatchItem(AiTaskRequest request) {
        return submit(request);
    }

    /**
     * Kiểm nguồn người dùng chọn dùng được chưa (quyền, khóa API cá nhân, API trường) trước khi unit gọi tạo bản ghi
     * của mình; chưa dùng được thì ném cùng lỗi như {@link #submit}.
     */
    void requireSource(Actor actor, AiSource source, AiProvider provider);

    /**
     * Nguồn cho một lượt khi bên gọi không chỉ định; {@code only} khác rỗng thì chỉ xét phạm vi đó. Người gọi đã chọn
     * nguồn mặc định (FB-U06-01) thì chỉ trả nguồn đó, rỗng khi prompt có ảnh mà nguồn đó không đọc được ảnh. Chọn Tự
     * động (yêu cầu 2026-11-05) thì theo thứ tự thử: API chung trước nếu người gọi được dùng, API
     * trường đang bật và hạn mức còn lại đủ cho ước tính token của chính lượt này; sau đó API cá nhân đã lưu khóa.
     * Rỗng khi không còn nguồn nào dùng được.
     */
    default List<AiSourceChoice> sourceOrder(Actor actor, AiSource only, AiPrompt prompt, int maxOutputTokens) {
        return List.of();
    }

    Optional<AiTaskView> loadTask(UUID taskId);

    void cancel(Actor actor, UUID taskId);
}
