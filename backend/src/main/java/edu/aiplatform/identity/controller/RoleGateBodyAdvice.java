package edu.aiplatform.identity.controller;

import edu.aiplatform.identity.contract.Actor;
import edu.aiplatform.identity.contract.Role;
import edu.aiplatform.shared.error.ApiException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.Validator;
import java.lang.reflect.Type;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpInputMessage;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.servlet.mvc.method.annotation.RequestBodyAdviceAdapter;

/**
 * Người không đúng vai trò gửi body sai tới API quản trị thì trả lỗi quyền thay vì 400, để không dò được cấu trúc
 * DTO (W4-06). Body hợp lệ vẫn đi tiếp vào service như cũ, nên mã lỗi và audit {@code ACCESS_DENIED} không đổi.
 */
@ControllerAdvice
public class RoleGateBodyAdvice extends RequestBodyAdviceAdapter {
    private static final String ADMIN_AI = "/api/v1/admin/ai/";
    private static final String ADMIN = "/api/v1/admin/";
    private static final String MANAGER = "/api/v1/manager/";

    private final Validator validator;

    public RoleGateBodyAdvice(Validator validator) {
        this.validator = validator;
    }

    @Override
    public boolean supports(MethodParameter parameter, Type targetType,
            Class<? extends HttpMessageConverter<?>> converterType) {
        return true;
    }

    @Override
    public Object afterBodyRead(Object body, HttpInputMessage inputMessage, MethodParameter parameter,
            Type targetType, Class<? extends HttpMessageConverter<?>> converterType) {
        boolean validated = parameter.hasParameterAnnotation(Valid.class)
                || parameter.hasParameterAnnotation(Validated.class);
        if (validated && body != null && !validator.validate(body).isEmpty()) {
            requireRoleForPath();
        }
        return body;
    }

    @Override
    public Object handleEmptyBody(Object body, HttpInputMessage inputMessage, MethodParameter parameter,
            Type targetType, Class<? extends HttpMessageConverter<?>> converterType) {
        requireRoleForPath();
        return body;
    }

    private static void requireRoleForPath() {
        if (!(RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attributes)) {
            return;
        }
        HttpServletRequest request = attributes.getRequest();
        String path = request.getRequestURI().substring(request.getContextPath().length());
        Role role = readRole();
        if (path.startsWith(ADMIN_AI) && role != Role.ADMIN) {
            // Cùng phản hồi với AiAccess: phần cấu hình AI của hệ thống không lộ là có tồn tại.
            throw ApiException.createNotFound("AI_NOT_FOUND");
        }
        if ((path.startsWith(ADMIN) && role != Role.ADMIN) || (path.startsWith(MANAGER) && role != Role.SUBJECT_MANAGER)) {
            throw ApiException.createForbidden("ROLE_DENIED");
        }
    }

    private static Role readRole() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        return authentication != null && authentication.getPrincipal() instanceof Actor actor ? actor.role() : null;
    }
}
