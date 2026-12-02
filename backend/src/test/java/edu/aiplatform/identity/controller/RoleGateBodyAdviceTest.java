package edu.aiplatform.identity.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import edu.aiplatform.identity.contract.Actor;
import edu.aiplatform.identity.contract.Role;
import edu.aiplatform.shared.error.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.Validation;
import jakarta.validation.constraints.NotBlank;
import java.lang.reflect.Method;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.MethodParameter;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

class RoleGateBodyAdviceTest {

    record Body(@NotBlank String name) {
    }

    @SuppressWarnings("unused")
    void handle(@Valid Body body) {
    }

    final RoleGateBodyAdvice advice =
            new RoleGateBodyAdvice(Validation.buildDefaultValidatorFactory().getValidator());

    @AfterEach
    void clear() {
        RequestContextHolder.resetRequestAttributes();
        SecurityContextHolder.clearContext();
    }

    @Test
    void wrongRoleWithInvalidBodyGetsForbiddenInsteadOfValidationDetails() throws Exception {
        call("/api/v1/manager/classes", Role.STUDENT);

        assertThatThrownBy(() -> read(new Body("")))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.readCode()).isEqualTo("ROLE_DENIED"));
    }

    @Test
    void wrongRoleOnAiAdminGetsTheSameNotFoundAsTheService() throws Exception {
        call("/api/v1/admin/ai/connections", Role.TEACHER);

        assertThatThrownBy(() -> read(new Body("")))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.readCode()).isEqualTo("AI_NOT_FOUND"));
    }

    @Test
    void validBodyAndRightRoleKeepTheExistingFlow() throws Exception {
        call("/api/v1/admin/accounts", Role.STUDENT);
        Body valid = new Body("ok");
        assertThat(read(valid)).isSameAs(valid); // service vẫn tự kiểm quyền, ghi audit như cũ

        call("/api/v1/admin/accounts", Role.ADMIN);
        Body invalid = new Body("");
        assertThat(read(invalid)).isSameAs(invalid); // đúng vai trò: vẫn nhận 400 chi tiết như trước
    }

    private Object read(Body body) throws Exception {
        Method method = getClass().getDeclaredMethod("handle", Body.class);
        return advice.afterBodyRead(body, null, new MethodParameter(method, 0), Body.class, null);
    }

    private static void call(String path, Role role) {
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest("POST", path)));
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(new Actor(UUID.randomUUID(), role), null, List.of()));
    }
}
