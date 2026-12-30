$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-driver.ps1"
$target = 'USB\VID_2DAE&PID_1058&MI_00'
$dfu1 = 'USB\VID_0483&PID_DF11\3756335A3236'
$dfu2 = 'USB\VID_0483&PID_DF11\ABCDEF012345'
$dfuHwRev = 'USB\VID_0483&PID_DF11&REV_2200'
$dfuHw = 'USB\VID_0483&PID_DF11'
$script:mode = 'serial'

function Get-CimInstance($ClassName, $Filter) {
  if ($ClassName -eq 'Win32_PnPSignedDriver') { return $null }
  if ($script:mode -eq 'serial') {
    if ($Filter -notmatch '28' -or $Filter -notmatch 'Present') { throw 'Wrong device filter' }
    foreach ($id in @($target, 'USB\VID_2DAE&PID_1058&MI_02', 'USB\VID_9999&PID_1058')) {
      [pscustomobject]@{ Name='USB Serial'; HardwareID=@($id); DeviceID=$id; PNPClass='Ports'; Service='usbser'; ConfigManagerErrorCode=28 }
    }
    [pscustomobject]@{ Name='CubeOrange-BL'; HardwareID=@($target); DeviceID='loader'; PNPClass='Ports'; Service=''; ConfigManagerErrorCode=28 }
    return
  }
  if ($script:mode -eq 'dfu-mixed') {
    # Serial, telemetry, and non-DFU devices must be ignored.
    [pscustomobject]@{ Name='RadioLink COM3'; HardwareID=@('USB\VID_8836&PID_1717'); DeviceID='USB\VID_8836&PID_1717\1'; PNPClass='Ports'; Service='usbser'; ConfigManagerErrorCode=0 }
    [pscustomobject]@{ Name='SiK Telemetry Radio'; HardwareID=@($dfuHw); DeviceID='USB\VID_0483&PID_DF11\RAD'; PNPClass='USBDevice'; Service='winusb'; ConfigManagerErrorCode=0 }
    [pscustomobject]@{ Name='STM32 VCP'; HardwareID=@('USB\VID_0483&PID_5740'); DeviceID='USB\VID_0483&PID_5740\VCP'; PNPClass='Ports'; Service='usbser'; ConfigManagerErrorCode=0 }
    # Duplicate HardwareID entries must collapse to one device instance.
    [pscustomobject]@{ Name='STM32 BOOTLOADER'; HardwareID=@($dfuHwRev, $dfuHw); DeviceID=$dfu1; PNPClass='USBDevice'; Service=$script:dfu1Service; ConfigManagerErrorCode=$script:dfu1Code }
    [pscustomobject]@{ Name='STM Device in DFU Mode'; HardwareID=@($dfuHw); DeviceID=$dfu2; PNPClass='USB'; Service='sttub30'; ConfigManagerErrorCode=0 }
  }
}

$devices = @(Get-MissingController @('2dae:1058'))
if ($devices.Count -ne 1 -or $devices[0].HardwareID -ne $target) { throw 'Wrong USB target' }

function Update($id, $date, $title = 'Controller Driver') {
  [pscustomobject]@{
    Type = 2
    DriverHardwareID = $id
    DriverVerDate = $date
    Title = $title
    Description = $title
    EulaAccepted = $true
    IsHidden = $false
    IsInstalled = $false
    IsBeta = $false
    InstallationBehavior = @{ CanRequestUserInput = $false }
    IsDownloaded = $false
  }
}

$drivers = @((Update $target 1), (Update 'USB\Class_02' 4), (Update $target 2))
if ((Select-ControllerDriver $drivers $devices.HardwareID).DriverVerDate -ne 2) { throw 'Wrong update' }
if (Select-ControllerDriver $drivers @('other')) { throw 'Unrelated driver selected' }

