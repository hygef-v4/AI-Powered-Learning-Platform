package edu.aiplatform.academics.service;

import edu.aiplatform.shared.error.ApiException;
import java.util.Map;
import org.springframework.http.HttpStatus;

/** Biểu diễn lỗi nghiệp vụ lớp và ghi danh dưới dạng lỗi API. */
public class AcademicsProblem extends ApiException {
    private final Map<String, Object> properties;

    /** Creates a conflict response with domain properties for the problem detail body. */
    public AcademicsProblem(String code, String message, Map<String, Object> properties) {
        super(HttpStatus.CONFLICT, code, message);
        this.properties = Map.copyOf(properties);
    }

    /** Returns the structured problem properties. */
    public Map<String, Object> describeProperties() {
        return properties;
    }
}
