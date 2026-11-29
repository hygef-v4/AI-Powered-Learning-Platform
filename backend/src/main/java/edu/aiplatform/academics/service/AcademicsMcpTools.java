package edu.aiplatform.academics.service;

import edu.aiplatform.ai.contract.*;
import edu.aiplatform.academics.model.*;
import edu.aiplatform.academics.repository.*;
import edu.aiplatform.identity.contract.*;
import edu.aiplatform.subjects.contract.*;
import java.util.*;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Cung cấp tool MCP tìm lớp được dạy và môn được phân công. */
@Component
public class AcademicsMcpTools implements IMcpToolProvider {
    private final IAcademicsReadRepository academicsReadRepository;
    private final ISubjectQuery subjectQuery;

    // Dùng nguồn đọc lớp và môn để chỉ trả đích trong phạm vi staff.
    public AcademicsMcpTools(IAcademicsReadRepository academicsReadRepository,
            ISubjectQuery subjectQuery) {
        this.academicsReadRepository = academicsReadRepository;
        this.subjectQuery = subjectQuery;
    }

    /** Exposes MCP tools for teaching classes and subjects. */
    @Override
    public List<McpToolDefinition> tools() {
        return List.of(
                McpSchemas.read("list_my_classes",
                        "Tìm lớp được phân công giảng dạy, không gồm lớp ngoài quyền.",
                        McpSchemas.PAGE + ",\"query\":" + McpSchemas.TEXT
                                + ",\"status\":{\"enum\":[\"DRAFT\",\"OPEN\",\"ARCHIVED\"]}"
                                + ",\"term\":{\"type\":\"string\",\"pattern\":\"^(SP|SU|FA)[0-9]{2}(-BL5)?$\"}"),
                McpSchemas.read("list_my_subjects",
                        "Tìm môn từ lớp được dạy và môn được giao phụ trách.",
                        McpSchemas.PAGE + ",\"query\":" + McpSchemas.TEXT));
    }

    /** Handles MCP tool execution for class and subject lookups. */
    @Override
    @Transactional(readOnly = true)
    public McpToolResult call(Actor actor, String name, Map<String, Object> args) {
        McpInput.requireTeaching(actor);
        var in = new McpInput(args);
        int page = in.readPage(), size = in.readSize();
        String query = in.readText("query", "").trim().toLowerCase(Locale.ROOT);
        if (query.length() > 200)
            throw McpInput.createInvalidArguments();
        var taught = academicsReadRepository.listTaught(actor.accountId()).stream()
                .filter(c -> actor.accountId().equals(c.teacherId())).toList();
        if ("list_my_classes".equals(name)) {
            var status = in.readChoice("status", edu.aiplatform.academics.contract.ClassStatus.class,
                    null);
            String term = parseTermFilter(in.readText("term", ""));
            var rows = taught.stream().filter(c -> status == null || c.status() == status)
                    .filter(c -> term == null || term.equals(c.deriveTerm())).filter(
                    c -> (c.code() + " " + c.name()).toLowerCase(Locale.ROOT).contains(query))
                    .map(c -> Map.of("classId", c.id(), "subjectId", c.subjectId(), "code",
                            c.code(), "term", c.deriveTerm(), "title", c.name(), "status", c.status(),
                            "version", c.version()))
                    .toList();
            return new McpToolResult(false, McpInput.paginateItems(rows, page, size));
        }
        if (!"list_my_subjects".equals(name))
            throw McpInput.createInvalidArguments();
        Map<UUID, SubjectRef> found = new LinkedHashMap<>();
        for (var c : taught)
            subjectQuery.getSubject(c.subjectId()).ifPresent(s -> found.put(s.subjectId(), s));
        if (actor.role() == Role.SUBJECT_MANAGER)
            subjectQuery.listManagedSubjects(actor.accountId()).stream()
                    .filter(s -> actor.accountId().equals(s.managerId()))
                    .forEach(s -> found.put(s.subjectId(), s));
        var rows = found.values().stream()
                .filter(s -> (s.code() + " " + s.name()).toLowerCase(Locale.ROOT).contains(query))
                .map(s -> Map.of("subjectId", s.subjectId(), "code", s.code(), "title", s.name(),
                        "status", s.status(), "canManageSubject",
                        actor.accountId().equals(s.managerId())))
                .toList();
        return new McpToolResult(false, McpInput.paginateItems(rows, page, size));
    }

    /** Validates the optional term filter like the class list API; malformed values are invalid input. */
    private static String parseTermFilter(String term) {
        try {
            return ClassTermPolicy.parseFilter(term);
        } catch (AcademicRuleException invalid) {
            throw McpInput.createInvalidArguments();
        }
    }
}
