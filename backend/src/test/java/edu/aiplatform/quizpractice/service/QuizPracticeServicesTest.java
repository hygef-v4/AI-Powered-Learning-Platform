package edu.aiplatform.quizpractice.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import edu.aiplatform.academics.contract.ClassRef;
import edu.aiplatform.academics.contract.ClassStatus;
import edu.aiplatform.academics.contract.IClassAccess;
import edu.aiplatform.assignmentwork.contract.ActivityEventInput;
import edu.aiplatform.assignmentwork.contract.ActivityInterval;
import edu.aiplatform.assignmentwork.contract.ActivityPolicyState;
import edu.aiplatform.assignmentwork.contract.ActivitySummary;
import edu.aiplatform.assignmentwork.contract.IntervalCertainty;
import edu.aiplatform.quizpractice.model.ActivityOutcome;
import edu.aiplatform.quizpractice.model.PenaltyDecision;
import edu.aiplatform.quizzes.contract.LeavePenalty;
import edu.aiplatform.assignmentwork.contract.ActivityKind;
import edu.aiplatform.assignmentwork.contract.IActivityQuery;
import edu.aiplatform.assignmentwork.contract.IActivityWrite;
import edu.aiplatform.identity.contract.AccountContact;
import edu.aiplatform.identity.contract.AccountStatus;
import edu.aiplatform.identity.contract.Actions;
import edu.aiplatform.identity.contract.Actor;
import edu.aiplatform.identity.contract.AuthorizationDecision;
import edu.aiplatform.identity.contract.IAccountLookup;
import edu.aiplatform.identity.contract.IAuthorization;
import edu.aiplatform.identity.contract.Role;
import edu.aiplatform.quizpractice.model.AttemptStatus;
import edu.aiplatform.quizpractice.repository.IQuizAttemptRepository;
import edu.aiplatform.quizpractice.model.QuizAttempt;
import edu.aiplatform.quizpractice.model.SubmitMode;
import edu.aiplatform.quizzes.contract.AnswerKey;
import edu.aiplatform.quizzes.contract.AnswerReview;
import edu.aiplatform.quizzes.contract.IQuizQuery;
import edu.aiplatform.quizzes.contract.IQuizScoring;
import edu.aiplatform.quizzes.contract.QuestionScore;
import edu.aiplatform.quizzes.contract.QuestionType;
import edu.aiplatform.quizzes.contract.QuizAnswer;
import edu.aiplatform.quizzes.contract.QuizOptionView;
import edu.aiplatform.quizzes.contract.QuizQuestionView;
import edu.aiplatform.quizzes.contract.QuizScope;
import edu.aiplatform.quizzes.contract.QuizScore;
import edu.aiplatform.quizzes.contract.QuizSettings;
import edu.aiplatform.quizzes.contract.QuizStatus;
import edu.aiplatform.quizzes.contract.QuizStudentView;
import edu.aiplatform.quizzes.contract.QuizView;
import edu.aiplatform.shared.error.ApiException;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.support.TransactionOperations;

/** UC 49–52 và phần giảng viên trên repository giả trong bộ nhớ (BR-U11-01…31, 40, 41). */
class QuizPracticeServicesTest {

    private final UUID subject = UUID.randomUUID();
    private final UUID classA = UUID.randomUUID();
    private final UUID classB = UUID.randomUUID();
    private final UUID quizId = UUID.randomUUID();
    private final UUID q1 = UUID.randomUUID();
    private final UUID q2 = UUID.randomUUID();
    private final Actor student = new Actor(UUID.randomUUID(), Role.STUDENT);
    private final Actor other = new Actor(UUID.randomUUID(), Role.STUDENT);
    private final Actor teacher = new Actor(UUID.randomUUID(), Role.TEACHER);
    private final MutableClock clock = new MutableClock(Instant.parse("2026-10-20T08:00:00Z"));
    private final InMemoryAttempts store = new InMemoryAttempts();
    private final IQuizQuery quizzes = mock(IQuizQuery.class);
    private final IQuizScoring scoring = mock(IQuizScoring.class);
    private final IClassAccess classes = mock(IClassAccess.class);
    private final IActivityWrite activityWrite = mock(IActivityWrite.class);
    private final IActivityQuery activityQuery = mock(IActivityQuery.class);
    private QuizSettings settings = new QuizSettings(false, false, 10, 2, true, true);
    private QuizScope quizScope = QuizScope.CLASS;
    private QuizStatus quizStatus = QuizStatus.OPEN;
    private boolean monitoring;
    private boolean practiceAllowed = true;
    private QuizAttemptService attemptsService;
    private QuizPracticeQueryService queries;
    private TeacherQuizAttemptService teacherService;
    private PracticeSupport support;
    private QuizAutoSubmitScanner scanner;
    private QuizRetiredHandler retired;
    private QuizActivityService activity;
    private IAccountLookup lookups;

    @BeforeEach
    void setup() {
        IAuthorization authorization = (actor, action, ref) -> {
            boolean allowed = Actions.QUIZ_PRACTICE.equals(action)
                    ? practiceAllowed && (actor.equals(student) || actor.equals(other))
                            && (classA.equals(ref.id()) || classB.equals(ref.id()))
                    : actor.equals(teacher) && classA.equals(ref.id());
            return allowed ? AuthorizationDecision.allow() : AuthorizationDecision.deny("OUT_OF_SCOPE");
        };
        when(classes.getClassRef(classA)).thenReturn(Optional.of(classRef(classA, ClassStatus.OPEN)));
        when(classes.getClassRef(classB)).thenReturn(Optional.of(classRef(classB, ClassStatus.OPEN)));
        when(classes.listOpenClassesOf(student.accountId())).thenReturn(List.of(classRef(classA, ClassStatus.OPEN)));
        when(classes.listActiveStudents(classA)).thenReturn(List.of(student.accountId(), other.accountId()));
        when(quizzes.loadQuiz(quizId)).thenAnswer(call -> Optional.of(quiz()));
        when(quizzes.getStudentView(quizId)).thenAnswer(call -> Optional.of(new QuizStudentView(quiz(), "Đọc kỹ", List.of(
                question(q1, QuestionType.MCQ_SINGLE), question(q2, QuestionType.MCQ_MULTI)))));
        when(quizzes.listForClass(classA)).thenAnswer(call -> quizStatus == QuizStatus.OPEN ? List.of(quiz()) : List.of());
        when(scoring.score(eq(quizId), anyList())).thenAnswer(call -> score(call.getArgument(1)));
        when(scoring.answerReview(quizId)).thenReturn(new AnswerReview(quizId, List.of(
                new AnswerKey(q1, Set.of("1"), "Vì A"), new AnswerKey(q2, Set.of("1", "2"), "Vì A và B"))));
        IAccountLookup accounts = mock(IAccountLookup.class);
        when(accounts.getContact(any())).thenAnswer(call -> Optional.of(new AccountContact(call.getArgument(0),
                "sv@fpt.edu.vn", "Sinh viên", Role.STUDENT, AccountStatus.ACTIVE)));
        when(accounts.getContacts(any())).thenAnswer(call -> {
            Map<UUID, AccountContact> contacts = new LinkedHashMap<>();
            for (UUID id : call.<Collection<UUID>>getArgument(0)) {
                contacts.put(id, new AccountContact(id, "sv@fpt.edu.vn", "Sinh viên", Role.STUDENT, AccountStatus.ACTIVE));
            }
            return contacts;
        });
        lookups = accounts;

        PracticeAccess access = new PracticeAccess(authorization);
        support = new PracticeSupport(store, quizzes, scoring, classes, access,
                new AttemptActivityAssessor(activityQuery), clock);
        attemptsService = new QuizAttemptService(store, support, access, clock);
        queries = new QuizPracticeQueryService(store, quizzes, classes, support, access);
        teacherService = new TeacherQuizAttemptService(store, classes, accounts, activityQuery, support, access, clock);
        scanner = new QuizAutoSubmitScanner(store, classes, support, TransactionOperations.withoutTransaction());
        retired = new QuizRetiredHandler(store, support);
        activity = new QuizActivityService(activityWrite, support, clock);
    }

