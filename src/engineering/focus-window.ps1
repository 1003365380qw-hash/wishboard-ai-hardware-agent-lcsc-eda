# Windows EDA 4.1 exposes the simulation document in the project tree.
# Narrow the interaction to this project's own list items. No global mouse/keys.
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class WbHost {
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h,int cmd);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);
[StructLayout(LayoutKind.Sequential)]public struct Point {public int x,y;}
[DllImport("user32.dll")] public static extern IntPtr ChildWindowFromPointEx(IntPtr hwnd,Point p,uint flags);
[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr w,int t);
[DllImport("user32.dll")] public static extern bool ScreenToClient(IntPtr w,ref Point p);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr w,uint msg,int wp,int lp);
public static bool Hit(IntPtr root,int x,int y,bool open){
Point p=new Point{x=x,y=y};Point local=p;if(!ScreenToClient(root,ref local))return false;IntPtr w=ChildWindowFromPointEx(root,local,7);
if(GetAncestor(w,2)!=root||!ScreenToClient(w,ref p))return false;
int loc=p.x+(p.y<<16);
foreach(uint m in open ? new uint[]{512,513,514,515,514} : new uint[]{512,513,514}) if(!PostMessage(w,m,m==513||m==515?1:0,loc))return false;
return true;
}
}
'@
$null=[WbHost]::SetThreadDpiAwarenessContext([IntPtr](-4))
$u=[System.Windows.Automation.AutomationElement]
$prefix=$env:WB_REVIEW_PROJECT.Substring(0,$env:WB_REVIEW_PROJECT.LastIndexOf('.')).Replace('\','/')+' | '
for($try=0;$try -lt 15;$try++){
 $target=@(foreach($proc in Get-Process -Name lceda-pro | Where-Object MainWindowHandle){
   $u::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children,
     [System.Windows.Automation.PropertyCondition]::new($u::ProcessIdProperty,$proc.Id)) |
     Where-Object { $_.Current.Name.Replace('\','/').StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase) }
 })
 if($target.Count -eq 1){break}
 Start-Sleep -Milliseconds 250
}
if($target.Count -ne 1){exit 1}
$hwnd=[IntPtr]$target[0].Current.NativeWindowHandle
if([WbHost]::IsIconic($hwnd)){$null=[WbHost]::ShowWindowAsync($hwnd,9);Start-Sleep -Milliseconds 600}
$null=[WbHost]::SetForegroundWindow($hwnd)
if($env:WB_REVIEW_ACTION -ne 'sim'){exit 0}
$root=$u::FromHandle($hwnd)
function Find-WbRow($text){
 $root.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.PropertyCondition]::new($u::NameProperty,$text))|Where-Object { $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::ListItem }|Select-Object -First 1
}
function Open-WbRow($row){
 if(!$row -or $row.Current.IsOffscreen -or !$root.Current.Name.Replace('\','/').StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)){exit 2}
 $r=$row.Current.BoundingRectangle
 if($r.IsEmpty -or $r.Width -lt 8){exit 2}
 [WbHost]::Hit($hwnd,[int]($r.Left+$r.Width*.42),[int]($r.Top+$r.Height/2),$row.Current.Name -eq 'NGspice1')
}
for($step=0;$step -lt 16;$step++){
 $page=Find-WbRow 'NGspice1'
 if($page){
   $text=$page.FindFirst([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.PropertyCondition]::new($u::NameProperty,'NGspice1'))
   if(!(Open-WbRow $text)){exit 3}
   Start-Sleep -Milliseconds 680
   exit 0
 }
 $parent=Find-WbRow 'Simulation1'
 # A newly created Electron window can expose an earlier splash or start
 # page even after the editor API is ready. Refresh only this project.
 if($step -eq 3 -and !$parent){
   $null=[WbHost]::ShowWindowAsync($hwnd,6)
   Start-Sleep -Milliseconds 380
   $null=[WbHost]::ShowWindowAsync($hwnd,9)
   Start-Sleep -Milliseconds 620
   $root=$u::FromHandle($hwnd)
 }
 if((!$expanded -or $step -eq 9) -and $parent){
   $icon=$parent.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition) |
     Where-Object {$_.Current.ClassName -like '*extend-icon*'} | Select-Object -First 1
   if(!(Open-WbRow $icon)){exit 4}
   $expanded=$true
 }
 Start-Sleep -Milliseconds 250
}
exit 5
