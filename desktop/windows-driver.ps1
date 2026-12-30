# Invoked from the packaged app. Device strings from Windows remain data.
$ErrorActionPreference = 'Stop'

function Get-MissingController {
  param([string[]]$Supported)
  $devices = Get-CimInstance -ClassName Win32_PnPEntity -Filter "ConfigManagerErrorCode = 28 AND Present = TRUE"
  foreach ($device in $devices) {
    if ($device.Name -match 'bootloader|DFU|[-_ ]BL\b|debug|console|GPS|GNSS|JTAG|gimbal') { continue }
    foreach ($id in $device.HardwareID) {
      if ($id -notmatch '^USB\\VID_([a-f0-9]{4})&PID_([a-f0-9]{4})(?:&REV_[a-f0-9]{4})?(?:&MI_00)?$') { continue }
      $key = $Matches[1] + ':' + $Matches[2]
      if ($Supported -contains $key) {
        [pscustomobject]@{ Key=$key; HardwareID=$id; Instance=$device.DeviceID }
      }
    }
  }
}

function Select-ControllerDriver {
  param($Updates, $Ids)
  $matchesByDate = foreach ($update in $Updates) {
    if ($update.Type -eq 2 -and $Ids -contains $update.DriverHardwareID -and
        !$update.IsHidden -and !$update.IsInstalled -and !$update.IsBeta -and
        $update.EulaAccepted -and !$update.InstallationBehavior.CanRequestUserInput) {
      $update
    }
  }
  $matchesByDate | Sort-Object DriverVerDate -Descending | Select-Object -First 1
}

function Install-ControllerDriver {
  param([string]$Key)
  $devices = @(Get-MissingController @($Key))
  if (!$devices.Count) { return 10 }
  $session = New-Object -ComObject Microsoft.Update.Session
  $session.ClientApplicationID = 'Aerovhyn GCS'
  $search = $session.CreateUpdateSearcher()
  $result = $search.Search("IsInstalled=0 and Type='Driver' and IsHidden=0")
  if ($result.ResultCode -ne 2) { return 15 }
  $driver = Select-ControllerDriver $result.Updates $devices.HardwareID
  if (!$driver) { return 11 }
  $collection = New-Object -ComObject Microsoft.Update.UpdateColl
  [void]$collection.Add($driver)
  if (!$driver.IsDownloaded) {
    $download = $session.CreateUpdateDownloader()
    $download.Updates = $collection
    if ($download.Download().ResultCode -ne 2) { return 12 }
  }
  $present = @(Get-MissingController @($Key) | Where-Object {
    $devices.Instance -contains $_.Instance -and $_.HardwareID -eq $driver.DriverHardwareID
  })
  if (!$present.Count) { return 10 }
  $installer = $session.CreateUpdateInstaller()
  $installer.Updates = $collection
  $result = $installer.Install()
  if ($result.ResultCode -ne 2) { return 13 }
  if ($result.RebootRequired) { return 14 }
  return 0
}

