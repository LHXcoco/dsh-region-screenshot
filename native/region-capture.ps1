[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('keep', 'minimize')]
    [string]$Mode,

    [Parameter(Mandatory = $true)]
    [string]$OutputPath,

    [string]$Hint = 'Drag to capture a region  •  Esc to cancel',

    [string]$CancelPath = '',

    [int]$ParentPid = 0
)

$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = $utf8

try {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    Add-Type -Path (Join-Path $PSScriptRoot 'RegionCapture.cs') -ReferencedAssemblies @(
        'System.Windows.Forms',
        'System.Drawing'
    )
    $code = [DshRegionScreenshot.RegionCapture]::Run($Mode, $OutputPath, $Hint, $ParentPid, $CancelPath)
    exit $code
}
catch {
    [Console]::Error.WriteLine($_.Exception.ToString())
    exit 1
}
