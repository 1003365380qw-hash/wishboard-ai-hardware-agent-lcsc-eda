using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

// Only included by desktop/build.ps1 -Smoke. Exercises the real native window and its own service.
internal sealed partial class Workstation
{
    static readonly string Log = Path.Combine(Bin,"smoke.txt");
    // Optional, isolated capture of the live diagram, waveforms and router for visual regression.
    static readonly string Reel = Environment.GetEnvironmentVariable("WISHBOARD_CAPTURE")=="1"
        ? Path.Combine(Bin, "frames-" + DateTime.UtcNow.ToString("yyyyMMddHHmmss")) : null;
    bool capturing;
    async Task CaptureFlow()
    {
        if (Reel == null) return;
        Directory.CreateDirectory(Reel);
        File.AppendAllText(Log,Path.GetFileName(Reel)+"\n");
        capturing = true;
        var clock = System.Diagnostics.Stopwatch.StartNew();
        while (capturing && !closing && clock.ElapsedMilliseconds<25000) {
            var frame = Path.Combine(Reel,clock.ElapsedMilliseconds.ToString("D6")+".png");
            using (var file=File.Create(frame))
                await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,file);
            await Task.Delay(12);
        }
    }
    void FinishSmoke(string message, bool ok)
    {
        File.AppendAllText(Log,message + "\n");
        Environment.ExitCode = ok ? 0 : 1;
        busy = false;
        Close();
    }

    async Task Expect(string expression, string name, int timeout = 8000)
    {
        for (int time = 0; time < timeout; time+=100) {
            if (await view.ExecuteScriptAsync("Boolean(" + expression + ")") == "true") {
                File.AppendAllText(Log,name + " OK\n");
                return;
            }
            await Task.Delay(100);
        }
        await Screenshot("failed");
        throw new Exception(name + " failed");
    }

    async Task Screenshot(string name)
    {
        await Task.Delay(300);
        using(var file=File.Create(Path.Combine(Bin,name+".png"))) {
            await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,file);
        }
    }

    async void RunSmoke()
    {
        File.WriteAllText(Log,home.AbsoluteUri + "\n");
        try {
            await Expect("document.body.classList.contains('welcome') && !document.getElementById('files').hidden && document.querySelector('#mode.on')", "desktop");
            await Expect("document.querySelector('#engine + #quota svg') && !document.querySelector('.topbar #quota')","account ring");
            await Screenshot("welcome");
            await view.ExecuteScriptAsync("document.getElementById('engine').click()");
            await Expect("document.querySelector('#modelMenu:not([hidden]) [data-pick=model]') && !document.getElementById('modal').open","model menu");
            await Screenshot("models");
            if (await view.ExecuteScriptAsync("!!document.querySelector('.effort-row:enabled')")=="true") {
                await view.ExecuteScriptAsync("document.querySelector('.effort-row').click()");
                await Expect("document.querySelector('[data-pick=depth][aria-checked=true]')","reasoning effort");
                await Screenshot("effort");
                await view.ExecuteScriptAsync("document.querySelector('[data-pick=depth][aria-checked=true]').click()");
            } else await view.ExecuteScriptAsync("document.querySelector('[data-pick=model]').click()");
            await Expect("document.querySelector('#modelMenu[hidden]') && localStorage.getItem('wb.agent')","immediate model preference");
            await view.ExecuteScriptAsync("document.getElementById('mode').click()");
            await Expect("document.querySelector('[data-act=switchMode][data-value=chat]')","mode menu");
            await view.ExecuteScriptAsync("document.querySelector('[data-act=switchMode][data-value=chat]').click();document.getElementById('mode').click();document.querySelector('[data-act=switchMode][data-value=agent]').click();document.querySelector('.topbar [data-act=projects]').click()");
            await Expect("document.querySelector('[data-act=demo][data-value=atelier]')","projects");
            await view.ExecuteScriptAsync("document.querySelector('[data-act=demo][data-value=atelier]').click()");
            await Expect("document.querySelector('#nextAction [data-value=engineering]') && document.getElementById('boardwrap') && !document.getElementById('workspace').inert","project and engineering action",16000);
            await Screenshot("workspace");
            await CheckProduct("product");
            await view.ExecuteScriptAsync("document.querySelector('[data-act=phase][data-value=concept]').click()");
            await Expect("document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight","window fit");
            if (Environment.GetCommandLineArgs().Contains("--engineering")) {
                await view.ExecuteScriptAsync("document.querySelector('#nextAction [data-value=engineering]').click()");
                await Expect("document.querySelector('.live-sheet')","placing symbols",25000);
                await Expect("document.querySelector('.live-sheet [data-draw]')","pin connections",100000);
                var recording = CaptureFlow();
                await Screenshot("wiring");
                await Expect("document.querySelector('.live-plots')","pre-layout simulation",20000);
                await Screenshot("pre-route");
                await Expect("document.querySelector('.page-pcb .live-pcb')","routing",18000);
                await Screenshot("routing");
                await Expect("document.querySelector('.page-shell img')","enclosure",16000);
                await Expect("document.querySelector('.page-check .live-pcb')","verification",18000);
                capturing = false;
                await recording;
                await Expect("[...document.querySelectorAll('.page-check [data-draw]')].every(el => el.style.strokeDashoffset==='0')","visible routed copper");
                await Screenshot("checking");
                await Expect("document.querySelector('.work-state a[download]') && !document.getElementById('workspace').classList.contains('building')","engineering result",420000);
                await Screenshot("verified");
                await CheckProduct("engineering-product");
                await Expect("document.querySelector('.product-info').innerText.includes('STL')","actual lid and tray");
                foreach (var stage in new string[]{"schematic","sim","pcb","shell","concept","check"}) {
                    await view.ExecuteScriptAsync("document.querySelector('[data-act=phase][data-value="+stage+"]').click()");
                    await Expect("document.querySelector('[data-act=phase][aria-pressed=true][data-value="+stage+"]')","review "+stage);
                    await Screenshot("review-"+stage);
                    if(stage=="schematic"||stage=="sim"||stage=="pcb"){
                        await view.ExecuteScriptAsync("document.querySelector('.playback').click()");
                        await Expect("document.querySelector('.playback').textContent.includes('暂停')","play "+stage);
                        await view.ExecuteScriptAsync("document.querySelector('.playback').click();var slider=document.getElementById('timeline');slider.value='450';slider.dispatchEvent(new Event('input'))");
                        await Expect("document.querySelector('.playback').textContent.includes('继续') && document.getElementById('timeline').value==='450'","seek "+stage);
                    }
                    if(stage=="schematic"){
                        await view.ExecuteScriptAsync("document.querySelector('[data-act=symbol][data-value=native]').click()");
                        await Expect("document.querySelector('.page-schematic img')?.naturalWidth>0","native schematic");
                        await Screenshot("native");
                    }
                    if(stage=="sim"){
                        await view.ExecuteScriptAsync("document.querySelector('[data-act=simulation][data-value=before]').click()");
                        await Expect("document.querySelector('.drawing-key').textContent.includes('未计')","pre-layout metrics");
                    }
                    if(stage=="pcb"){
                        await view.ExecuteScriptAsync("document.querySelector('[data-act=layer][data-value=\"2\"]').click()");
                        await Expect("document.querySelector('.drawing-key').textContent.includes('底层')","bottom layer");
                        await view.ExecuteScriptAsync("document.querySelector('[data-act=layer][data-value=\"0\"]').click()");
                    }
                }
            } else {
                await view.ExecuteScriptAsync("document.querySelector('[data-act=exports]').click();document.querySelector('[data-act=schematic][data-value=draft]').click()");
                await Expect("document.querySelector('.process-rail')","progress");
                await Expect("document.querySelector('.work-state a[download]') && !document.getElementById('workspace').classList.contains('building')","schematic export",30000);
                await Screenshot("draft");
            }
            await view.ExecuteScriptAsync("document.querySelector('.work-state [data-act=inspect]').click()");
            await Expect("document.querySelector('#modal[open] .audit a[download]')","engineering log");
            await Screenshot("audit");
            await FinishTest();
        } catch (Exception ex) { FinishSmoke(ex.Message,false); }
    }

    async Task CheckProduct(string name)
    {
        await view.ExecuteScriptAsync("document.querySelector('[data-act=phase][data-value=product]').click()");
        await Expect("document.querySelector('#productStage[data-ready=true] canvas')",name,20000);
        await Screenshot(name);
        await view.ExecuteScriptAsync("document.querySelector('[data-act=orbit][data-value=explode]').click()");
        await Expect("document.querySelector('[data-value=explode][aria-pressed=true]')","exploded view");
        await Task.Delay(750);
        await Screenshot(name+"-parts");
    }

    async Task FinishTest()
    {
        await view.ExecuteScriptAsync("document.getElementById('modal').close();document.querySelector('[data-act=new]').click()");
        await Expect("document.body.classList.contains('welcome') && !document.getElementById('modal').open","new project");
        if (Environment.GetCommandLineArgs().Contains("--live-agent")) {
            await view.ExecuteScriptAsync("document.getElementById('text').value='帮我给摄影棚做个倒计时提醒器。USB-C 5V 供电，用三色灯提示剩余时间，不要蜂鸣器，首批 20 块。';document.getElementById('wish').requestSubmit()");
            await Expect("document.querySelector('#feed #taskPanel:not([hidden])') && !document.getElementById('workspace').inert","inline progress");
            await Screenshot("in-chat");
            await Expect("document.getElementById('taskPanel').hidden","agent responded",200000);
            await Expect("document.getElementById('kind').textContent==='需求草稿' && !document.getElementById('modal').open && document.getElementById('messages').textContent.includes('摄影棚') && document.querySelector('#history:disabled')","unversioned draft");
            await Screenshot("agent");
            await view.ExecuteScriptAsync("if(!document.querySelector('.draw-prompt')){document.getElementById('text').value='開始做原理圖吧';document.getElementById('wish').requestSubmit()}");
            await Expect("document.querySelector('.draw-prompt [data-act=drawSheet]') && document.getElementById('taskPanel').hidden","schematic offer");
            await view.ExecuteScriptAsync("document.querySelector('[data-act=refine]').click()");
            await Expect("document.activeElement.id==='text' && document.getElementById('kind').textContent==='需求草稿'","refine before generating");
            await view.ExecuteScriptAsync("document.querySelector('[data-act=drawSheet]').click()");
            await Expect("document.getElementById('kind').textContent==='V1' && document.querySelector('.design-mark')","confirmed proposal");
            await Expect("document.querySelector('.page-schematic .live-sheet') && document.querySelector('.work-state a[download]')","one-click schematic",30000);
            await Expect("document.querySelector('#timeline').value==='1000'","complete sketch",20000);
            await Screenshot("proposal");
            await view.ExecuteScriptAsync("document.querySelector('[data-act=new]').click()");
        }
        FinishSmoke("PASS",true);
    }
}
