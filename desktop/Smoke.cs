using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

// Only included by desktop/build.ps1 -Smoke. Exercises the real native window and its own service.
internal sealed partial class Workstation
{
    static readonly string Log = Path.Combine(Bin,"smoke.txt");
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
            await Screenshot("welcome");
            await view.ExecuteScriptAsync("document.getElementById('engine').click()");
            await Expect("document.querySelector('#agentForm #model') && document.getElementById('effort')","model and effort");
            await view.ExecuteScriptAsync("document.getElementById('agentForm').requestSubmit();document.getElementById('mode').click()");
            await Expect("document.querySelector('[data-act=switchMode][data-value=chat]')","mode menu");
            await view.ExecuteScriptAsync("document.querySelector('[data-act=switchMode][data-value=chat]').click();document.getElementById('mode').click();document.querySelector('[data-act=switchMode][data-value=agent]').click();document.querySelector('.topbar [data-act=projects]').click()");
            await Expect("document.querySelector('[data-act=demo][data-value=atelier]')","projects");
            await view.ExecuteScriptAsync("document.querySelector('[data-act=demo][data-value=atelier]').click()");
            await Expect("document.querySelector('#nextAction [data-value=engineering]') && document.getElementById('boardwrap') && !document.getElementById('workspace').inert","project and engineering action",16000);
            await Screenshot("workspace");
            await Expect("document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight","window fit");
            await view.ExecuteScriptAsync("document.querySelector('[data-act=exports]').click();document.querySelector('[data-act=schematic][data-value=draft]').click()");
            await Expect("!document.getElementById('taskPanel').hidden","progress");
            await Expect("document.querySelector('#modal[open] a[download]') && !document.getElementById('workspace').inert","schematic export",30000);
            await FinishTest();
        } catch (Exception ex) { FinishSmoke(ex.Message,false); }
    }

    async Task FinishTest()
    {
        await view.ExecuteScriptAsync("document.getElementById('modal').close();document.querySelector('[data-act=new]').click()");
        await Expect("document.body.classList.contains('welcome') && !document.getElementById('modal').open","new project");
        if (Environment.GetCommandLineArgs().Contains("--live-agent")) {
            await view.ExecuteScriptAsync("document.getElementById('text').value='帮我给摄影棚做个倒计时提醒器。USB-C 5V 供电，用三色灯提示剩余时间，不要蜂鸣器，首批 20 块。';document.getElementById('wish').requestSubmit()");
            await Expect("!document.getElementById('taskPanel').hidden","agent started");
            await Expect("!document.getElementById('workspace').inert","agent responded",250000);
            await Expect("document.getElementById('kind').textContent==='V1' && !document.getElementById('modal').open && document.getElementById('feed').textContent.includes('摄影棚')","agent project");
            await Screenshot("agent");
            await view.ExecuteScriptAsync("document.querySelector('[data-act=new]').click()");
        }
        FinishSmoke("PASS",true);
    }
}
