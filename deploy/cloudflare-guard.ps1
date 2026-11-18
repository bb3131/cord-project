# Duckie: Cloudflare arkasında kaynak sunucuyu gizleme ve koruma (Windows VDS)
#
# Ne yapar:
#   1) Cloudflare'in güncel IP aralıklarını resmi adresten indirir.
#   2) nginx için cloudflare-real-ip.conf üretir: nginx, ziyaretçinin gerçek IP'sini CF-Connecting-IP
#      başlığından alır (yalnızca istek gerçekten Cloudflare'den geliyorsa). Böylece hız sınırları
#      Cloudflare'e değil gerçek saldırgana uygulanır.
#   3) -Firewall verilirse: 80 ve 443 portlarına yalnızca Cloudflare'den gelen bağlantılara izin veren
#      Windows Güvenlik Duvarı kuralı kurar. Saldırgan sunucunun gerçek IP'sini bulsa bile
#      Cloudflare'i atlayıp doğrudan saldıramaz.
#
# Kullanım (yönetici PowerShell'de):
#   .\cloudflare-guard.ps1 -NginxConfDir C:\nginx\conf\duckie            # yalnızca nginx dosyası
#   .\cloudflare-guard.ps1 -NginxConfDir C:\nginx\conf\duckie -Firewall  # + güvenlik duvarı
#
# DİKKAT: -Firewall'ı ancak alan adın Cloudflare'de "Proxied" (turuncu bulut) durumundayken çalıştır;
# aksi halde siteye doğrudan bağlanan herkes engellenir. RDP (3389) gibi diğer portlara dokunulmaz.
# Cloudflare aralıkları nadiren değişir; bu betiği ayda bir Görev Zamanlayıcı ile çalıştırman önerilir.

param(
  [Parameter(Mandatory = $true)][string]$NginxConfDir,
  [switch]$Firewall
)
$ErrorActionPreference = 'Stop'

$v4 = (Invoke-WebRequest -UseBasicParsing 'https://www.cloudflare.com/ips-v4').Content -split "`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ }
$v6 = (Invoke-WebRequest -UseBasicParsing 'https://www.cloudflare.com/ips-v6').Content -split "`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ }
if ($v4.Count -lt 5) { throw 'Cloudflare IP listesi alınamadı; hiçbir şey değiştirilmedi.' }

New-Item -ItemType Directory -Force $NginxConfDir | Out-Null
$lines = @('# cloudflare-guard.ps1 tarafından üretildi: ' + (Get-Date -Format 'yyyy-MM-dd HH:mm'))
$lines += ($v4 + $v6 | ForEach-Object { "set_real_ip_from $_;" })
$lines += 'real_ip_header CF-Connecting-IP;'
$target = Join-Path $NginxConfDir 'cloudflare-real-ip.conf'
Set-Content -Path $target -Value $lines -Encoding ascii
Write-Host "nginx dosyası yazıldı: $target ($($v4.Count + $v6.Count) aralık)"

if ($Firewall) {
  # Windows'ta gelen bağlantılar varsayılan olarak engellidir ve engelleme kuralları izinlerden önce gelir.
  # Bu yüzden ayrı bir engelleme kuralı EKLENMEZ: yalnızca Cloudflare'e izin verilir ve 80/443'ü herkese
  # açan diğer izin kuralları kapatılır.
  Set-NetFirewallProfile -Profile Domain,Private,Public -DefaultInboundAction Block
  $name = 'Duckie - yalnizca Cloudflare (80,443)'
  Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  New-NetFirewallRule -DisplayName $name -Direction Inbound -Protocol TCP -LocalPort 80,443 -RemoteAddress ($v4 + $v6) -Action Allow | Out-Null

  $open = Get-NetFirewallRule -Direction Inbound -Action Allow -Enabled True | Where-Object { $_.DisplayName -ne $name } | Where-Object {
    $ports = ($_ | Get-NetFirewallPortFilter).LocalPort
    ($ports -contains '80') -or ($ports -contains '443') -or (($ports -contains 'Any') -and (($_ | Get-NetFirewallApplicationFilter).Program -match 'nginx'))
  }
  foreach ($rule in $open) {
    Write-Host "Herkese açık kural kapatılıyor: $($rule.DisplayName)"
    $rule | Disable-NetFirewallRule
  }
  Write-Host 'Güvenlik duvarı: 80/443 artık yalnızca Cloudflare adreslerine açık. RDP ve diğer portlara dokunulmadı.'
}
