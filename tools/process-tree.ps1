<#
.SYNOPSIS
  Duckie süreç ağacını döker (Windows PowerShell 5.1 uyumlu).
.DESCRIPTION
  duckie.exe ve onun altındaki / ona ait tüm süreçleri (msedgewebview2.exe dahil) ağaç olarak yazar:
  PID, ParentProcessId, ad, WebView2 süreç türü (--type), --user-data-dir yolu, özel bellek ve
  gizli bilgileri maskelenmiş komut satırı. Duckie'nin bir parçası olmayan, ama Duckie'nin
  --user-data-dir klasörünü kullanan yetim msedgewebview2 süreçleri de "YETIM" olarak listelenir.
  Önce/sonra karşılaştırması için -OutFile ile düz metin çıktı alınabilir (her satır aynı biçimde).
.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\process-tree.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\process-tree.ps1 -OutFile once.txt
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\process-tree.ps1 -RootName notepad.exe
#>
[CmdletBinding()]
param(
  # Kök süreç adı; test için başka bir süreç verilebilir
  [string]$RootName = 'duckie.exe',
  [string]$OutFile,
  # Uzun komut satırları bu uzunlukta kesilir (0 = kesme)
  [int]$MaxCommandLength = 500
)

$ErrorActionPreference = 'Stop'

function Hide-Secrets([string]$text) {
  if (-not $text) { return '' }
  # anahtar=değer, --anahtar=değer, --anahtar değer ve URL sorgu parametrelerindeki gizli değerler
  $text = $text -replace '(?i)((?:token|secret|password|passwd|pwd|auth|authorization|bearer|api[-_]?key|key|session|cookie|signature|sig|credential)[a-z0-9_-]*\s*[=:]\s*)("[^"]*"|[^\s&"]+)', '$1***'
  $text = $text -replace '(?i)(--(?:[a-z0-9-]*(?:token|secret|password|key|auth|cookie|session)[a-z0-9-]*)\s+)("[^"]*"|\S+)', '$1***'
  $text = $text -replace '(?i)(bearer\s+)[a-z0-9._~+/=-]+', '$1***'
  return $text
}

function Get-Arg([string]$commandLine, [string]$name) {
  if (-not $commandLine) { return '' }
  $match = [regex]::Match($commandLine, '--' + [regex]::Escape($name) + '=("([^"]*)"|(\S+))')
  if (-not $match.Success) { return '' }
  if ($match.Groups[2].Success) { return $match.Groups[2].Value }
  return $match.Groups[3].Value
}

$all = @(Get-CimInstance -ClassName Win32_Process -Property ProcessId, ParentProcessId, Name, CommandLine, PrivatePageCount, CreationDate)
$byParent = @{}
foreach ($process in $all) {
  $key = [int]$process.ParentProcessId
  if (-not $byParent.ContainsKey($key)) { $byParent[$key] = New-Object System.Collections.ArrayList }
  [void]$byParent[$key].Add($process)
}

$lines = New-Object System.Collections.ArrayList
$seen = @{}
$userDataDirs = @{}

function Add-Tree($process, [int]$depth, [string]$tag) {
  if ($seen.ContainsKey([int]$process.ProcessId)) { return }
  $seen[[int]$process.ProcessId] = $true
  $commandLine = [string]$process.CommandLine
  $type = Get-Arg $commandLine 'type'
  if (-not $type -and $process.Name -ieq 'msedgewebview2.exe') { $type = 'browser' }
  $udf = Get-Arg $commandLine 'user-data-dir'
  if ($udf) { $userDataDirs[$udf] = $true }
  $privateMb = [math]::Round(([double]$process.PrivatePageCount) / 1MB, 1)
  $indent = ('  ' * $depth) + $(if ($depth -gt 0) { '└ ' } else { '' })
  [void]$lines.Add(('{0}{1}{2} pid={3} ppid={4} tur={5} ozelMB={6}' -f $tag, $indent, $process.Name, $process.ProcessId, $process.ParentProcessId, $(if ($type) { $type } else { '-' }), $privateMb))
  if ($udf) { [void]$lines.Add(('{0}{1}    user-data-dir: {2}' -f $tag, ('  ' * $depth), $udf)) }
  if ($commandLine) {
    $shown = Hide-Secrets $commandLine
    if ($MaxCommandLength -gt 0 -and $shown.Length -gt $MaxCommandLength) { $shown = $shown.Substring(0, $MaxCommandLength) + ' …' }
    [void]$lines.Add(('{0}{1}    komut: {2}' -f $tag, ('  ' * $depth), $shown))
  }
  $children = $byParent[[int]$process.ProcessId]
  if ($children) { foreach ($child in ($children | Sort-Object ProcessId)) { Add-Tree $child ($depth + 1) $tag } }
}

$roots = @($all | Where-Object { $_.Name -ieq $RootName } | Sort-Object ProcessId)
[void]$lines.Add(('# Duckie süreç ağacı  {0:yyyy-MM-dd HH:mm:ss}  kök={1}  Windows {2}' -f (Get-Date), $RootName, [Environment]::OSVersion.Version))
if ($roots.Count -eq 0) {
  [void]$lines.Add("# $RootName çalışmıyor.")
} else {
  # Yalnızca en üstteki kökler (bir kökün altındaki aynı adlı süreçler zaten ağaçta görünür)
  $rootIds = @{}
  foreach ($root in $roots) { $rootIds[[int]$root.ProcessId] = $true }
  foreach ($root in $roots) {
    if (-not $rootIds.ContainsKey([int]$root.ParentProcessId)) { Add-Tree $root 0 '' }
  }
}

# Duckie ağacının dışında kalan WebView2 süreçleri: aynı user-data-dir'i kullanıyorsa Duckie'ye aittir
$outside = @($all | Where-Object { $_.Name -ieq 'msedgewebview2.exe' -and -not $seen.ContainsKey([int]$_.ProcessId) })
$orphans = @($outside | Where-Object { $udf = Get-Arg ([string]$_.CommandLine) 'user-data-dir'; $udf -and ($userDataDirs.ContainsKey($udf) -or $udf -match '(?i)com\.duckie\.desktop') })
if ($orphans.Count -gt 0) {
  [void]$lines.Add('# Duckie ağacının DIŞINDA Duckie verisini kullanan WebView2 süreçleri:')
  $orphanIds = @{}
  foreach ($orphan in $orphans) { $orphanIds[[int]$orphan.ProcessId] = $true }
  foreach ($orphan in ($orphans | Sort-Object ProcessId)) {
    if (-not $orphanIds.ContainsKey([int]$orphan.ParentProcessId)) { Add-Tree $orphan 0 'YETIM ' }
  }
}

$webviewCount = @($all | Where-Object { $seen.ContainsKey([int]$_.ProcessId) -and $_.Name -ieq 'msedgewebview2.exe' }).Count
$totalMb = [math]::Round((($all | Where-Object { $seen.ContainsKey([int]$_.ProcessId) } | Measure-Object -Property PrivatePageCount -Sum).Sum) / 1MB, 1)
[void]$lines.Add(('# Özet: toplam süreç={0} msedgewebview2={1} yetim={2} toplamOzelMB={3} farkliUserDataDir={4}' -f $seen.Count, $webviewCount, $orphans.Count, $totalMb, $userDataDirs.Count))

$lines | ForEach-Object { Write-Output $_ }
if ($OutFile) {
  $lines | Out-File -FilePath $OutFile -Encoding utf8
  Write-Output "# Yazıldı: $OutFile"
}
