# Dot-source từ thư mục gốc repo trước khi chạy script NFR hoặc scripts/e2e trên stack systest:
#   . scripts/nfr/systest/e2e-env.ps1
# Chỉ nạp các biến script cần; in tên biến, không in giá trị.
$stateDir = if ($env:NFR_STATE_DIR) { $env:NFR_STATE_DIR } else { Join-Path $PSScriptRoot '..\..\..\.tmp\systemtest' }
$envFile = Join-Path $stateDir 'stack.env'
$wanted = @('U01_BOOTSTRAP_ADMIN_EMAIL', 'TEST_ACCOUNT_PASSWORD')
foreach ($line in Get-Content -LiteralPath $envFile) {
    if ($line -match '^\s*#' -or $line -notmatch '=') { continue }
    $parts = $line.Split('=', 2)
    if ($wanted -contains $parts[0]) { [Environment]::SetEnvironmentVariable($parts[0], $parts[1], 'Process') }
}
$env:E2E_BASE_URL = 'http://localhost:49088'
$env:E2E_MAILPIT_URL = 'http://localhost:49025'
Write-Output "Set: E2E_BASE_URL E2E_MAILPIT_URL $($wanted -join ' ')"
