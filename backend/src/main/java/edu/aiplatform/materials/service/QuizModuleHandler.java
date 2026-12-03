package edu.aiplatform.materials.service;

import edu.aiplatform.materials.model.MaterialModule;
import edu.aiplatform.materials.repository.IMaterialModuleRepository;
import edu.aiplatform.quizzes.contract.IQuizLifecycleListener;
import java.util.UUID;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Cài {@link IQuizLifecycleListener} của U10 cho U13, trong cùng transaction: version mới vào cùng module và vị trí với
 * Quiz nguồn; Quiz nháp bị xóa thì gỡ khỏi module, vì {@code material_module_quizzes.quiz_id} tham chiếu {@code quizzes} không cascade.
 */
@Component
public class QuizModuleHandler implements IQuizLifecycleListener {

    private final IMaterialModuleRepository materialModuleRepository;

    QuizModuleHandler(IMaterialModuleRepository materialModuleRepository) {
        this.materialModuleRepository = materialModuleRepository;
    }

    @Override
    public void onRetired(UUID quizId) {
        // Quiz lưu trữ vẫn nằm trong module (người soạn mở lại được).
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void onVersionCreated(UUID sourceQuizId, UUID newQuizId) {
        materialModuleRepository.findQuizLink(sourceQuizId).ifPresent(link ->
                materialModuleRepository.linkQuiz(
                        new MaterialModule.QuizLink(link.moduleId(), newQuizId, link.orderNo())));
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void onDeleting(UUID quizId) {
        materialModuleRepository.unlinkQuiz(quizId);
    }
}
