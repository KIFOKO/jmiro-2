$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Windows.Forms,System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class JmiroInput {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags,int x,int y,int data,int extra);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
"@
[void][JmiroInput]::SetProcessDPIAware()
$dir = Join-Path $env:RUNNER_TEMP "jmiro-test"
New-Item $dir -ItemType Directory -Force | Out-Null
$env:JMIRO_DATA = $dir
$env:HOST = "127.0.0.1"
$env:PORT = "8787"
$env:WEBVIEW2_USER_DATA_FOLDER = "$dir\webview"
$server = Start-Process node -ArgumentList "server/server.mjs" -PassThru -RedirectStandardOutput "$dir\server.log"
$app = Start-Process ".\src-tauri\target\release\jmiro-2.exe" -PassThru
function Get-JmiroNodes {
  $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
}
function Find-JmiroNode([string]$name) {
  for($i=0;$i -lt 35;$i++) {
    $result = Get-JmiroNodes | Where-Object { $_.Current.Name -like "$name*" -and !$_.Current.IsOffscreen -and $_.Current.ControlType.ProgrammaticName -in @("ControlType.Button","ControlType.Edit","ControlType.Text") } | Select-Object -First 1
    if ($result) {return $result}
    Start-Sleep -Milliseconds 250
  }
  throw "Missing $name"
}
function Invoke-JmiroClick([string]$name) {
  $node = Find-JmiroNode $name
  $box = $node.Current.BoundingRectangle
  Write-Host "Found $name at $box"
  if ($node.Current.ControlType.ProgrammaticName -eq "ControlType.Button") {
    $node.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    Start-Sleep -Milliseconds 400
    return
  }
  if ($node.Current.IsKeyboardFocusable) {$node.SetFocus()}
  [void][JmiroInput]::SetCursorPos($box.Left+$box.Width/2,$box.Top+$box.Height/2)
  Start-Sleep -Milliseconds 120
  [JmiroInput]::mouse_event(2,0,0,0,0)
  [JmiroInput]::mouse_event(4,0,0,0,0)
  Start-Sleep -Milliseconds 350
}
function Send-JmiroKeys([string]$keys) {
  [System.Windows.Forms.SendKeys]::SendWait($keys)
  Start-Sleep -Milliseconds 350
}
try {
  Start-Sleep -Seconds 4
  $app.Refresh()
  [void][JmiroInput]::SetForegroundWindow($app.MainWindowHandle)
  $root = [System.Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
  Start-Sleep -Seconds 1
  $code = ((Get-Content "$dir\server.log" | Where-Object {$_ -like 'Admin code:*'}) -split ' ')[-1]
  if($code.Length -lt 40){throw 'No bootstrap code'}
  Invoke-JmiroClick "Jmiro 2"
  Invoke-JmiroClick "Общие доски"
  Invoke-JmiroClick "Сервер"
  Send-JmiroKeys "{TAB}Windows{TAB}"
  Send-JmiroKeys $code
  Send-JmiroKeys "{ENTER}"
  Invoke-JmiroClick "Название доски"
  Send-JmiroKeys "Together{ENTER}"
  [void](Find-JmiroNode 'Together')
  [void](Find-JmiroNode 'Подключено')
  Send-JmiroKeys "n"
  [void][JmiroInput]::SetCursorPos(435,350)
  [JmiroInput]::mouse_event(2,0,0,0,0)
  [JmiroInput]::mouse_event(4,0,0,0,0)
  Start-Sleep -Milliseconds 400
  Send-JmiroKeys "WindowsTest^{ENTER}"
  Start-Sleep -Seconds 1
  node -e "const db=new (require('node:sqlite').DatabaseSync)(process.env.JMIRO_DATA+'/boards.sqlite'); if(!db.prepare('select blocks from boards').get().blocks.includes('WindowsTest'))process.exit(1)"
  if($LASTEXITCODE){throw 'Server did not receive card'}
  $server.Kill()
  [void](Find-JmiroNode 'Нет связи · просмотр')
  Write-Host "PASS Windows application, connection, shared edit, disconnection"
} catch {
  Get-JmiroNodes | ForEach-Object { if(!$_.Current.IsPassword){Write-Host $_.Current.ControlType.ProgrammaticName $_.Current.Name $_.Current.BoundingRectangle} }
  throw
} finally {
  if(!$app.HasExited){$app.Kill()}
  if(!$server.HasExited){$server.Kill()}
}