$mockSession = [pscustomobject]@{ ClientApplicationID = '' }
$mockSession | Add-Member ScriptMethod CreateUpdateSearcher {
  $s = [pscustomobject]@{}
  $s | Add-Member ScriptMethod Search { return @{ ResultCode = 2; Updates = $drivers } }
  return $s
}
$mockSession | Add-Member ScriptMethod CreateUpdateDownloader {
  $s = [pscustomobject]@{ Updates = $null }
  $s | Add-Member ScriptMethod Download { return @{ ResultCode = 2 } }
  return $s
}
$mockSession | Add-Member ScriptMethod CreateUpdateInstaller {
  $s = [pscustomobject]@{ Updates = $null }
  $s | Add-Member ScriptMethod Install {
    if ($this.Updates.Count -ne 1) { throw 'Wrong driver count installed' }
    if ($script:mode -eq 'dfu-mixed') {
      $script:dfu1Service = 'winusb'
      $script:dfu1Code = 0
      return @{ ResultCode = 2; RebootRequired = $false }
    }
    if ($this.Updates[0].DriverVerDate -ne 2) { throw 'Wrong driver installed' }
    return @{ ResultCode = 2; RebootRequired = $true }
  }
  return $s
}
function New-Object($ComObject) {
  if ($ComObject -eq 'Microsoft.Update.Session') { return $mockSession }
  if ($ComObject -eq 'Microsoft.Update.UpdateColl') { return ,([System.Collections.ArrayList]::new()) }
  throw 'Unexpected COM object'
}

if ((Install-ControllerDriver '2dae:1058') -ne 14) { throw 'Expected reboot request' }
if ((Install-ControllerDriver '1234:4567') -ne 10) { throw 'Expected disconnected' }
$drivers = @()
if ((Install-ControllerDriver '2dae:1058') -ne 11) { throw 'Expected no match' }

# DFU detection and WinUSB driver selection tests.
$script:mode = 'dfu-mixed'
$script:dfu1Service = ''
$script:dfu1Code = 28

$dfuDevices = @(Get-DfuDevices @('0483:df11'))
if ($dfuDevices.Count -ne 2) { throw "Expected 2 DFU devices, got $($dfuDevices.Count)" }
if ($dfuDevices[0].Instance -ne $dfu1 -or $dfuDevices[0].DriverState -ne 'missing') { throw 'Wrong DFU1 classification' }
if ($dfuDevices[1].Instance -ne $dfu2 -or $dfuDevices[1].DriverState -ne 'incompatible') { throw 'Wrong DFU2 classification' }

$dfuUpdates = @(
  (Update $dfuHw 10 'STMicroelectronics STTub30 DFU Driver'),
  (Update $dfuHw 5 'WinUSB DFU Device Driver'),
  (Update 'USB\VID_2DAE&PID_1058' 20 'WinUSB Unrelated')
)
$chosenDfu = Select-DfuDriver $dfuUpdates @($dfuHwRev, $dfuHw)
if (!$chosenDfu -or $chosenDfu.Title -notmatch 'WinUSB DFU') { throw 'Expected WinUSB DFU driver and skip STTub30' }

$drivers = $dfuUpdates
if ((Search-DfuDriverMatch -Key '0483:df11') -ne 20) { throw 'Expected ambiguous multiple device refusal' }
if ((Search-DfuDriverMatch -Key '0483:df11' -InstanceId $dfu1) -ne 30) { throw 'Expected driver match found' }
if ((Install-DfuWinUsbDriver -Key '0483:df11' -InstanceId $dfu1) -ne 0) { throw 'Expected WinUSB install success' }
if ((Search-DfuDriverMatch -Key '0483:df11' -InstanceId $dfu1) -ne 0) { throw 'Expected ready after install' }
$drivers = @()
if ((Search-DfuDriverMatch -Key '0483:df11' -InstanceId $dfu2) -ne 11) { throw 'Expected no WU match for dfu2' }

'PASS Windows driver and DFU workflows with mocked CIM and Update services'