    private ClassRef classRef(UUID id, ClassStatus status) {
        return new ClassRef(id, subject, "SE1801", "Lớp SE1801", status, teacher.accountId(), false);
    }

    private QuizView quiz() {
        return new QuizView(quizId, quizScope, quizScope == QuizScope.CLASS ? classA : null, subject, 1, "Luyện tập",
                quizStatus, settings, monitoring, monitoring ? "Ghi lại khi rời trang" : null, new BigDecimal("3"));
    }

    private static QuizQuestionView question(UUID id, QuestionType type) {
        return new QuizQuestionView(id, type, "Câu " + type, List.of(new QuizOptionView("1", "A"), new QuizOptionView("2", "B"),
                new QuizOptionView("3", "C")), type == QuestionType.MCQ_SINGLE ? BigDecimal.ONE : new BigDecimal("2"));
    }

    /** Chấm giả đúng như U10: đúng đủ tập đáp án mới có điểm. */
    private QuizScore score(List<QuizAnswer> answers) {
        Map<UUID, Set<String>> selected = new HashMap<>();
        answers.forEach(a -> selected.put(a.questionId(), a.selectedOptionIds()));
        boolean ok1 = Set.of("1").equals(selected.get(q1));
        boolean ok2 = Set.of("1", "2").equals(selected.get(q2));
        BigDecimal total = (ok1 ? BigDecimal.ONE : BigDecimal.ZERO).add(ok2 ? new BigDecimal("2") : BigDecimal.ZERO);
        return new QuizScore(List.of(new QuestionScore(q1, ok1, ok1 ? BigDecimal.ONE : BigDecimal.ZERO, BigDecimal.ONE),
                new QuestionScore(q2, ok2, ok2 ? new BigDecimal("2") : BigDecimal.ZERO, new BigDecimal("2"))), total,
                new BigDecimal("3"));
    }

    private static ApiException api(Runnable call) {
        try {
            call.run();
        } catch (ApiException failure) {
            return failure;
        }
        throw new AssertionError("Không ném ApiException");
    }

    @Test
    void startingCreatesOneAttemptAndReopensTheOneInProgress() {
        var first = attemptsService.start(student, quizId, classA);
        assertThat(first.attemptNo()).isEqualTo(1);
        assertThat(first.deadlineAt()).isEqualTo(clock.instant().plus(Duration.ofMinutes(10)));
        assertThat(first.questions()).extracting(q -> q.questionId()).containsExactly(q1, q2);
        assertThat(first.toString()).doesNotContain("Vì A");

        var again = attemptsService.start(student, quizId, classA);
        assertThat(again.attemptId()).isEqualTo(first.attemptId());
        assertThat(store.byId).hasSize(1);
    }

    @Test
    void attemptsAreLimitedAndUnlimitedWhenNoMax() {
        submitFresh(student);
        submitFresh(student);
        ApiException noMore = api(() -> attemptsService.start(student, quizId, classA));
        assertThat(noMore.readCode()).isEqualTo("NO_ATTEMPTS_LEFT");
        assertThat(queries.loadQuiz(student, quizId, classA).blockedReason()).contains("2/2");

        settings = new QuizSettings(false, false, null, null, true, true);
        assertThat(attemptsService.start(student, quizId, classA).attemptNo()).isEqualTo(3);
    }

