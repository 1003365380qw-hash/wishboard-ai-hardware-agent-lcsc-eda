using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Reflection.AssemblyTitle("WishBoard AI 工作站")]
[assembly: System.Reflection.AssemblyProduct("WishBoard 愿板")]

internal sealed partial class Workstation : Form
{
    const string AppTitle = "WishBoard 愿板   ·   AI Agent 工作站";
    static readonly string Bin = AppDomain.CurrentDomain.BaseDirectory;
    static readonly string Root = Path.GetFullPath(Path.Combine(Bin, @"..\.."));
    static readonly string Local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    static readonly string Profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
#if SMOKE
    const string Channel = @"Local\WishBoard.Desktop.Smoke";
    const string Arguments = @"src\web\server.ts --port 0";
    static readonly string UserData = Path.Combine(Bin, "TestProfile");
#else
    const string Channel = @"Local\WishBoard.Desktop";
    const string Arguments = @"src\web\server.ts";
    static readonly string UserData = Path.Combine(Local, "WishBoard", "WebView");
#endif
    readonly Label notice = new Label();
    readonly Button retry = new Button();
    readonly System.Windows.Forms.Timer activate = new System.Windows.Forms.Timer();
    readonly WebView2 view = new WebView2();
    Process backend;
    Uri home;
    bool busy, closing, initialized;
    CoreWebView2Environment web;

