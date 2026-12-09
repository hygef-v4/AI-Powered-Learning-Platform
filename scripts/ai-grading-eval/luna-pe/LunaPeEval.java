package edu.aiplatform.grading.eval;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import edu.aiplatform.ai.service.IProviderGateway;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Set;

/**
 * prepare: ghi đúng system/user/schema mà GradingEvalPipeline (code app) dựng cho từng bài.
 * replay: chạy lại recordings qua pipeline, ghi step2-replay để summarize.py đối chiếu.
 * collect: đưa câu trả lời Luna đã lưu qua cùng pipeline Java (schema, validator, chỉ số), ghi recordings để replay.
 */
public class LunaPeEval {
    static final String PROVIDER = "CODEX_CLI";
    static final String MODEL = "gpt-6-luna";

    public static void main(String[] args) throws Exception {
        String action = args[0];
        Path root = Path.of(args[1]);
        List<String> datasets = Arrays.asList(args).subList(2, args.length);
        var json = new ObjectMapper().findAndRegisterModules();
        for (String datasetKey : datasets) {
            var dataset = GradingEvalDataset.loadDataset(json, datasetKey);
            var runner = new GradingEvalRunner(json, dataset);
            Path dir = root.resolve(datasetKey);
            if ("prepare".equals(action)) {
                for (var fixture : dataset.cases()) {
                    Path caseDir = Files.createDirectories(dir.resolve("cases").resolve(fixture.caseKey()));
                    var request = runner.pipeline().buildProviderRequest(fixture);
                    if (request == null) {
                        Files.writeString(caseDir.resolve("no-ai-call.txt"), "All parts empty; app awards 0 without AI.");
                        continue;
                    }
                    Files.writeString(caseDir.resolve("system.txt"), request.system());
                    Files.writeString(caseDir.resolve("user.txt"), request.user());
                    Files.writeString(caseDir.resolve("schema.json"), request.outputSchema());
                    Files.writeString(caseDir.resolve("request-meta.json"), json.writeValueAsString(java.util.Map.of(
                            "maxOutputTokens", request.maxOutputTokens(), "images", request.images().size())));
                }
                System.out.println("prepared " + datasetKey + " " + dataset.cases().size());
                continue;
            }
            if ("replay".equals(action)) {
                // Như GradingAiEvaluationTest chế độ replay, nhưng chạy bằng đúng classpath của lượt (prompt gốc hoặc mới).
                var saved = new GradingEvalRecordings(json, dir.resolve("recordings"));
                var replayed = runner.runCases(saved.createReplayCall(), 1, Set.of());
                Path out = root.resolve("step2-replay").resolve(datasetKey + "-replay-" + Instant.now().toEpochMilli());
                GradingEvalReport.writeReport(json, out, new GradingEvalReport.RunInfo("replay", PROVIDER, MODEL, 1,
                        Instant.now().toString()), dataset.assignment(), replayed, GradingEvalMetrics.calculateSummary(replayed, datasetKey));
                System.out.println("replayed " + datasetKey);
                continue;
            }
            var recordings = new GradingEvalRecordings(json, dir.resolve("recordings"));
            var runs = runner.runCases((caseKey, index, request) -> {
                JsonNode result;
                try {
                    result = json.readTree(dir.resolve("cases").resolve(caseKey).resolve("provider-result.json").toFile());
                } catch (IOException failure) {
                    throw new UncheckedIOException(failure);
                }
                if (!result.path("ok").asBoolean()) {
                    String code = result.path("code").asText("CODEX_ERROR");
                    recordings.saveRecording(new GradingEvalRecordings.Recording(caseKey, index, PROVIDER, MODEL, null,
                            "REJECTED", 0, code, null));
                    throw new IProviderGateway.ProviderException(IProviderGateway.FailureKind.REJECTED, 0, code, null);
                }
                var output = result.path("answer").asText();
                var usage = new IProviderGateway.Usage(result.path("input_tokens").asLong(),
                        result.path("output_tokens").asLong(), result.path("cached_input_tokens").asLong(),
                        result.has("reasoning_output_tokens") ? result.path("reasoning_output_tokens").asLong() : null);
                recordings.saveRecording(new GradingEvalRecordings.Recording(caseKey, index, PROVIDER, MODEL, output,
                        null, 0, null, usage));
                return new IProviderGateway.Response(output, null, usage);
            }, 1, Set.of());
            GradingEvalReport.writeReport(json, dir, new GradingEvalReport.RunInfo("live", PROVIDER + " (medium)", MODEL,
                    1, Instant.now().toString()), dataset.assignment(), runs, GradingEvalMetrics.calculateSummary(runs, datasetKey));
            for (var run : runs) {
                System.out.println(datasetKey + "\t" + run.caseKey() + "\t" + run.status() + "\tai=" + run.aiTotal()
                        + "\texpected=" + run.expectedTotal() + "\terror=" + run.errorCode());
            }
        }
    }
}