    @Test
    void onlyEnrolledStudentsOfTheQuizClassCanStart() {
        Actor stranger = new Actor(UUID.randomUUID(), Role.STUDENT);
        assertThat(api(() -> attemptsService.start(stranger, quizId, classA)).readStatus()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(api(() -> attemptsService.start(teacher, quizId, classA)).readStatus()).isEqualTo(HttpStatus.NOT_FOUND);
        quizStatus = QuizStatus.RETIRED;
        assertThat(api(() -> attemptsService.start(student, quizId, classA)).readCode()).isEqualTo("QUIZ_NOT_OPEN");
    }

    @Test
    void savingChecksVersionQuestionsAndDeadlineWithGrace() {
        var taking = attemptsService.start(student, quizId, classA);
        var saved = attemptsService.saveAnswers(student, taking.attemptId(), Map.of(q1, List.of("1")), 0);
        assertThat(saved.answerVersion()).isEqualTo(1);
        assertThat(api(() -> attemptsService.saveAnswers(student, taking.attemptId(), Map.of(q1, List.of("2")), 0)).readCode())
                .isEqualTo("ANSWER_VERSION_CONFLICT");
        assertThat(api(() -> attemptsService.saveAnswers(student, taking.attemptId(), Map.of(q1, List.of("9")), 1)).readCode())
                .isEqualTo("ANSWER_INVALID");
        assertThat(api(() -> attemptsService.saveAnswers(other, taking.attemptId(), Map.of(), 1)).readStatus())
                .isEqualTo(HttpStatus.NOT_FOUND);

        clock.advance(Duration.ofMinutes(10).plusSeconds(20));
        assertThat(attemptsService.saveAnswers(student, taking.attemptId(), Map.of(q1, List.of("1"), q2, List.of("1", "2")), 1)
                .answerVersion()).as("trong 30 giây ân hạn").isEqualTo(2);
        clock.advance(Duration.ofSeconds(15));
        assertThat(api(() -> attemptsService.saveAnswers(student, taking.attemptId(), Map.of(), 2)).readCode())
                .isEqualTo("ATTEMPT_TIME_UP");
    }

    @Test
    void continuingAnAttemptInAClassThatIsNoLongerOpenIsRejected() {
        var taking = attemptsService.start(student, quizId, classA);
        when(classes.getClassRef(classA)).thenReturn(Optional.of(classRef(classA, ClassStatus.ARCHIVED)));

        assertThat(api(() -> attemptsService.start(student, quizId, classA)).readCode()).isEqualTo("QUIZ_NOT_OPEN");
        assertThat(store.byId.get(taking.attemptId()).hasInProgressStatus()).isTrue();
    }

    @Test
    void continuingAnOverdueAttemptAutoSubmitsItInsteadOfReopeningTheTakingPage() {
        var taking = attemptsService.start(student, quizId, classA);
        attemptsService.saveAnswers(student, taking.attemptId(), Map.of(q1, List.of("1")), 0);
        clock.advance(Duration.ofMinutes(10).plusSeconds(20));
        assertThat(attemptsService.start(student, quizId, classA).attemptId())
                .as("trong 30 giây ân hạn vẫn tiếp tục lượt cũ").isEqualTo(taking.attemptId());
        assertThat(store.byId.get(taking.attemptId()).hasInProgressStatus()).isTrue();

        clock.advance(Duration.ofSeconds(15));
        var reopened = attemptsService.start(student, quizId, classA);

        assertThat(reopened.attemptId()).isEqualTo(taking.attemptId());
        assertThat(store.byId.get(taking.attemptId()).submitMode()).isEqualTo(SubmitMode.AUTO_TIME_LIMIT);
        assertThat(api(() -> attemptsService.loadAttempt(student, taking.attemptId())).readCode())
                .isEqualTo("ATTEMPT_SUBMITTED");
    }

    @Test
    void submittingAfterTheGraceAutoSubmitsTheSavedAnswersInsteadOfRejecting() {
        var taking = attemptsService.start(student, quizId, classA);
        attemptsService.saveAnswers(student, taking.attemptId(), Map.of(q1, List.of("1")), 0);
        clock.advance(Duration.ofMinutes(10).plusSeconds(31));

        var result = attemptsService.submit(student, taking.attemptId());

        assertThat(result.submitMode()).isEqualTo(SubmitMode.AUTO_TIME_LIMIT);
        assertThat(store.byId.get(taking.attemptId()).status()).isEqualTo(AttemptStatus.SUBMITTED);
        assertThat(store.byId.get(taking.attemptId()).answers()).containsEntry(q1, List.of("1"));
        assertThat(attemptsService.submit(student, taking.attemptId()).submitMode())
                .as("nộp lặp trả kết quả cũ").isEqualTo(SubmitMode.AUTO_TIME_LIMIT);
    }

    @Test
    void resultOfAnOverdueAttemptAutoSubmitsItWhileAnAttemptInTimeStaysInProgress() {
        var taking = attemptsService.start(student, quizId, classA);
        assertThat(api(() -> attemptsService.loadResult(student, taking.attemptId())).readCode())
                .isEqualTo("ATTEMPT_IN_PROGRESS");

        clock.advance(Duration.ofMinutes(10).plusSeconds(20));
        assertThat(api(() -> attemptsService.loadResult(student, taking.attemptId())).readCode())
                .as("trong 30 giây ân hạn vẫn đang làm").isEqualTo("ATTEMPT_IN_PROGRESS");

        clock.advance(Duration.ofSeconds(15));
        var result = attemptsService.loadResult(student, taking.attemptId());

        assertThat(result.submitMode()).isEqualTo(SubmitMode.AUTO_TIME_LIMIT);
        assertThat(store.byId.get(taking.attemptId()).status()).isEqualTo(AttemptStatus.SUBMITTED);
    }

    @Test
    void studentRemovedFromTheClassCannotContinueAnAttemptInProgress() {
        var taking = attemptsService.start(student, quizId, classA);
        practiceAllowed = false;

        assertThat(api(() -> attemptsService.loadAttempt(student, taking.attemptId())).readStatus()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(api(() -> attemptsService.saveAnswers(student, taking.attemptId(), Map.of(q1, List.of("1")), 0))
                .readStatus()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(api(() -> attemptsService.submit(student, taking.attemptId())).readStatus()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(store.byId.get(taking.attemptId()).hasInProgressStatus()).isTrue();
    }

    @Test
    void submitScoresWithPinnedAnswersAndRepeatsReturnTheSameResult() {
        var taking = attemptsService.start(student, quizId, classA);
        attemptsService.saveAnswers(student, taking.attemptId(), Map.of(q1, List.of("1"), q2, List.of("1")), 0);

        var result = attemptsService.submit(student, taking.attemptId());

        assertThat(result.score()).isEqualByComparingTo("1");
        assertThat(result.maxScore()).isEqualByComparingTo("3");
        assertThat(result.correctCount()).isEqualTo(1);
        assertThat(result.wrongCount()).isEqualTo(1);
        assertThat(result.questions().get(1).correctOptionIds()).containsExactlyInAnyOrder("1", "2");
        assertThat(store.byId.get(taking.attemptId()).submitMode()).isEqualTo(SubmitMode.MANUAL);
        assertThat(attemptsService.submit(student, taking.attemptId()).score()).isEqualByComparingTo("1");
    }

    @Test
    void submitRescoresWhenAnAutosaveLandsBetweenScoringAndSubmit() {
        var taking = attemptsService.start(student, quizId, classA);
        attemptsService.saveAnswers(student, taking.attemptId(), Map.of(q1, List.of("2")), 0);
        store.beforeSubmit = () -> {
            store.beforeSubmit = null;
            attemptsService.saveAnswers(student, taking.attemptId(), Map.of(q1, List.of("1"), q2, List.of("1", "2")), 1);
        };

        var result = attemptsService.submit(student, taking.attemptId());

        QuizAttempt stored = store.byId.get(taking.attemptId());
        assertThat(stored.answerVersion()).isEqualTo(2);
        assertThat(stored.answers()).containsEntry(q1, List.of("1"));
        assertThat(stored.score()).as("điểm chấm trên câu trả lời đã lưu sau cùng").isEqualByComparingTo("3");
        assertThat(result.score()).isEqualByComparingTo("3");
        assertThat(result.correctCount()).isEqualTo(2);
    }

    @Test
    void submitGivesUpWithConflictWhenSavesKeepLanding() {
        var taking = attemptsService.start(student, quizId, classA);
        long[] version = {0};
        store.beforeSubmit = () -> {
            attemptsService.saveAnswers(student, taking.attemptId(), Map.of(q1, List.of("1")), version[0]);
            version[0]++;
        };

        assertThat(api(() -> attemptsService.submit(student, taking.attemptId())).readCode())
                .isEqualTo("ANSWER_VERSION_CONFLICT");
        assertThat(store.byId.get(taking.attemptId()).hasInProgressStatus()).isTrue();
        assertThat(version[0]).isEqualTo(PracticeSupport.SUBMIT_TRIES);
    }

    @Test
    void resultFollowsSnapshotSettingsAndIsOwnOnly() {
        settings = new QuizSettings(false, false, null, 3, false, false);
        UUID attemptId = submitFresh(student);
        var result = attemptsService.loadResult(student, attemptId);
        assertThat(result.showScore()).isFalse();
        assertThat(result.score()).isNull();
        assertThat(result.questions()).allSatisfy(q -> {
            assertThat(q.correctOptionIds()).isNull();
            assertThat(q.explanation()).isNull();
            assertThat(q.points()).isNull();
            assertThat(q.correct()).as("không lộ đúng/sai khi ẩn cả điểm lẫn đáp án").isNull();
        });
        assertThat(result.correctCount()).isNull();
        assertThat(result.wrongCount()).isNull();
        assertThat(result.blankCount()).as("câu 2 bỏ trống").isEqualTo(1);
        assertThat(result.canRetry()).isTrue();
        assertThat(api(() -> attemptsService.loadResult(other, attemptId)).readStatus()).isEqualTo(HttpStatus.NOT_FOUND);

        var forTeacher = teacherService.loadAttempt(teacher, classA, attemptId).result();
        assertThat(forTeacher.questions()).allSatisfy(q -> assertThat(q.correct()).isNotNull());
        assertThat(forTeacher.correctCount()).isNotNull();
    }

    @Test
    void resultShowingScoreOnlyKeepsPerQuestionCorrectness() {
        settings = new QuizSettings(false, false, null, 3, true, false);
        UUID attemptId = submitFresh(student);

        var result = attemptsService.loadResult(student, attemptId);

        assertThat(result.questions()).allSatisfy(q -> {
            assertThat(q.correct()).as("điểm từng câu đã cho biết đúng sai").isNotNull();
            assertThat(q.correctOptionIds()).isNull();
        });
        assertThat(result.correctCount()).isNotNull();
    }

    @Test
    void resultCannotRetryAfterQuizRetirementOrClassClosure() {
        UUID attemptId = submitFresh(student);
        assertThat(attemptsService.loadResult(student, attemptId).canRetry()).isTrue();

        quizStatus = QuizStatus.RETIRED;
        assertThat(attemptsService.loadResult(student, attemptId).canRetry()).isFalse();
        assertThat(attemptsService.submit(student, attemptId).canRetry()).isFalse();

        quizStatus = QuizStatus.OPEN;
        when(classes.getClassRef(classA)).thenReturn(Optional.of(classRef(classA, ClassStatus.ARCHIVED)));
        assertThat(attemptsService.loadResult(student, attemptId).canRetry()).isFalse();
    }

    @Test
    void ownResultRemainsReadableButRetryIsDeniedAfterEnrollmentRemoval() {
        UUID attemptId = submitFresh(student);
        practiceAllowed = false;

        var result = attemptsService.loadResult(student, attemptId);

        assertThat(result.attemptId()).isEqualTo(attemptId);
        assertThat(result.score()).isEqualByComparingTo("1");
        assertThat(result.canRetry()).isFalse();
    }

    @Test
    void retryUsesCurrentAttemptLimitWhileResultVisibilityKeepsSnapshot() {
        settings = new QuizSettings(false, false, null, 2, false, false);
        var taking = attemptsService.start(student, quizId, classA);
        settings = new QuizSettings(false, false, null, 1, true, true);

        var result = attemptsService.submit(student, taking.attemptId());

        assertThat(result.canRetry()).isFalse();
        assertThat(result.showScore()).isFalse();
        assertThat(result.score()).isNull();
        assertThat(result.questions()).allSatisfy(q -> {
            assertThat(q.correct()).isNull();
            assertThat(q.correctOptionIds()).isNull();
        });
        settings = new QuizSettings(false, false, null, null, true, true);
        assertThat(attemptsService.loadResult(student, taking.attemptId()).canRetry()).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"AUTH_NULL", "AUTH_DEPENDENCY", "AUTH_THROW", "CLASS_THROW", "QUIZ_THROW"})
    void retryDependencyFailuresAreUnavailableWithoutFalseDenialAudit(String failure) {
        UUID attemptId = submitFresh(student);
        IAuthorization provider = mock(IAuthorization.class);
        if (!failure.equals("AUTH_NULL")) {
            when(provider.authorize(any(), any(), any())).thenReturn(AuthorizationDecision.allow());
        }
        if (failure.equals("AUTH_DEPENDENCY")) {
            when(provider.authorize(any(), any(), any())).thenReturn(AuthorizationDecision.deny("DEPENDENCY_UNAVAILABLE"));
        } else if (failure.equals("AUTH_THROW")) {
            when(provider.authorize(any(), any(), any())).thenThrow(new IllegalStateException("private provider detail"));
        } else if (failure.equals("CLASS_THROW")) {
            when(classes.getClassRef(classA)).thenThrow(new IllegalStateException("private provider detail"));
        } else if (failure.equals("QUIZ_THROW")) {
            when(quizzes.loadQuiz(quizId)).thenThrow(new IllegalStateException("private provider detail"));
        }
        PracticeAccess access = new PracticeAccess(provider);
        var guarded = new QuizAttemptService(store,
                new PracticeSupport(store, quizzes, scoring, classes, access, new AttemptActivityAssessor(activityQuery), clock),
                access, clock);

        ApiException rejected = api(() -> guarded.loadResult(student, attemptId));

        assertThat(rejected.readStatus()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
        assertThat(rejected.getMessage()).doesNotContain("private provider detail");
        assertThat(store.byId.get(attemptId).status()).isEqualTo(AttemptStatus.SUBMITTED);
    }

    @Test
    void scannerSubmitsOverdueAttemptsOnce() {
        var taking = attemptsService.start(student, quizId, classA);
        attemptsService.saveAnswers(student, taking.attemptId(), Map.of(q1, List.of("1")), 0);
        clock.advance(Duration.ofMinutes(10).plusSeconds(20));
        scanner.scan(clock.instant());
        assertThat(store.byId.get(taking.attemptId()).status()).as("chưa quá ân hạn").isEqualTo(AttemptStatus.IN_PROGRESS);

        clock.advance(Duration.ofSeconds(20));
        scanner.scan(clock.instant());
        scanner.scan(clock.instant());

        QuizAttempt done = store.byId.get(taking.attemptId());
        assertThat(done.status()).isEqualTo(AttemptStatus.SUBMITTED);
        assertThat(done.submitMode()).isEqualTo(SubmitMode.AUTO_TIME_LIMIT);
        assertThat(done.score()).isEqualByComparingTo("1");
    }

    @Test
    void scannerSubmitsAttemptsOfAClassThatIsNoLongerOpen() {
        var mine = attemptsService.start(student, quizId, classA);
        attemptsService.saveAnswers(student, mine.attemptId(), Map.of(q1, List.of("1")), 0);
        var theirs = attemptsService.start(other, quizId, classA);
        when(classes.getClassRef(classA)).thenReturn(Optional.of(classRef(classA, ClassStatus.ARCHIVED)));

        scanner.scan(clock.instant());
        scanner.scan(clock.instant());

        QuizAttempt done = store.byId.get(mine.attemptId());
        assertThat(done.status()).isEqualTo(AttemptStatus.SUBMITTED);
        assertThat(done.submitMode()).isEqualTo(SubmitMode.AUTO_ACCESS_LOST);
        assertThat(done.score()).as("chấm bằng câu trả lời đã lưu").isEqualByComparingTo("1");
        assertThat(store.byId.get(theirs.attemptId()).submitMode()).isEqualTo(SubmitMode.AUTO_ACCESS_LOST);
    }

    @Test
    void scannerSubmitsOnlyTheAttemptOfAStudentWhoLeftTheClass() {
        var mine = attemptsService.start(student, quizId, classA);
        var theirs = attemptsService.start(other, quizId, classA);
        when(classes.listActiveStudents(classA)).thenReturn(List.of(other.accountId()));

        scanner.scan(clock.instant());

        assertThat(store.byId.get(mine.attemptId()).submitMode()).isEqualTo(SubmitMode.AUTO_ACCESS_LOST);
        assertThat(store.byId.get(theirs.attemptId()).hasInProgressStatus()).as("còn học lớp thì làm tiếp").isTrue();
    }

    @Test
    void scannerDoesNotSubmitAnAttemptStartedAfterItReadTheRoster() {
        var mine = attemptsService.start(student, quizId, classA);
        when(classes.listActiveStudents(classA)).thenAnswer(call -> {
            attemptsService.start(other, quizId, classA);
            return List.of(student.accountId());
        });

        scanner.scan(clock.instant());

        assertThat(store.byId.values()).filteredOn(a -> a.accountId().equals(other.accountId()))
                .singleElement().as("lượt bắt đầu sau khi đọc danh sách lượt chờ lần chạy sau")
                .satisfies(a -> assertThat(a.hasInProgressStatus()).isTrue());
        assertThat(store.byId.get(mine.attemptId()).hasInProgressStatus()).isTrue();
    }

    @Test
    void scannerSubmitsStrandedAttemptsInBatches() {
        var mine = attemptsService.start(student, quizId, classA);
        var theirs = attemptsService.start(other, quizId, classA);
        when(classes.getClassRef(classA)).thenReturn(Optional.of(classRef(classA, ClassStatus.ARCHIVED)));
        QuizAutoSubmitScanner small = new QuizAutoSubmitScanner(store, classes, support,
                TransactionOperations.withoutTransaction(), 1);

        small.scan(clock.instant());
        assertThat(List.of(mine.attemptId(), theirs.attemptId())).filteredOn(id -> store.byId.get(id).hasInProgressStatus())
                .as("mỗi lần chạy nộp tối đa một lô").hasSize(1);

        small.scan(clock.instant());
        assertThat(store.byId.get(mine.attemptId()).submitMode()).isEqualTo(SubmitMode.AUTO_ACCESS_LOST);
        assertThat(store.byId.get(theirs.attemptId()).submitMode()).isEqualTo(SubmitMode.AUTO_ACCESS_LOST);
    }

    @Test
    void scannerLeavesAttemptsAloneWhenClassesCannotBeChecked() {
        var mine = attemptsService.start(student, quizId, classA);
        when(classes.getClassRef(classA)).thenThrow(new IllegalStateException("U05 lỗi"));

        scanner.scan(clock.instant());

        assertThat(store.byId.get(mine.attemptId()).hasInProgressStatus()).as("không nộp oan khi U05 lỗi").isTrue();
    }

    @Test
    void scannerKeepsGoingWhenOneAttemptCannotBeScored() {
        var broken = attemptsService.start(student, quizId, classA);
        attemptsService.saveAnswers(student, broken.attemptId(), Map.of(q1, List.of("3")), 0);
        var fine = attemptsService.start(other, quizId, classA);
        attemptsService.saveAnswers(other, fine.attemptId(), Map.of(q1, List.of("1")), 0);
        when(scoring.score(eq(quizId), anyList())).thenAnswer(call -> {
            List<QuizAnswer> answers = call.getArgument(1);
            if (answers.stream().anyMatch(a -> a.selectedOptionIds().contains("3"))) {
                throw new IllegalStateException("U10 lỗi");
            }
            return score(answers);
        });
        clock.advance(Duration.ofMinutes(11));

        scanner.scan(clock.instant());

        assertThat(store.byId.get(broken.attemptId()).hasInProgressStatus()).as("lượt lỗi chờ lần chạy sau").isTrue();
        assertThat(store.byId.get(fine.attemptId()).status()).isEqualTo(AttemptStatus.SUBMITTED);
        assertThat(store.byId.get(fine.attemptId()).submitMode()).isEqualTo(SubmitMode.AUTO_TIME_LIMIT);
    }

    @Test
    void retiredQuizSubmitsAttemptsInProgress() {
        var mine = attemptsService.start(student, quizId, classA);
        var theirs = attemptsService.start(other, quizId, classA);
        retired.onRetired(quizId);
        assertThat(store.byId.get(mine.attemptId()).submitMode()).isEqualTo(SubmitMode.AUTO_RETIRED);
        assertThat(store.byId.get(theirs.attemptId()).status()).isEqualTo(AttemptStatus.SUBMITTED);
    }

    @Test
    void historyShowsOpenQuizzesAndRetiredOnesWithOwnAttempts() {
        assertThat(queries.listHistory(student, null)).singleElement().satisfies(row -> {
            assertThat(row.attemptsUsed()).isZero();
            assertThat(row.canStart()).isTrue();
        });
        submitFresh(student);
        quizStatus = QuizStatus.RETIRED;

        assertThat(queries.listHistory(student, null)).singleElement().satisfies(row -> {
            assertThat(row.status()).isEqualTo(QuizStatus.RETIRED);
            assertThat(row.attemptsUsed()).isEqualTo(1);
            assertThat(row.bestScore()).isNotNull();
            assertThat(row.canStart()).isFalse();
        });
        assertThat(api(() -> queries.listHistory(teacher, null)).readStatus()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void teacherSeesClassStudentsAttemptsReadOnly() {
        UUID attemptId = submitFresh(student);
        var list = teacherService.listAttempts(teacher, classA, quizId);
        assertThat(list.totalStudents()).isEqualTo(2);
        assertThat(list.studentsAttempted()).isEqualTo(1);
        assertThat(list.students().get(0).attempts()).isEqualTo(1);
        assertThat(list.students()).allSatisfy(s -> assertThat(s.displayName()).isEqualTo("Sinh viên"));
        verify(lookups).getContacts(any());
        verify(lookups, never()).getContact(any());

        settings = new QuizSettings(false, false, null, 2, false, false);
        var detail = teacherService.loadAttempt(teacher, classA, attemptId);
        assertThat(detail.result().questions()).allSatisfy(q -> assertThat(q.correctOptionIds()).isNotNull());
        assertThat(api(() -> teacherService.loadAttempt(teacher, classB, attemptId)).readStatus()).isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test
    void rejectsMultipleSelectionsForSingleChoiceWithoutSaving() {
        var taking = attemptsService.start(student, quizId, classA);
        ApiException rejected = api(() -> attemptsService.saveAnswers(student, taking.attemptId(),
                Map.of(q1, List.of("1", "2"), q2, List.of("1", "2")), 0));
        assertThat(rejected.readStatus()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(rejected.readCode()).isEqualTo("ANSWER_INVALID");
        assertThat(attemptsService.saveAnswers(student, taking.attemptId(),
                Map.of(q1, List.of("1"), q2, List.of("1", "2")), 0).answerVersion()).isEqualTo(1);
    }

    @Test
    void archivedClassKeepsQuizPenaltyReadOnly() {
        monitoring = true;
        settings = new QuizSettings(false, false, null, null, true, true,
                new LeavePenalty(0, new BigDecimal("0.5"), null, 5));
        leaves(2);
        var taking = attemptsService.start(student, quizId, classA);
        attemptsService.saveAnswers(student, taking.attemptId(), Map.of(q1, List.of("1")), 0);
        var submitted = attemptsService.submit(student, taking.attemptId());
        when(classes.getClassRef(classA)).thenReturn(Optional.of(classRef(classA, ClassStatus.ARCHIVED)));

        ApiException rejected = api(() -> teacherService.decidePenalty(teacher, classA, taking.attemptId(),
                PenaltyDecision.APPLIED, BigDecimal.ONE, "Lý do"));
        assertThat(rejected.readStatus()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(rejected.readCode()).isEqualTo("CLASS_ARCHIVED");
        var review = teacherService.loadAttempt(teacher, classA, taking.attemptId()).result();
        assertThat(review.score()).isEqualByComparingTo(submitted.score());
        assertThat(review.penalty().decisionPending()).isTrue();
    }

    private void leaves(int count) {
        Instant start = clock.instant().minusSeconds(600);
        List<ActivityInterval> intervals = java.util.stream.IntStream.range(0, count)
                .mapToObj(i -> new ActivityInterval(start, start.plusSeconds(30), IntervalCertainty.KNOWN)).toList();
        when(activityQuery.summary(any(), any())).thenReturn(new ActivitySummary(ActivityPolicyState.AVAILABLE, count,
                Duration.ofSeconds(30L * count), intervals, 0, "ghi chú", clock.instant()));
    }

    @Test
    void penaltyIsOnlySuggestedUntilTeacherDecidesAndCanBeRevised() {
        monitoring = true;
        settings = new QuizSettings(false, false, null, null, true, true, new LeavePenalty(0, new BigDecimal("0.5"), null, 5));
        leaves(2);
        var taking = attemptsService.start(student, quizId, classA);
        assertThat(taking.leavePenalty()).isEqualTo(settings.leavePenalty());
        attemptsService.saveAnswers(student, taking.attemptId(), Map.of(q1, List.of("1"), q2, List.of("1", "2")), taking.answerVersion());
        var submitted = attemptsService.submit(student, taking.attemptId());
        assertThat(submitted.penalty().leaveCount()).isEqualTo(2);
        assertThat(submitted.penalty().suggestedPenalty()).as("sinh viên không thấy mức gợi ý").isNull();
        assertThat(submitted.penalty().decisionPending()).isTrue();
        assertThat(submitted.penalty().penaltyPoints()).isEqualByComparingTo("0");
        BigDecimal raw = submitted.penalty().rawScore();
        assertThat(raw).isPositive();
        assertThat(submitted.score()).as("nộp bài không tự trừ").isEqualByComparingTo(raw);

        var row = teacherService.listAttempts(teacher, classA, quizId).students().stream().filter(s -> s.attempts() > 0).findFirst().orElseThrow();
        assertThat(row.lastLeaveCount()).isEqualTo(2);
        assertThat(row.rows().get(0).leaveCount()).isEqualTo(2);
        assertThat(row.rows().get(0).suggestedPenalty()).isEqualByComparingTo("1");
        assertThat(row.penaltyPending()).isTrue();
        assertThat(teacherService.loadAttempt(teacher, classA, taking.attemptId()).result().penalty().suggestedPenalty())
                .isEqualByComparingTo("1");

        UUID id = taking.attemptId();
        assertThat(api(() -> teacherService.decidePenalty(teacher, classA, id, PenaltyDecision.APPLIED, BigDecimal.ONE, "  ")).readCode())
                .isEqualTo("PENALTY_REASON_INVALID");
        assertThat(api(() -> teacherService.decidePenalty(other, classA, id, PenaltyDecision.APPLIED, BigDecimal.ONE, "Lý do")).readStatus())
                .isEqualTo(HttpStatus.NOT_FOUND);
        for (BigDecimal bad : new BigDecimal[] {null, BigDecimal.ZERO, new BigDecimal("0.125"), raw.add(BigDecimal.ONE)}) {
            assertThat(api(() -> teacherService.decidePenalty(teacher, classA, id, PenaltyDecision.APPLIED, bad, "Lý do")).readCode())
                    .isEqualTo("PENALTY_POINTS_INVALID");
        }

        var applied = teacherService.decidePenalty(teacher, classA, id, PenaltyDecision.APPLIED, new BigDecimal("0.5"), "Rời nhiều lần");
        assertThat(applied.result().score()).as("giảng viên chọn số điểm khác mức gợi ý").isEqualByComparingTo(raw.subtract(new BigDecimal("0.5")));
        var seen = attemptsService.loadResult(student, id);
        assertThat(seen.score()).isEqualByComparingTo(raw.subtract(new BigDecimal("0.5")));
        assertThat(seen.penalty().decision()).isEqualTo(PenaltyDecision.APPLIED);
        assertThat(seen.penalty().decisionReason()).isEqualTo("Rời nhiều lần");
        assertThat(seen.penalty().decisionPending()).isFalse();

        var dismissed = teacherService.decidePenalty(teacher, classA, id, PenaltyDecision.DISMISSED, null, "Máy sinh viên báo lỗi");
        assertThat(dismissed.result().score()).as("đổi quyết định").isEqualByComparingTo(raw);
        assertThat(dismissed.result().penalty().penaltyPoints()).isEqualByComparingTo("0");
        assertThat(attemptsService.loadResult(student, id).score()).isEqualByComparingTo(raw);
        assertThat(teacherService.listAttempts(teacher, classA, quizId).students().stream().filter(s -> s.attempts() > 0)
                .findFirst().orElseThrow().penaltyPending()).isFalse();
    }

    @Test
    void attemptWithoutSuggestionCannotBePenalized() {
        monitoring = true;
        settings = new QuizSettings(false, false, null, null, true, true, new LeavePenalty(5, new BigDecimal("0.5"), null, 5));
        leaves(2);
        var taking = attemptsService.start(student, quizId, classA);
        attemptsService.saveAnswers(student, taking.attemptId(), Map.of(q1, List.of("1")), taking.answerVersion());
        attemptsService.submit(student, taking.attemptId());
        assertThat(api(() -> teacherService.decidePenalty(teacher, classA, taking.attemptId(), PenaltyDecision.APPLIED,
                new BigDecimal("0.5"), "Lý do")).readCode()).isEqualTo("PENALTY_NOT_DECIDABLE");
    }

    @Test
    void studentRowsDoNotExposeSignalFlags() {
        monitoring = true;
        leaves(1);
        var taking = attemptsService.start(student, quizId, classA);
        attemptsService.submit(student, taking.attemptId());
        var mine = queries.loadQuiz(student, quizId, classA).attempts().get(0);
        assertThat(mine.activitySignal()).isNull();
        assertThat(mine.leaveCount()).isNull();
    }

    @Test
    void quizActivityOlderThanRetentionReportsExpiredNotMissing() {
        monitoring = true;
        when(activityQuery.summary(any(), any())).thenReturn(new ActivitySummary(ActivityPolicyState.NO_DATA, 0, Duration.ZERO,
                List.of(), 0, "Chưa có dữ liệu"));
        when(activityQuery.retention()).thenReturn(Duration.ofDays(1));
        var taking = attemptsService.start(student, quizId, classA);
        attemptsService.submit(student, taking.attemptId());
        clock.advance(Duration.ofDays(2));
        assertThat(teacherService.loadAttempt(teacher, classA, taking.attemptId()).activity().policyState())
                .isEqualTo(ActivityPolicyState.EXPIRED);
    }

    @Test
    void activityNeedsMonitoringEnabledInSnapshot() {
        var taking = attemptsService.start(student, quizId, classA);
        assertThat(api(() -> activity.record(student, taking.attemptId(), List.of())).readCode())
                .isEqualTo("ACTIVITY_NOT_ENABLED");
        verify(activityWrite, never()).record(any(), any(), anyList());
        assertThat(taking.activityMonitoringEnabled()).isFalse();
    }

    @Test
    void activityIsRejectedOnceTheTimeLimitAndGraceHavePassed() {
        monitoring = true;
        var taking = attemptsService.start(student, quizId, classA);
        var event = new ActivityEventInput(UUID.randomUUID(), "e1", 0, ActivityKind.SESSION_START, clock.instant());

        activity.record(student, taking.attemptId(), List.of(event));
        verify(activityWrite).record(any(), any(), anyList());

        clock.advance(Duration.ofMinutes(10).plusSeconds(31));
        assertThat(api(() -> activity.record(student, taking.attemptId(), List.of(event))).readCode())
                .isEqualTo("ATTEMPT_TIME_UP");
        verify(activityWrite).record(any(), any(), anyList());
    }

    @Test
    void takingViewCarriesSnapshotActivityPolicy() {
        monitoring = true;
        var taking = attemptsService.start(student, quizId, classA);
        monitoring = false;

        var resumed = attemptsService.loadAttempt(student, taking.attemptId());
        assertThat(resumed.activityMonitoringEnabled()).as("theo ảnh chụp, không theo Quiz hiện tại").isTrue();
        assertThat(resumed.activityNotice()).isEqualTo("Ghi lại khi rời trang");
    }

    @Test
    void bestScoreAndLastScoreRespectPerAttemptSnapshotVisibility() {
        settings = new QuizSettings(false, false, 10, 5, false, false);
        var hiddenAttempt = attemptsService.start(student, quizId, classA);
        attemptsService.saveAnswers(student, hiddenAttempt.attemptId(),
                Map.of(q1, List.of("1"), q2, List.of("1", "2")), hiddenAttempt.answerVersion());
        attemptsService.submit(student, hiddenAttempt.attemptId());

        settings = new QuizSettings(false, false, 10, 5, true, true);
        assertThat(queries.loadQuiz(student, quizId, classA)).satisfies(detail -> {
            assertThat(detail.bestScore()).isNull();
            assertThat(detail.attempts().get(0).score()).isNull();
        });
        assertThat(queries.listHistory(student, classA)).singleElement().satisfies(row -> {
            assertThat(row.bestScore()).isNull();
            assertThat(row.lastScore()).isNull();
        });

        var visibleAttempt = attemptsService.start(student, quizId, classA);
        attemptsService.saveAnswers(student, visibleAttempt.attemptId(),
                Map.of(q1, List.of("1")), visibleAttempt.answerVersion());
        attemptsService.submit(student, visibleAttempt.attemptId());

        settings = new QuizSettings(false, false, 10, 5, false, false);
        assertThat(queries.loadQuiz(student, quizId, classA).bestScore())
                .as("giữ điểm của lượt cho phép xem và không lộ điểm cao hơn của lượt ẩn")
                .isEqualByComparingTo("1");
        assertThat(queries.listHistory(student, classA)).singleElement().satisfies(row -> {
            assertThat(row.bestScore()).isEqualByComparingTo("1");
            assertThat(row.lastScore()).isEqualByComparingTo("1");
        });
    }

    @Test
    void startReverifiesQuizStatusAfterLockAndActiveAttemptRequiresOpenClass() {
        store.onLockStart = () -> quizStatus = QuizStatus.RETIRED;
        assertThat(api(() -> attemptsService.start(student, quizId, classA)).readCode()).isEqualTo("QUIZ_NOT_OPEN");
        assertThat(store.byId).isEmpty();

        store.onLockStart = null;
        quizStatus = QuizStatus.OPEN;
        monitoring = true;
        var taking = attemptsService.start(student, quizId, classA);
        when(classes.getClassRef(classA)).thenReturn(Optional.of(classRef(classA, ClassStatus.ARCHIVED)));

        assertThat(api(() -> attemptsService.loadAttempt(student, taking.attemptId())).readCode()).isEqualTo("CLASS_NOT_OPEN");
        assertThat(api(() -> attemptsService.saveAnswers(student, taking.attemptId(), Map.of(), 0)).readCode())
                .isEqualTo("CLASS_NOT_OPEN");
        assertThat(api(() -> attemptsService.submit(student, taking.attemptId())).readCode()).isEqualTo("CLASS_NOT_OPEN");
        var event = new ActivityEventInput(UUID.randomUUID(), "e1", 0, ActivityKind.SESSION_START, clock.instant());
        assertThat(api(() -> activity.record(student, taking.attemptId(), List.of(event))).readCode())
                .isEqualTo("CLASS_NOT_OPEN");
    }

    @Test
    void subjectScopedQuizSeparatesClassAttemptsAndActivityValidatesLimits() {
        quizScope = QuizScope.SUBJECT;
        monitoring = true;
        var taking = attemptsService.start(student, quizId, classA);

        var detailInClassB = queries.loadQuiz(student, quizId, classB);
        assertThat(detailInClassB.attemptsUsed()).isZero();
        assertThat(detailInClassB.inProgressAttemptId()).isNull();

        List<ActivityEventInput> tooMany = java.util.stream.IntStream.range(0, 51)
                .mapToObj(i -> new ActivityEventInput(UUID.randomUUID(), "e" + i, i, ActivityKind.HIDDEN, clock.instant()))
                .toList();
        assertThat(api(() -> activity.record(student, taking.attemptId(), tooMany)).readCode())
                .isEqualTo("ACTIVITY_BATCH_INVALID");
        var longId = new ActivityEventInput(UUID.randomUUID(), "x".repeat(65), 0, ActivityKind.HIDDEN, clock.instant());
        assertThat(api(() -> activity.record(student, taking.attemptId(), List.of(longId))).readCode())
                .isEqualTo("ACTIVITY_EVENT_INVALID");
    }

    @Test
    void retakingSubjectKeepsOldAnswersAndStartsFreshClassAttempt() {
        quizScope = QuizScope.SUBJECT;
        settings = new QuizSettings(false, false, null, 1, true, true);
        var old = attemptsService.start(student, quizId, classA);
        attemptsService.saveAnswers(student, old.attemptId(), Map.of(q1, List.of("1")), 0);
        when(classes.getClassRef(classA)).thenReturn(Optional.of(classRef(classA, ClassStatus.ARCHIVED)));
        var fresh = attemptsService.start(student, quizId, classB);
        assertThat(fresh.attemptId()).isNotEqualTo(old.attemptId());
        assertThat(fresh.attemptNo()).isEqualTo(1);
        assertThat(fresh.answers()).isEmpty();
        assertThat(store.findAttempt(old.attemptId()).orElseThrow().answers()).containsKey(q1);
        assertThat(store.findAttempt(old.attemptId()).orElseThrow().classId()).isEqualTo(classA);
        assertThat(attemptsService.start(student, quizId, classB).attemptId()).isEqualTo(fresh.attemptId());
        assertThat(queries.loadQuiz(student, quizId, classB).attemptsUsed()).isEqualTo(1);
    }
    private UUID submitFresh(Actor actor) {
        var taking = attemptsService.start(actor, quizId, classA);
        attemptsService.saveAnswers(actor, taking.attemptId(), Map.of(q1, List.of("1")), taking.answerVersion());
        attemptsService.submit(actor, taking.attemptId());
        return taking.attemptId();
    }

    /** Đồng hồ chỉnh được để thử hết giờ và ân hạn. */
    static final class MutableClock extends Clock {
        private Instant now;

        MutableClock(Instant now) {
            this.now = now;
        }

        void advance(Duration duration) {
            now = now.plus(duration);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    /** Repository giả: đủ cho luồng làm bài (không kiểm SQL). */
    static final class InMemoryAttempts implements IQuizAttemptRepository {
        final Map<UUID, QuizAttempt> byId = new LinkedHashMap<>();
        /** Chạy ngay trước câu lệnh nộp: giả một lần lưu từ request khác xen vào giữa lúc chấm và lúc nộp. */
        Runnable beforeSubmit;
        Runnable onLockStart;

        @Override
        public boolean decidePenalty(UUID attemptId, PenaltyDecision decision, BigDecimal points, UUID decidedBy, Instant at,
                                     String reason) {
            QuizAttempt current = byId.get(attemptId);
            if (current == null || current.outcome() == null || !current.outcome().canDecide()) {
                return false;
            }
            ActivityOutcome o = current.outcome();
            byId.put(attemptId, current.applyOutcome(new ActivityOutcome(o.rawScore(), o.suggestedPenalty(), points,
                    o.leaveCount(), o.signal(), decision, decidedBy, at, reason), o.rawScore().subtract(points)));
            return true;
        }

        @Override
        public Optional<QuizAttempt> findAttempt(UUID id) {
            return Optional.ofNullable(byId.get(id));
        }

        @Override
        public void lockStart(UUID quizId, UUID accountId) {
            if (onLockStart != null) {
                onLockStart.run();
            }
        }

        @Override
        public Optional<QuizAttempt> findInProgress(UUID quizId, UUID accountId) {
            return byId.values().stream().filter(a -> a.quizId().equals(quizId) && a.accountId().equals(accountId)
                    && a.hasInProgressStatus()).findFirst();
        }

        @Override
        public int countAttempts(UUID quizId, UUID accountId) {
            return (int) byId.values().stream().filter(a -> a.quizId().equals(quizId) && a.accountId().equals(accountId)).count();
        }

        @Override
        public boolean existsForQuiz(UUID quizId) {
            return byId.values().stream().anyMatch(a -> a.quizId().equals(quizId));
        }

        @Override
        public void insert(QuizAttempt attempt) {
            byId.put(attempt.id(), attempt);
        }

        @Override
        public boolean saveAnswers(QuizAttempt attempt, long expectedVersion) {
            QuizAttempt current = byId.get(attempt.id());
            if (current == null || !current.hasInProgressStatus() || current.answerVersion() != expectedVersion) {
                return false;
            }
            byId.put(attempt.id(), attempt);
            return true;
        }

        @Override
        public boolean submit(QuizAttempt attempt) {
            if (beforeSubmit != null) {
                beforeSubmit.run();
            }
            QuizAttempt current = byId.get(attempt.id());
            if (current == null || !current.hasInProgressStatus() || current.answerVersion() != attempt.answerVersion()) {
                return false;
            }
            byId.put(attempt.id(), attempt);
            return true;
        }

        @Override
        public List<QuizAttempt> listByAccount(UUID accountId, Collection<UUID> quizIds) {
            return byId.values().stream().filter(a -> a.accountId().equals(accountId) && quizIds.contains(a.quizId())).toList();
        }

        @Override
        public Map<UUID, UUID> mapQuizzesAttemptedBy(UUID accountId) {
            Map<UUID, UUID> result = new LinkedHashMap<>();
            byId.values().stream().filter(a -> a.accountId().equals(accountId)).forEach(a -> result.put(a.quizId(), a.classId()));
            return result;
        }

        @Override
        public List<QuizAttempt> findOverdue(Instant cutoff, int limit) {
            return byId.values().stream().filter(a -> a.hasInProgressStatus() && a.deadlineAt() != null
                    && a.deadlineAt().isBefore(cutoff)).limit(limit).toList();
        }

        @Override
        public List<UUID> listClassesWithInProgress() {
            return byId.values().stream().filter(QuizAttempt::hasInProgressStatus).map(QuizAttempt::classId)
                    .distinct().toList();
        }

        @Override
        public List<QuizAttempt> listInProgressByClass(UUID classId) {
            return byId.values().stream().filter(a -> a.classId().equals(classId) && a.hasInProgressStatus()).toList();
        }

        @Override
        public List<QuizAttempt> findInProgressByQuiz(UUID quizId) {
            return byId.values().stream().filter(a -> a.quizId().equals(quizId) && a.hasInProgressStatus()).toList();
        }

        @Override
        public List<QuizAttempt> listByQuizAndClass(UUID quizId, UUID classId) {
            return byId.values().stream().filter(a -> a.quizId().equals(quizId) && a.classId().equals(classId)).toList();
        }
    }
}
