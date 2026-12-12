package edu.aiplatform.identity.controller;

import edu.aiplatform.identity.service.AccountAdminService;
import edu.aiplatform.identity.service.AccountImportService;
import edu.aiplatform.identity.service.AccountViews;
import edu.aiplatform.identity.contract.AccountStatus;
import edu.aiplatform.identity.contract.Actor;
import edu.aiplatform.identity.contract.Role;
import edu.aiplatform.identity.model.AccountSearch;
import edu.aiplatform.shared.error.ApiException;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.io.IOException;
import java.util.Locale;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** UC 08–12 và nhập Excel (luồng phụ UC 09); chỉ ADMIN, kiểm ở service (BR-U01-67). */
@RestController
@RequestMapping("/api/v1/admin/accounts")
@Validated
public class AdminAccountController {

    private final AccountAdminService accountAdminService;
    private final AccountImportService accountImportService;

    public AdminAccountController(AccountAdminService accountAdminService, AccountImportService accountImportService) {
        this.accountAdminService = accountAdminService;
        this.accountImportService = accountImportService;
    }

    public static class CreateRequest extends StrictRequest {
        @NotNull
        @Size(max = 320)
        public String email;
        @NotNull
        @Size(max = 300)
        public String displayName;
        @NotNull
        public Role role;
        /** Bắt buộc với STUDENT, không được có với role khác (BR-U01-103). */
        @Size(max = 32)
        public String studentCode;
    }

    /** Email, role, trạng thái không đổi ở đây (BR-U01-04; role, trạng thái có API riêng). */
    public static class UpdateRequest extends StrictRequest {
        @NotNull
        @Size(max = 300)
        public String displayName;
        @Size(max = 32)
        public String phoneNumber;
        /** Không gửi là giữ nguyên mã (BR-U01-105). */
        @Size(max = 32)
        public String studentCode;
        @NotNull
        public Long version;
    }

    public static class RoleRequest extends StrictRequest {
        @NotNull
        public Role role;
        @NotNull
        public Long version;
    }

    public static class StatusRequest extends StrictRequest {
        @NotNull
        public AccountStatus status;
        @NotNull
        public Long version;
    }

    @GetMapping
    public AccountViews.Page listAccounts(@AuthenticationPrincipal Actor actor,
                                  @RequestParam(required = false) Role role,
                                  @RequestParam(required = false) AccountStatus status,
                                  @RequestParam(required = false) String q,
                                  @RequestParam(defaultValue = "0") int page,
                                  @RequestParam(defaultValue = "20") int size) {
        return accountAdminService.listAccounts(actor, new AccountSearch(role, status, q, page, size));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public AccountViews.Detail createAccount(@AuthenticationPrincipal Actor actor,
                                      @RequestBody @Validated CreateRequest request) {
        request.rejectUnknownFields();
        return accountAdminService.createAccount(actor, request.email, request.displayName, request.role, request.studentCode);
    }

    @GetMapping("/{id}")
    public AccountViews.Detail loadAccount(@AuthenticationPrincipal Actor actor, @PathVariable UUID id) {
        return accountAdminService.loadAccount(actor, id);
    }

    @PatchMapping("/{id}")
    public AccountViews.Detail updateAccount(@AuthenticationPrincipal Actor actor, @PathVariable UUID id,
                                      @RequestBody @Validated UpdateRequest request) {
        request.rejectUnknownFields();
        return accountAdminService.updateAccount(actor, id, request.displayName, request.phoneNumber, request.studentCode,
                request.version);
    }

    @PutMapping("/{id}/role")
    public AccountViews.Detail changeRole(@AuthenticationPrincipal Actor actor, @PathVariable UUID id,
                                          @RequestBody @Validated RoleRequest request) {
        request.rejectUnknownFields();
        return accountAdminService.changeRole(actor, id, request.role, request.version);
    }

    @PutMapping("/{id}/status")
    public AccountViews.Detail changeStatus(@AuthenticationPrincipal Actor actor, @PathVariable UUID id,
                                            @RequestBody @Validated StatusRequest request) {
        request.rejectUnknownFields();
        return accountAdminService.changeStatus(actor, id, request.status, request.version);
    }

    @PostMapping("/imports:validate")
    public AccountImportService.ImportResult validateImport(@AuthenticationPrincipal Actor actor,
                                                            @RequestParam("file") MultipartFile file) {
        return accountImportService.validate(actor, readBytes(file));
    }

    @PostMapping("/imports:commit")
    public AccountImportService.ImportResult commitImport(@AuthenticationPrincipal Actor actor,
                                                          @RequestParam("file") MultipartFile file) {
        return accountImportService.commit(actor, readBytes(file));
    }

    /** Nhận Excel .xlsx và CSV cũ, tối đa 1 MB. */
    private static byte[] readBytes(MultipartFile file) {
        String name = file.getOriginalFilename() == null ? "" : file.getOriginalFilename().toLowerCase(Locale.ROOT);
        if (!name.endsWith(".xlsx") && !name.endsWith(".csv")) {
            throw ApiException.createBadRequest("IMPORT_FILE_TYPE", "Chỉ nhận tệp .xlsx hoặc .csv");
        }
        if (file.getSize() > AccountImportService.MAX_BYTES) {
            throw ApiException.createBadRequest("IMPORT_FILE_TOO_LARGE", "Tệp nhập vượt 1 MB");
        }
        try {
            return file.getBytes();
        } catch (IOException e) {
            throw ApiException.createBadRequest("IMPORT_FILE_UNREADABLE", "Không đọc được tệp nhập");
        }
    }
}
