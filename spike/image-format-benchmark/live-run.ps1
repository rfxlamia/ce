<#
  Gate 2 live run of the issue #91 image-format experiment. A human runs this, in their own PowerShell session.
  It needs the human-written gate2-approval.json and a dedicated OpenRouter key. It prints no key.

  Order: offline checks, key metadata check, check-approval, the run (preflight first), analysis, cost reconciliation.
  Any failed check stops the script before the next step. At most the approved number of attempts is sent.
#>
$ErrorActionPreference = 'Continue'   # npx writes notices to stderr; every step checks its own exit code
Set-Location (Resolve-Path (Join-Path $PSScriptRoot '..\..'))
$exp = 'docs/journal/v0.0/samples/issue-91-image-export'
$cfg = "$exp/experiment.json"
$approvalPath = "$exp/gate2-approval.json"
$cli = 'spike/image-format-benchmark/cli.ts'

function Stop-Run([string]$reason) { Write-Host "STOP: $reason" -ForegroundColor Red; exit 2 }

if (-not [string]::IsNullOrEmpty($env:CI)) { Stop-Run 'the CI variable is set; this script is for a human session' }
if (-not (Test-Path $approvalPath)) { Stop-Run "$approvalPath is missing; it is written by a human" }
$approval = Get-Content $approvalPath -Raw | ConvertFrom-Json
if ($approval.gate -ne 2) { Stop-Run 'the approval file is not a Gate 2 file' }

Write-Host '== 1. offline checks (no request)'
npx tsx $cli check-approval --config $cfg --approval $approvalPath
if ($LASTEXITCODE -ne 0) { Stop-Run 'check-approval failed' }
$manifest = Get-Content "$exp/variants/manifest.json" -Raw | ConvertFrom-Json
$bad = @($manifest.variants | Where-Object { -not (Test-Path "$exp/variants/$($_.file)") -or ((Get-FileHash "$exp/variants/$($_.file)" -Algorithm SHA256).Hash.ToLower() -ne $_.sha256) })
if ($bad.Count -gt 0) { Stop-Run "variant files differ from the manifest: $($bad.file -join ', ')" }
Write-Host "variants match the manifest: $($manifest.variants.Count) files"
$staleRuns = @(Get-ChildItem "$exp/runs" -Recurse -Filter samples.jsonl -ErrorAction SilentlyContinue)
if ($staleRuns.Count -gt 0) { Stop-Run 'a live run already exists; a second live run needs a separate authorization' }

Write-Host '== 2. the key (never printed)'
$weSetTheKey = $false
if ([string]::IsNullOrEmpty($env:OPENROUTER_API_KEY)) {
  $secure = Read-Host 'OPENROUTER_API_KEY (dedicated key with the credit limit)' -AsSecureString
  $env:OPENROUTER_API_KEY = [System.Net.NetworkCredential]::new('', $secure).Password
  $weSetTheKey = $true
}
if ([string]::IsNullOrEmpty($env:OPENROUTER_API_KEY)) { Stop-Run 'OPENROUTER_API_KEY is missing' }
Write-Host 'OPENROUTER_API_KEY is set'
$headers = @{ Authorization = "Bearer $env:OPENROUTER_API_KEY" }
$before = (Invoke-RestMethod -Uri 'https://openrouter.ai/api/v1/key' -Headers $headers).data
Write-Host ("key metadata: limit={0} limit_reset={1} limit_remaining={2} usage={3} is_management_key={4}" -f $before.limit, $(if ($null -eq $before.limit_reset) { 'null' } else { $before.limit_reset }), $before.limit_remaining, $before.usage, $before.is_management_key)
if ($before.is_management_key) { Stop-Run 'use a regular dedicated key, not a management key' }
if ($null -eq $before.limit) { Stop-Run 'the key has no credit limit' }
if ([math]::Abs([double]$before.limit - [double]$approval.providerKeyLimitUsd) -gt 1e-9) { Stop-Run "the key limit $($before.limit) differs from providerKeyLimitUsd $($approval.providerKeyLimitUsd) in the approval file" }
if ($null -ne $before.limit_reset) { Stop-Run "the key resets ($($before.limit_reset)); the approval assumes no reset" }
if ([double]$before.limit_remaining -lt [double]$approval.maxTotalCostUsd) { Stop-Run "the key has only $($before.limit_remaining) USD left, below maxTotalCostUsd $($approval.maxTotalCostUsd)" }

Write-Host '== 3. the live run: preflight first, then the scheduled requests, at most the approved attempts'
$logFile = Join-Path $env:TEMP 'ce91-live-run.log'
npx tsx $cli run --config $cfg --approval $approvalPath 2>&1 | Tee-Object -FilePath $logFile
$runExit = $LASTEXITCODE
Write-Host "run exit code: $runExit (0 = completed, 1 = stopped by a guard, 2 and 3 = refused before any request)"

Write-Host '== 4. locate the result'
$samples = Get-ChildItem "$exp/runs" -Recurse -Filter samples.jsonl -ErrorAction SilentlyContinue | Sort-Object LastWriteTime | Select-Object -Last 1
if ($null -eq $samples) { Write-Host 'no samples.jsonl was written' } else {
  Write-Host $samples.FullName
  Write-Host '== 5. analysis (the run already wrote analysis.json and report.md; this regenerates them from samples.jsonl)'
  npx tsx $cli analyze --samples $samples.FullName
}

Write-Host '== 6. cost reconciliation'
$after = (Invoke-RestMethod -Uri 'https://openrouter.ai/api/v1/key' -Headers $headers).data
$provider = [double]$after.usage - [double]$before.usage
Write-Host ("provider: usage before={0} after={1} difference={2} USD; limit_remaining now={3}" -f $before.usage, $after.usage, [math]::Round($provider, 8), $after.limit_remaining)
if ($null -ne $samples) {
  $records = Get-Content $samples.FullName | Select-Object -Skip 1 | ForEach-Object { $_ | ConvertFrom-Json }
  $usageBasis = ($records | Where-Object { $_.costBasis -eq 'usage' } | Measure-Object costUsd -Sum).Sum
  $boundBasis = ($records | Where-Object { $_.costBasis -eq 'bound' } | Measure-Object costUsd -Sum).Sum
  $total = [double]$usageBasis + [double]$boundBasis
  Write-Host ("benchmark: usage-based={0} USD, charged at the bound (failures)={1} USD, total accounted={2} USD" -f $usageBasis, $boundBasis, $total)
  Write-Host ("attempts recorded: {0} (cap {1})" -f $records.Count, $approval.maxRequests)
}

if ($weSetTheKey) { Remove-Item Env:OPENROUTER_API_KEY; Write-Host 'the key was removed from this session' }
Write-Host 'Now delete or disable the dedicated key in the OpenRouter dashboard.'
exit $runExit