    [STAThread]
    static void Main()
    {
        using (var signal = new EventWaitHandle(false, EventResetMode.AutoReset, Channel + ".Show"))
        using (var instance = new Mutex(false, Channel))
        {
            try { if (!instance.WaitOne(0)) { signal.Set(); return; } }
            catch (AbandonedMutexException) { }
            try {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new Workstation(signal));
            } finally { instance.ReleaseMutex(); }
        }
    }

    Workstation(EventWaitHandle signal)
    {
        Text = AppTitle;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(242, 247, 245);
        Size area = Screen.PrimaryScreen.WorkingArea.Size;
        float scale;
        using (var g = CreateGraphics()) { scale = g.DpiX / 96f; }
        MinimumSize = new Size(Math.Min(area.Width, (int)(1080 * scale)), Math.Min(area.Height, (int)(716 * scale)));
        Size = new Size(Math.Min(area.Width, (int)(1510 * scale)), Math.Min(area.Height, (int)(974 * scale)));
        if (Width >= area.Width || Height >= area.Height) WindowState = FormWindowState.Maximized;
        notice.TextAlign = ContentAlignment.MiddleCenter;
        notice.Font = new Font("Microsoft YaHei UI", 13);
        notice.ForeColor = Color.FromArgb(0, 103, 80);
        notice.Dock = DockStyle.Fill;
        notice.Text = "WishBoard   愿板\n\n正在启动 AI 工作站…";
        retry.Text = "重新启动";
        retry.Font = new Font("Microsoft YaHei UI", 10);
        retry.Size = new Size((int)(136 * scale), (int)(42 * scale));
        retry.Visible = false;
        retry.Click += async (sender, args) => await Boot();
        view.Dock = DockStyle.Fill;
        view.DefaultBackgroundColor = BackColor;
        view.Visible = false;
        Controls.Add(notice);
        Controls.Add(retry);
        Controls.Add(view);
        retry.BringToFront();
        Resize += (sender, args) => FitWindow();
        activate.Interval = 200;
        activate.Tick += (sender, args) => {
            if (!signal.WaitOne(0)) return;
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Show();
            Activate();
            BringToFront();
        };
        activate.Start();
#if SMOKE
        ShowInTaskbar = false;
        Opacity = 0;
        Environment.ExitCode = 1;
#endif
        Shown += async (sender, args) => await Boot();
    }

    void FitWindow()
    {
        retry.Location = new Point((ClientSize.Width - retry.Width)/2, ClientSize.Height*2/3);
        if (!initialized || WindowState == FormWindowState.Minimized || ClientSize.Width < 1) return;
        double scale;
        using (var g = CreateGraphics()) { scale = g.DpiX / 96.0; }
        view.ZoomFactor = Math.Max(.5, Math.Min(1, Math.Min(ClientSize.Width / (1050 * scale), ClientSize.Height / (668 * scale))));
    }

    static string FindInPath(string exe)
    {
        foreach (var entry in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')) {
            string folder = entry.Trim().Trim('"');
            if (folder.Length == 0 || !Path.IsPathRooted(folder)) continue;
            var file = Path.Combine(folder, exe);
            if (File.Exists(file)) return file;
        }
        return null;
    }

    static string CodexPath()
    {
        var custom = Environment.GetEnvironmentVariable("WISHBOARD_CODEX_BIN");
        if (File.Exists(custom)) return custom;
        var store = Path.Combine(Local, @"OpenAI\Codex\bin");
        if (Directory.Exists(store)) {
            var newest = Directory.GetDirectories(store).Select(d => Path.Combine(d, "codex.exe"))
                .Where(File.Exists).OrderByDescending(File.GetLastWriteTimeUtc).FirstOrDefault();
            if (newest != null) return newest;
        }
        return FindInPath("codex.exe");
    }

    async Task<Uri> StartBackend()
    {
        if (!File.Exists(Path.Combine(Root, @"src\web\server.ts"))) throw new Exception("找不到工作站目录，请从原项目重新构建。");
        var node = Path.Combine(Profile, @".cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe");
        if (!File.Exists(node)) node = FindInPath("node.exe");
        if (node == null) throw new Exception("找不到 Node.js，请安装 Node.js 24 或更高版本后重试。");
        var psi = new ProcessStartInfo(node, Arguments) {
            WorkingDirectory = Root, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        };
        psi.EnvironmentVariables["WISHBOARD_DESKTOP"] = "1";
#if SMOKE
        // Keep test selections and chat history out of the user's project library.
        psi.WorkingDirectory = Bin;
        psi.Arguments = "\"" + Path.Combine(Root, "src", "web", "server.ts") + "\" --port 0";
#endif
        var codex = CodexPath();
        if (codex != null) psi.EnvironmentVariables["WISHBOARD_CODEX_BIN"] = codex;
        psi.EnvironmentVariables["PATH"] = Path.GetDirectoryName(node) + ";" +
            (codex == null ? "" : Path.GetDirectoryName(codex) + ";") + psi.EnvironmentVariables["PATH"];

        var ready = new TaskCompletionSource<Uri>();
        var child = new Process { StartInfo = psi, EnableRaisingEvents = true };
        child.OutputDataReceived += (s, e) => {
            const string prefix = "WISHBOARD_READY ";
            if (e.Data == null || !e.Data.StartsWith(prefix, StringComparison.Ordinal)) return;
            Uri url;
            if (Uri.TryCreate(e.Data.Substring(prefix.Length), UriKind.Absolute, out url)
                && url.Scheme == "http" && url.Host == "127.0.0.1" && url.PathAndQuery == "/")
                ready.TrySetResult(url);
        };
        // Drain the diagnostic stream. Never persist agent output or credentials here.
        child.ErrorDataReceived += (s,e) => {};
        child.Exited += (s,e) => {
            if (ready.TrySetException(new Exception("本机服务启动失败，请检查 Node.js 24 和工作站文件。"))) return;
            try { BeginInvoke(new Action(() => {
                if (!closing && child == backend) Failed("本机服务已停止，重新启动即可恢复已保存的项目。");
            })); } catch (InvalidOperationException) {}
        };
        child.Start();
        backend = child;
        child.BeginOutputReadLine();
        child.BeginErrorReadLine();
        if (await Task.WhenAny(ready.Task, Task.Delay(20000)) != ready.Task) throw new Exception("本机服务启动超时。");
        return await ready.Task;
    }

    async Task Boot()
    {
        retry.Visible = false;
        Text = AppTitle + "   ·   正在启动";
        notice.Text = "WishBoard   愿板\n\n正在启动 AI 工作站…";
        try {
            var url = await StartBackend();
            if (closing || backend == null) return;
            if (!initialized) {
                web = await CoreWebView2Environment.CreateAsync(null, UserData);
                if (closing) return;
                await view.EnsureCoreWebView2Async(web);
                var core = view.CoreWebView2;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.Settings.IsZoomControlEnabled = false;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.IsSwipeNavigationEnabled = false;
                core.NavigationStarting += (s,e) => { e.Cancel = home == null || e.Uri != home.AbsoluteUri; };
                core.NewWindowRequested += OpenLink;
                core.WebMessageReceived += Message;
                core.NavigationCompleted += (s,e) => {
                    if (!e.IsSuccess && e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled && home != null)
                        Failed("工作站未能加载。请重新启动。");
                };
                core.ProcessFailed += (s,e) => {
                    if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
                        Failed("显示进程已退出，重新启动后可继续工作。");
                };
                initialized = true;
            }
            if (closing || backend == null) return;
            home = url;
            FitWindow();
            view.CoreWebView2.Navigate(home.AbsoluteUri);
            await Task.Delay(15000);
            if (!closing && home == url && !view.Visible && WindowState != FormWindowState.Minimized)
                Failed("工作站界面加载超时。请重新启动。");
        } catch (WebView2RuntimeNotFoundException) { Failed("请先安装 Microsoft Edge WebView2 运行时。"); }
        catch (Exception e) { Failed(e.Message); }
    }

    void Message(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (home == null || e.Source != home.AbsoluteUri) return;
        string command;
        try { command = e.TryGetWebMessageAsString(); } catch (ArgumentException) { return; }
        switch (command) {
            case "ready":
                Text = AppTitle;
                view.Visible = true;
                view.BringToFront();
                view.Focus();
#if SMOKE
                RunSmoke();
#endif
                break;
            case "busy": busy = true; if (view.Visible) Text = AppTitle + "   ·   正在执行"; break;
            case "idle": busy = false; if (view.Visible) Text = AppTitle; break;
            case "files":
                try {
                    var folder = Directory.CreateDirectory(Path.Combine(Root, "runs"));
                    Process.Start(new ProcessStartInfo(folder.FullName) { UseShellExecute = true });
                } catch (Exception ex) { MessageBox.Show(this, ex.Message, "打开项目文件"); }
                break;
        }
    }

    async void OpenLink(object sender, CoreWebView2NewWindowRequestedEventArgs e)
    {
        e.Handled = true;
        Uri uri;
        if (home == null || !e.IsUserInitiated || !Uri.TryCreate(e.Uri, UriKind.Absolute, out uri)) return;
        try {
            if (uri.Scheme == "https") {
                Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
            } else if (uri.AbsoluteUri.StartsWith(home.AbsoluteUri + "api/files/", StringComparison.Ordinal)) {
                var preview = new WebView2 { Dock = DockStyle.Fill };
                var window = new Form { Text = "WishBoard   ·   文件预览", Icon = Icon, Size = Size, StartPosition = FormStartPosition.CenterParent };
                window.Controls.Add(preview);
                window.Show(this);
                await preview.EnsureCoreWebView2Async(web);
                preview.CoreWebView2.NewWindowRequested += OpenLink;
                preview.CoreWebView2.NavigationStarting += (s,args) => { args.Cancel = args.Uri != uri.AbsoluteUri; };
                preview.Source = uri;
            }
        } catch (Exception ex) { if (!closing) MessageBox.Show(this, ex.Message, "打开文件"); }
    }

    void Failed(string reason)
    {
        if (closing) return;
        StopBackend();
        busy = false;
        Text = AppTitle + "   ·   需要重新启动";
        view.Visible = false;
        notice.Text = "WishBoard   愿板\n\n" + reason;
        retry.Visible = true;
        retry.BringToFront();
        FitWindow();
#if SMOKE
        FinishSmoke(reason, false);
#endif
    }

    void StopBackend()
    {
        home = null;
        var child = backend;
        backend = null;
        if (child == null) return;
        try { child.StandardInput.Close(); } catch (IOException) {}
        child.Dispose();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (busy && e.CloseReason == CloseReason.UserClosing &&
            MessageBox.Show(this, "当前任务还在运行，关闭会中断本次工作。确定退出吗？", "WishBoard 愿板",
                MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes) {
            e.Cancel = true;
            return;
        }
        closing = true;
        activate.Dispose();
        StopBackend();
        base.OnFormClosing(e);
    }
}
