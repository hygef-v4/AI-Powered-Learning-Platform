package edu.aiplatform.materials.service;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import edu.aiplatform.materials.model.MaterialModule;
import edu.aiplatform.materials.repository.IMaterialModuleRepository;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class QuizModuleHandlerTest {

    private final IMaterialModuleRepository materialModuleRepository = mock(IMaterialModuleRepository.class);
    private final QuizModuleHandler quizModuleHandler = new QuizModuleHandler(materialModuleRepository);
    private final UUID moduleId = UUID.randomUUID();
    private final UUID sourceQuizId = UUID.randomUUID();
    private final UUID newQuizId = UUID.randomUUID();

    @Test
    void newVersionJoinsTheModuleOfItsSourceAtTheSamePosition() {
        when(materialModuleRepository.findQuizLink(sourceQuizId))
                .thenReturn(Optional.of(new MaterialModule.QuizLink(moduleId, sourceQuizId, 3)));

        quizModuleHandler.onVersionCreated(sourceQuizId, newQuizId);

        verify(materialModuleRepository).linkQuiz(new MaterialModule.QuizLink(moduleId, newQuizId, 3));
    }

    @Test
    void newVersionOfAQuizOutsideModulesIsNotLinked() {
        when(materialModuleRepository.findQuizLink(sourceQuizId)).thenReturn(Optional.empty());

        quizModuleHandler.onVersionCreated(sourceQuizId, newQuizId);

        verify(materialModuleRepository, never()).linkQuiz(any());
    }
}