function Get-DfuDevices {
  param([string[]]$SupportedDfu = @('0483:df11'))
  $serialServices = @('usbser','ftdibus','ftser2k','silabser','ch341ser_a64','ser2pl')
  $devices = Get-CimInstance -ClassName Win32_PnPEntity -Filter "Present = TRUE"
  $seen = @{}
  foreach ($device in $devices) {
    $instance = [string]$device.DeviceID
    if (!$instance -or $seen.ContainsKey($instance)) { continue }
    $pnpClass = if ($device.PNPClass) { [string]$device.PNPClass } else { '' }
    if ($pnpClass -eq 'Ports') { continue }
    $name = if ($device.Name) { [string]$device.Name } else { '' }
    if ($name -match '\bCOM\d+\b|telemetry|radio|\bSiK\b|\bRFD\b|debug|console|GPS|GNSS|JTAG|gimbal') { continue }
    $service = if ($device.Service) { ([string]$device.Service).ToLower() } else { '' }
    if ($serialServices -contains $service) { continue }
    $matchedKey = ''
    $matchedIds = @()
    foreach ($id in @($device.HardwareID)) {
      if ($id -notmatch '^USB\\VID_([a-f0-9]{4})&PID_([a-f0-9]{4})(?:&REV_[a-f0-9]{4})?(?:&MI_00)?$') { continue }
      $candidate = ($Matches[1] + ':' + $Matches[2]).ToLower()
      if ($SupportedDfu -notcontains $candidate) { continue }
      if (!$matchedKey) { $matchedKey = $candidate }
      if ($candidate -eq $matchedKey) { $matchedIds += $id }
    }
    if (!$matchedKey) { continue }
    $seen[$instance] = $true
    $errorCode = [int]($device.ConfigManagerErrorCode)
    $driverState = 'incompatible'
    $needsSetup = $true
    $webUsb = $false
    if ($errorCode -eq 0 -and $service -eq 'winusb') {
      $driverState = 'ready'; $needsSetup = $false; $webUsb = $true
    } elseif ($errorCode -eq 28) {
      $driverState = 'missing'; $needsSetup = $true
    } elseif ($errorCode -eq 14) {
      $driverState = 'reboot-required'; $needsSetup = $false
    } elseif ($errorCode -ne 0) {
      $driverState = 'problem'; $needsSetup = ($errorCode -eq 52)
    }
    $provider = ''; $version = ''; $inf = ''; $isSigned = $null
    try {
      $esc = $instance.Replace('\', '\\').Replace("'", "\'")
      $signed = Get-CimInstance -ClassName Win32_PnPSignedDriver -Filter "DeviceID = '$esc'" -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($signed) {
        if ($signed.DriverProviderName) { $provider = [string]$signed.DriverProviderName }
        if ($signed.DriverVersion) { $version = [string]$signed.DriverVersion }
        if ($signed.InfName) { $inf = [string]$signed.InfName }
        if ($null -ne $signed.IsSigned) { $isSigned = [bool]$signed.IsSigned }
      }
    } catch {}
    $serial = ''
    $parts = $instance.Split('\')
    if ($parts.Length -ge 3) {
      $tail = $parts[$parts.Length - 1]
      if ($tail -and $tail -notmatch '&') { $serial = $tail }
    }
    [pscustomobject]@{
      Key = $matchedKey
      HardwareID = $matchedIds[0]
      HardwareIDs = $matchedIds
      Instance = $instance
      Name = $name
      Service = $service
      DriverProvider = $provider
      DriverVersion = $version
      DriverInf = $inf
      IsSigned = $isSigned
      ErrorCode = $errorCode
      DriverState = $driverState
      NeedsSetup = $needsSetup
      WebUsbAccessible = $webUsb
      SerialNumber = $serial
    }
  }
}

function Get-MissingDfuDevice {
  param([string[]]$SupportedDfu = @('0483:df11'))
  Get-DfuDevices -SupportedDfu $SupportedDfu | Where-Object { $_.NeedsSetup }
}

function Select-DfuDriver {
  param($Updates, $Ids)
  $candidates = foreach ($update in $Updates) {
    if ($update.Type -ne 2 -or !($Ids -contains $update.DriverHardwareID) -or
        $update.IsHidden -or $update.IsInstalled -or $update.IsBeta -or
        !$update.EulaAccepted -or $update.InstallationBehavior.CanRequestUserInput) { continue }
    $label = (([string]$update.Title) + ' ' + ([string]$update.Description))
    if ($label -match 'STTub30|libusb0|libusbK|USB Serial|\bCDC\b|COM Port|Serial Port') { continue }
    $rank = if ($label -match 'WinUSB') { 1 } else { 0 }
    [pscustomobject]@{ Update = $update; Rank = $rank; Date = $update.DriverVerDate }
  }
  ($candidates | Sort-Object -Property @{Expression='Rank';Descending=$true}, @{Expression='Date';Descending=$true} | Select-Object -First 1).Update
}

function Resolve-TargetDfu {
  param([string]$Key, [string]$InstanceId = '')
  $all = @(Get-DfuDevices -SupportedDfu @($Key))
  if ($InstanceId) {
    $all = @($all | Where-Object { $_.Instance -ieq $InstanceId })
  }
  return ,$all
}

function Search-DfuDriverMatch {
  param([string]$Key = '0483:df11', [string]$InstanceId = '')
  $targets = Resolve-TargetDfu -Key $Key -InstanceId $InstanceId
  if (!$targets.Count) { return 10 }
  if ($targets.Count -gt 1) { return 20 }
  $dev = $targets[0]
  if ($dev.DriverState -eq 'ready') { return 0 }
  if ($dev.DriverState -eq 'reboot-required') { return 14 }
  if ($dev.DriverState -eq 'problem' -and $dev.ErrorCode -ne 52) { return 21 }
  try {
    $session = New-Object -ComObject Microsoft.Update.Session
    $session.ClientApplicationID = 'Aerovhyn GCS'
    $search = $session.CreateUpdateSearcher()
    $result = $search.Search("IsInstalled=0 and Type='Driver' and IsHidden=0")
    if ($result.ResultCode -ne 2) { return 15 }
    $driver = Select-DfuDriver $result.Updates @($dev.HardwareIDs)
    if ($driver) { return 30 }
    return 11
  } catch {
    return 15
  }
}

function Install-DfuWinUsbDriver {
  param([string]$Key = '0483:df11', [string]$InstanceId = '')
  $targets = Resolve-TargetDfu -Key $Key -InstanceId $InstanceId
  if (!$targets.Count) { return 10 }
  if ($targets.Count -gt 1) { return 20 }
  $dev = $targets[0]
  if ($dev.DriverState -eq 'ready') { return 0 }
  if ($dev.DriverState -eq 'reboot-required') { return 14 }
  if ($dev.DriverState -eq 'problem' -and $dev.ErrorCode -ne 52) { return 21 }
  $targetInstance = $dev.Instance
  $targetIds = @($dev.HardwareIDs)
  $wuAttempted = $false
  try {
    $session = New-Object -ComObject Microsoft.Update.Session
    $session.ClientApplicationID = 'Aerovhyn GCS'
    $search = $session.CreateUpdateSearcher()
    $result = $search.Search("IsInstalled=0 and Type='Driver' and IsHidden=0")
    if ($result.ResultCode -eq 2) {
      $driver = Select-DfuDriver $result.Updates $targetIds
      if ($driver) {
        $wuAttempted = $true
        $collection = New-Object -ComObject Microsoft.Update.UpdateColl
        [void]$collection.Add($driver)
        if (!$driver.IsDownloaded) {
          $download = $session.CreateUpdateDownloader()
          $download.Updates = $collection
          if ($download.Download().ResultCode -ne 2) { return 12 }
        }
        $still = Resolve-TargetDfu -Key $Key -InstanceId $targetInstance
        if (!$still.Count -or !($still[0].HardwareIDs -contains $driver.DriverHardwareID)) { return 10 }
        $installer = $session.CreateUpdateInstaller()
        $installer.Updates = $collection
        $res = $installer.Install()
        if ($res.ResultCode -ne 2) { return 13 }
        if ($res.RebootRequired) { return 14 }
      }
    }
  } catch {
    # Fall through to non-destructive PnP rescan and outcome check.
  }
  try {
    $null = & pnputil.exe /scan-devices 2>$null
    Start-Sleep -Seconds 2
  } catch {}
  $after = Resolve-TargetDfu -Key $Key -InstanceId $targetInstance
  if (!$after.Count) { return 10 }
  if ($after[0].DriverState -eq 'ready') { return 0 }
  if ($after[0].DriverState -eq 'reboot-required') { return 14 }
  if ($after[0].DriverState -eq 'incompatible') { return 18 }
  if ($wuAttempted) { return 18 }
  return 17
}
