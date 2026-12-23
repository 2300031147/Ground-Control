$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-driver.ps1"
$target = 'USB\VID_2DAE&PID_1058&MI_00'
function Get-CimInstance($ClassName,$Filter) {
  if ($Filter -notmatch '28' -or $Filter -notmatch 'Present') { throw 'Wrong device filter' }
  foreach ($id in @($target,'USB\VID_2DAE&PID_1058&MI_02','USB\VID_9999&PID_1058')) {
    [pscustomobject]@{ Name='USB Serial'; HardwareID=@($id); DeviceID=$id }
  }
  [pscustomobject]@{ Name='CubeOrange-BL'; HardwareID=@($target); DeviceID='loader' }
}
$devices = @(Get-MissingController @('2dae:1058'))
if ($devices.Count -ne 1 -or $devices[0].HardwareID -ne $target) {throw 'Wrong USB target'}
function Update($id,$date) {
  [pscustomobject]@{ Type=2;DriverHardwareID=$id; DriverVerDate=$date; EulaAccepted=$true;InstallationBehavior=@{CanRequestUserInput=$false}; IsDownloaded=$false }
}
$drivers=@((Update $target 1),(Update 'USB\Class_02' 4),(Update $target 2))
if ((Select-ControllerDriver $drivers $devices.HardwareID).DriverVerDate -ne 2) {throw 'Wrong update'}
if (Select-ControllerDriver $drivers @('other')) {throw 'Unrelated driver selected'}
$mockSession=[pscustomobject]@{ClientApplicationID=''}
$mockSession | Add-Member ScriptMethod CreateUpdateSearcher {
  $s=[pscustomobject]@{}
  $s | Add-Member ScriptMethod Search { return @{ ResultCode=2; Updates=$drivers } }
  return $s
}
$mockSession | Add-Member ScriptMethod CreateUpdateDownloader {
  $s=[pscustomobject]@{Updates=$null}
  $s | Add-Member ScriptMethod Download {return @{ResultCode=2}}
  return $s
}
$mockSession | Add-Member ScriptMethod CreateUpdateInstaller {
  $s=[pscustomobject]@{Updates=$null}
  $s | Add-Member ScriptMethod Install {
    if ($this.Updates.Count -ne 1 -or $this.Updates[0].DriverVerDate -ne 2) {throw 'Wrong driver installed'}
    return @{ResultCode=2;RebootRequired=$true}
  }
  return $s
}
function New-Object($ComObject) {
  if ($ComObject -eq 'Microsoft.Update.Session') {return $mockSession}
  if ($ComObject -eq 'Microsoft.Update.UpdateColl') {return ,([System.Collections.ArrayList]::new())}
  throw 'Unexpected COM object'
}
if ((Install-ControllerDriver '2dae:1058') -ne 14) {throw 'Expected reboot request'}
if ((Install-ControllerDriver '1234:4567') -ne 10) {throw 'Expected disconnected'}
$drivers=@()
if ((Install-ControllerDriver '2dae:1058') -ne 11) {throw 'Expected no match'}
'PASS Windows driver workflow with mocked CIM and Update services'
