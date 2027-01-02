// The Windows bridge owns the WinForms message loop and WebView2 callbacks.
// The same compiled Blood code drives routes and zoom on the web.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Reflection.AssemblyTitle("Homebase Blood")]
[assembly: System.Reflection.AssemblyVersion("0.1.0.0")]

sealed class Homebase : Form {
    [DllImport("HomebaseCore.dll")] static extern int hb_path(int page, [Out] byte[] buffer, UIntPtr length);
    [DllImport("HomebaseCore.dll")] static extern int hb_destination(string scheme, string host, long port);
    [DllImport("HomebaseCore.dll")] static extern double hb_zoom(double current, long direction);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    const string Origin = "https://homebase.dashboard-exit.com";
    static readonly string[] Titles = { Labels.Work, Labels.Inbox, Labels.Boards, Labels.Notes, Labels.Focus, Labels.Settings };
    readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill };
    readonly MenuStrip bar = new MenuStrip { Enabled = false };
    readonly Button retry = new Button { Dock = DockStyle.Fill, Visible = false, Text = Labels.Offline + " — " + Labels.Retry };
    readonly bool smoke;

    static string Page(int index) {
        byte[] path = new byte[64];
        int n = hb_path(index, path, (UIntPtr)path.Length);
        if (n <= 1 || n > path.Length || path[0] != '/' || path[1] == '/') throw new InvalidDataException();
        return Origin + Encoding.ASCII.GetString(path, 0, n);
    }

    static int Route(string address) {
        Uri uri;
        if (!Uri.TryCreate(address, UriKind.Absolute, out uri) || uri.UserInfo.Length != 0) return 0;
        return hb_destination(uri.Scheme, uri.IdnHost, uri.Port);
    }

    static void External(string address) {
        try { Process.Start(new ProcessStartInfo(address) { UseShellExecute = true }); }
        catch (System.ComponentModel.Win32Exception) { System.Media.SystemSounds.Beep.Play(); }
    }

    static void Add(ToolStripMenuItem menu, string title, Keys keys, Action click) {
        menu.DropDownItems.Add(new ToolStripMenuItem(title, null, (s, e) => click(), keys));
    }

    void Zoom(int step) { web.ZoomFactor = hb_zoom(web.ZoomFactor, step); }

    Homebase(bool test) {
        smoke = test;
        Text = Labels.Title;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        MinimumSize = new Size(720, 480);
        var bounds = Screen.PrimaryScreen.WorkingArea;
        Size = new Size(Math.Min(1320, bounds.Width), Math.Min(860, bounds.Height));
        var go = new ToolStripMenuItem(Labels.Go);
        Add(go, Labels.Back, Keys.Alt | Keys.Left, () => { if (web.CanGoBack) web.GoBack(); });
        Add(go, Labels.Forward, Keys.Alt | Keys.Right, () => { if (web.CanGoForward) web.GoForward(); });
        go.DropDownItems.Add(new ToolStripSeparator());
        for (int i = 0; i < Titles.Length; i++) {
            var url = Page(i);
            Add(go, Titles[i], Keys.Control | (Keys)((int)Keys.D1 + i), () => web.CoreWebView2.Navigate(url));
        }
        var view = new ToolStripMenuItem(Labels.View);
        Add(view, Labels.Reload, Keys.Control | Keys.R, () => web.Reload());
        Add(view, Labels.Larger, Keys.Control | Keys.Oemplus, () => Zoom(1));
        Add(view, Labels.Smaller, Keys.Control | Keys.OemMinus, () => Zoom(-1));
        Add(view, Labels.Reset, Keys.Control | Keys.D0, () => Zoom(0));
        bar.Items.Add(go);
        bar.Items.Add(view);
        MainMenuStrip = bar;
        Controls.Add(web);
        Controls.Add(retry);
        Controls.Add(bar);
        retry.Click += (s, e) => { retry.Visible = false; web.Visible = true; web.CoreWebView2.Navigate(Page(0)); };
        Shown += Start;
    }

    async void Start(object sender, EventArgs args) {
        try {
            string root = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(root, "Homebase Blood", "WebView2"));
            await web.EnsureCoreWebView2Async(env);
            var core = web.CoreWebView2;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsWebMessageEnabled = false;
            core.NavigationStarting += (s, e) => {
                var route = Route(e.Uri);
                e.Cancel = route != 1;
                if (route == 2 && e.IsUserInitiated && !e.IsRedirected) External(e.Uri);
            };
            core.NewWindowRequested += (s, e) => {
                e.Handled = true;
                var route = Route(e.Uri);
                if (route == 1) core.Navigate(e.Uri);
                else if (route == 2 && e.IsUserInitiated) External(e.Uri);
            };
            core.NavigationCompleted += async (s, e) => {
                if (e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
                if (smoke) {
                    if (!e.IsSuccess) { Environment.Exit(4); return; }
                    Zoom(1);
                    bool zoomed = web.ZoomFactor > 1.09;
                    Zoom(0);
                    var ok = await core.ExecuteScriptAsync("location.host === 'homebase.dashboard-exit.com' && document.title.includes('Homebase')");
                    Environment.Exit(ok == "true" && zoomed && web.ZoomFactor == 1 ? 0 : 5);
                }
                web.Visible = e.IsSuccess;
                retry.Visible = !e.IsSuccess;
            };
            bar.Enabled = true;
            core.Navigate(Page(0));
        } catch (Exception ex) {
            if (smoke) { Console.Error.WriteLine(ex); Environment.Exit(3); }
            MessageBox.Show(Labels.Failed, Labels.Title);
            Close();
        }
    }

    [STAThread]
    static int Main(string[] args) {
        if (args.Length == 1 && args[0] == "--test") {
            return Page(0) == Origin + "/mijn-werk" && Page(5) == Origin + "/instellingen" &&
                Route(Origin) == 1 && Route(Origin + ".example.org") == 2 && Route("file:///C:/test") == 0 &&
                hb_zoom(1, 1) == 1.1 ? 0 : 2;
        }
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new Homebase(args.Length == 1 && args[0] == "--smoke"));
        return 0;
    }
}
