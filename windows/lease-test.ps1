param(
    [Parameter(Mandatory)]
    [string]$Executable
)

$ErrorActionPreference = 'Stop'
$path = (Resolve-Path -LiteralPath $Executable).ProviderPath

foreach ($name in 'Local\PetCursor.Windows.RunLease', 'Local\CatCursor.Windows.RunLease') {
    $created = $false
    $lease = [System.Threading.EventWaitHandle]::new(
        $false, [System.Threading.EventResetMode]::ManualReset, $name, [ref]$created)
    try {
        if (!$created) { throw "Для проверки закрой работающий PetCursor или CatCursor." }
        $recovery = Start-Process -FilePath $path -ArgumentList '--restore-cursor' -PassThru
        try {
            if (!$recovery.WaitForExit(5000)) {
                $recovery.Kill()
                $recovery.WaitForExit()
                throw "Истекло время ожидания: $name"
            }
            if ($recovery.ExitCode -ne 2) {
                throw "Восстановление должно завершаться с кодом 2 при занятом lease $name. Получен код $($recovery.ExitCode)."
            }
        } finally {
            $recovery.Dispose()
        }
    } finally {
        $lease.Dispose()
    }
}

Write-Output 'PetCursor оставляет курсор без изменений при занятом lease.'
