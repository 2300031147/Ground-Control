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
