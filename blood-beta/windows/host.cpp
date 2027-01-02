// Win32 and WebView2 callbacks for the native Blood executable.
#include "host.h"
#include <dwmapi.h>
#include <map>
#include <math.h>
#include <memory>
#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <stdint.h>
#include <strsafe.h>
#include <urlmon.h>
#include <vector>
#include <wchar.h>
#include <windowsx.h>
#include <wrl.h>
#include "WebView2.h"
#include "WebView2EnvironmentOptions.h"
#include "Bridge.h"
#include "Labels.h"

using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;
using Microsoft::WRL::Make;
using std::wstring;

extern "C" const char *hb_path(int32_t);
extern "C" int32_t hb_destination(const char *, const char *, int64_t);
extern "C" double hb_zoom(double, int64_t);

namespace {
constexpr wchar_t origin[] = L"https://homebase.dashboard-exit.com";
constexpr wchar_t settingsKey[] = L"Software\\Homebase Blood";
constexpr const wchar_t *titles[] = {
    Labels::Work, Labels::Inbox, Labels::Boards, Labels::Notes, Labels::Focus, Labels::Settings
};
enum Command : UINT {
    Back = 1, Forward, Reload, Larger, Smaller, Reset, Retry, Undo, Redo, Cut, Copy, Paste, SelectAll, FullScreen,
    Update, Browser, Minimize, Close, Open, Quit, Capture, Page = 40, Rows = 100
};
constexpr UINT showError = WM_APP + 1, trayEvent = WM_APP + 3, showAgain = WM_APP + 4, quitNow = WM_APP + 5;
constexpr UINT_PTR wakeTimer = 1, clockTimer = 2, updateTimer = 3, firstUpdate = 4, retryTimer = 5, smokeTimer = 6;

// The main window and the extra windows ("open in a new window", quick capture).
struct View {
    HWND window = nullptr;
    ComPtr<ICoreWebView2Controller> controller;
    ComPtr<ICoreWebView2> web;
    wstring path;
    bool main = false, minimized = false, offline = false, full = false;
    WINDOWPLACEMENT before{sizeof before};
};
View home;
std::vector<std::unique_ptr<View>> extras;
HWND retry;
HMENU goMenu, helpMenu;
ComPtr<ICoreWebView2Environment> environment;
ComPtr<ITaskbarList3> taskbar;
bool smoke, quitting, menuArrived;
wstring hotkey, noticeId, theme;
int unread;
login::Reply loginReply;

using Fields = std::map<wstring, wstring>;
struct Row { wstring id, label, action, href; bool off = false, separator = false; };
std::vector<Row> goRows, helpRows, trayRows;
struct Focus { bool on = false, paused = false; double ends = 0, started = 0, left = 0, total = 0; wstring label; } focus;
struct { const wchar_t *name; UINT modifiers, key; } constexpr hotkeys[] = {
    {L"CommandOrControl+Shift+Space", MOD_CONTROL | MOD_SHIFT, VK_SPACE},
    {L"CommandOrControl+Alt+J", MOD_CONTROL | MOD_ALT, 'J'},
    {L"Alt+Shift+H", MOD_ALT | MOD_SHIFT, 'H'},
};

// --- Settings of this user ---

wstring setting(PCWSTR name) {
    wchar_t text[256];
    DWORD size = sizeof text;
    return RegGetValueW(HKEY_CURRENT_USER, settingsKey, name, RRF_RT_REG_SZ, nullptr, text, &size) ? L"" : text;
}

void remember(PCWSTR name, const wstring &value) {
    RegSetKeyValueW(HKEY_CURRENT_USER, settingsKey, name, REG_SZ, value.c_str(), DWORD((value.size() + 1) * sizeof(wchar_t)));
}

// --- Addresses ---

// Use the system URI parser for authority boundaries, normalized host and port.
// Never pass a path, credentials or a truncated host to the host allowlist.
int route(PCWSTR address) {
    ComPtr<IUri> uri;
    if (!address || FAILED(CreateUri(address, Uri_CREATE_CANONICALIZE | Uri_CREATE_NO_IE_SETTINGS, 0, &uri))) return 0;
    BOOL user = TRUE;
    if (FAILED(uri->HasProperty(Uri_PROPERTY_USER_INFO, &user)) || user) return 0;
    BSTR scheme = nullptr, host = nullptr;
    DWORD port;
    char protocol[32]{}, hostname[1024]{};
    int result = 0;
    if (uri->GetSchemeName(&scheme) == S_OK && SUCCEEDED(uri->GetHost(&host)) &&
        WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, scheme, -1, protocol, sizeof protocol, nullptr, nullptr) &&
        (!host || WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, host, -1, hostname, sizeof hostname, nullptr, nullptr))) {
        const HRESULT hr = uri->GetPort(&port);
        if (SUCCEEDED(hr)) result = hb_destination(protocol, hostname, hr == S_OK ? int64_t(port) : -1);
    }
    SysFreeString(host);
    SysFreeString(scheme);
    return result;
}

bool inHomebase(const wstring &url) {
    constexpr size_t length = _countof(origin) - 1;
    return url.compare(0, length, origin) == 0 && (url.size() == length || url[length] == L'/' || url[length] == L'?');
}

bool localPath(const wstring &path) {
    return !path.empty() && path.size() < 2000 && path[0] == L'/' && (path.size() < 2 || path[1] != L'/') &&
        path.find_first_of(L"\\ \t\r\n") == wstring::npos;
}

wstring page(int index) {
    const char *path = hb_path(index);
    wstring url;
    for (; path && *path; ++path) {
        if ((*path < 'a' || *path > 'z') && *path != '-' && *path != '/') return {};
        url += wchar_t(*path);
    }
    return localPath(url) && url.size() > 1 ? origin + url : L"";
}

wstring source(const View &view) {
    PWSTR text = nullptr;
    wstring url;
    if (view.web && SUCCEEDED(view.web->get_Source(&text)) && text) url = text;
    CoTaskMemFree(text);
    return url;
}

void external(PCWSTR url) {
    if (reinterpret_cast<INT_PTR>(ShellExecuteW(home.window, L"open", url, nullptr, nullptr, SW_SHOWNORMAL)) <= 32)
        MessageBeep(MB_ICONEXCLAMATION);
}

// --- Messages to and from the page (desktop-blood/bridge.ts) ---

wstring quote(const wstring &text) {
    wstring out = L"\"";
    for (wchar_t c : text) {
        if (c == L'"' || c == L'\\') { out += L'\\'; out += c; }
        else if (c < 32) { wchar_t code[8]; StringCchPrintfW(code, 8, L"\\u%04x", c); out += code; }
        else out += c;
    }
    return out + L"\"";
}

void tell(View &view, PCWSTR type, const wstring &json = L"null") {
    if (view.web && !view.offline && inHomebase(source(view)))
        view.web->PostWebMessageAsJson((wstring(L"{\"type\":\"") + type + L"\",\"data\":" + json + L"}").c_str());
}

wstring updateJson() {
    const auto &s = update::state;
    wstring json = L"{\"status\":" + quote(s.status);
    if (!s.version.empty()) json += L",\"version\":" + quote(s.version);
    if (!s.message.empty()) json += L",\"message\":" + quote(s.message);
    if (s.percent >= 0) json += L",\"percent\":" + std::to_wstring(s.percent);
    return json + L"}";
}

Fields parse(const wstring &text) {
    Fields out;
    for (size_t at = 0; at < text.size();) {
        size_t end = text.find(L'\n', at);
        if (end == wstring::npos) end = text.size();
        const size_t equals = text.find(L'=', at);
        if (equals < end) {
            wstring value;
            for (size_t i = equals + 1; i < end; ++i) {
                if (text[i] == L'\\' && i + 1 < end) value += text[++i] == L'n' ? L'\n' : text[i];
                else value += text[i];
            }
            out[text.substr(at, equals - at)] = value;
        }
        at = end + 1;
    }
    return out;
}

wstring get(const Fields &fields, const wstring &name) {
    const auto found = fields.find(name);
    return found == fields.end() ? L"" : found->second;
}
double number(const Fields &fields, const wstring &name) { return wcstod(get(fields, name).c_str(), nullptr); }

std::vector<Row> rows(const Fields &fields, const wstring &name) {
    std::vector<Row> out;
    const int count = int(number(fields, name + L".length"));
    for (int i = 0; i < count && i < 80; ++i) {
        const wstring at = name + L"." + std::to_wstring(i) + L".";
        Row row{get(fields, at + L"id"), get(fields, at + L"label"), get(fields, at + L"do"), get(fields, at + L"href"),
                get(fields, at + L"off") == L"true"};
        row.separator = row.label.empty();
        out.push_back(row);
    }
    return out;
}

// --- Windows ---

View *find(HWND window) {
    if (window == home.window) return &home;
    for (auto &view : extras) if (view->window == window) return view.get();
    return nullptr;
}

View &active() {
    View *view = find(GetActiveWindow());
    return view ? *view : home;
}

void resize(View &view) {
    RECT bounds;
    GetClientRect(view.window, &bounds);
    if (view.controller && !view.minimized) view.controller->put_Bounds(bounds);
    if (view.main && retry && view.offline && !view.minimized) MoveWindow(retry, 0, 0, bounds.right, bounds.bottom, TRUE);
}

void visibility(View &view) {
    if (!view.controller) return;
    const bool hidden = view.minimized || view.offline || !IsWindowVisible(view.window);
    view.controller->put_IsVisible(!hidden);
    // Let Edge reclaim memory in the background without suspending timers.
    ComPtr<ICoreWebView2_19> memory;
    if (SUCCEEDED(view.web.As(&memory)))
        memory->put_MemoryUsageTargetLevel(hidden ? COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
                                                  : COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL);
}

void focusPage(View &view) {
    if (view.controller) view.controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
}

void setOffline(bool failed) {
    if (failed) SetTimer(home.window, retryTimer, 15000, nullptr);
    else KillTimer(home.window, retryTimer);
    if (home.offline == failed) return;
    home.offline = failed;
    visibility(home);
    resize(home);
    ShowWindow(retry, failed ? SW_SHOW : SW_HIDE);
    if (failed) SetFocus(retry);
    else focusPage(home);
}

void show(View &view) {
    ShowWindow(view.window, IsIconic(view.window) ? SW_RESTORE : SW_SHOW);
    SetForegroundWindow(view.window);
    visibility(view);
}

void navigate(View &view, const wstring &url) {
    if (view.main) setOffline(false);
    if (route(url.c_str()) != 1 || !view.web || FAILED(view.web->Navigate(url.c_str()))) {
        if (smoke) PostQuitMessage(4);
        else if (view.main) setOffline(true);
    }
}

// A command for the page. Outside Homebase, such as on the sign-in page, load
// the address itself.
void act(const wstring &id, const wstring &href) {
    if (!home.offline && inHomebase(source(home))) tell(home, L"act", quote(id));
    else if (localPath(href)) navigate(home, origin + href);
}

bool dark() {
    if (theme == L"donker") return true;
    if (theme == L"licht") return false;
    DWORD light = 1, size = sizeof light;
    RegGetValueW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize", L"AppsUseLightTheme",
                 RRF_RT_REG_DWORD, nullptr, &light, &size);
    return !light;
}

void applyTheme(View &view) {
    const BOOL on = dark();
    DwmSetWindowAttribute(view.window, 20 /* DWMWA_USE_IMMERSIVE_DARK_MODE */, &on, sizeof on);
    ComPtr<ICoreWebView2Controller2> colors;
    if (view.controller && SUCCEEDED(view.controller.As(&colors)))
        colors->put_DefaultBackgroundColor(on ? COREWEBVIEW2_COLOR{255, 0x16, 0x19, 0x1a} : COREWEBVIEW2_COLOR{255, 0xf6, 0xf8, 0xf2});
    ComPtr<ICoreWebView2_13> modern;
    ComPtr<ICoreWebView2Profile> profile;
    if (view.web && SUCCEEDED(view.web.As(&modern)) && SUCCEEDED(modern->get_Profile(&profile)))
        profile->put_PreferredColorScheme(theme == L"donker" ? COREWEBVIEW2_PREFERRED_COLOR_SCHEME_DARK
            : theme == L"licht" ? COREWEBVIEW2_PREFERRED_COLOR_SCHEME_LIGHT : COREWEBVIEW2_PREFERRED_COLOR_SCHEME_AUTO);
}

void fullScreen(View &view) {
    const LONG_PTR style = GetWindowLongPtrW(view.window, GWL_STYLE);
    view.full = !view.full;
    if (view.full) {
        GetWindowPlacement(view.window, &view.before);
        MONITORINFO monitor{sizeof monitor};
        GetMonitorInfoW(MonitorFromWindow(view.window, MONITOR_DEFAULTTONEAREST), &monitor);
        const RECT &r = monitor.rcMonitor;
        SetWindowLongPtrW(view.window, GWL_STYLE, style & ~WS_OVERLAPPEDWINDOW);
        SetWindowPos(view.window, HWND_TOP, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_FRAMECHANGED);
    } else {
        SetWindowLongPtrW(view.window, GWL_STYLE, style | WS_OVERLAPPEDWINDOW);
        SetWindowPlacement(view.window, &view.before);
        SetWindowPos(view.window, nullptr, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED);
    }
}

void openWindow(const wstring &path);
void showCapture() {
    for (auto &view : extras) if (view->path.rfind(L"/vastleggen", 0) == 0) return show(*view);
    openWindow(L"/vastleggen?venster=1");
}

bool registerHotkey(const wstring &wanted) {
    if (wanted == hotkey) return true;
    if (!wanted.empty()) {
        bool ok = false;
        // Two identifiers, so the old shortcut stays when the new one is taken.
        const int free = GetPropW(home.window, L"hotkey") == HANDLE(1) ? 2 : 1;
        for (const auto &option : hotkeys)
            if (wanted == option.name) ok = RegisterHotKey(home.window, free, option.modifiers | MOD_NOREPEAT, option.key);
        if (!ok) return false;
        UnregisterHotKey(home.window, 3 - free);
        SetPropW(home.window, L"hotkey", HANDLE(INT_PTR(free)));
    } else {
        UnregisterHotKey(home.window, 1);
        UnregisterHotKey(home.window, 2);
        RemovePropW(home.window, L"hotkey");
    }
    hotkey = wanted;
    return true;
}

// --- System tray, notifications and the focus timer ---

NOTIFYICONDATAW trayData(UINT flags) {
    NOTIFYICONDATAW data{sizeof data};
    data.hWnd = home.window;
    data.uID = 1;
    data.uFlags = flags;
    return data;
}

double now() {
    FILETIME time;
    GetSystemTimeAsFileTime(&time);
    return double((uint64_t(time.dwHighDateTime) << 32 | time.dwLowDateTime) / 10000) - 11644473600000.0;
}

wstring clockText(double ms) {
    const long total = ms > 0 ? long(ceil(ms / 1000)) : 0;
    wchar_t text[32];
    if (total >= 3600) StringCchPrintfW(text, 32, L"%ld:%02ld:%02ld", total / 3600, total % 3600 / 60, total % 60);
    else StringCchPrintfW(text, 32, L"%02ld:%02ld", total / 60, total % 60);
    return text;
}

void drawTray() {
    auto data = trayData(NIF_TIP | NIF_SHOWTIP);
    wstring tip = Labels::Title;
    if (focus.on) {
        const double time = now(), left = focus.paused ? focus.left : focus.ends ? focus.ends - time : time - focus.started;
        tip += L" \u00b7 " + clockText(left) + L" " + focus.label;
        if (taskbar && focus.total > 0) {
            const double done = 1 - left / focus.total;
            taskbar->SetProgressState(home.window, focus.paused ? TBPF_PAUSED : TBPF_NORMAL);
            taskbar->SetProgressValue(home.window, ULONGLONG(1000 * (done < .01 ? .01 : done > 1 ? 1 : done)), 1000);
        }
    } else if (taskbar) taskbar->SetProgressState(home.window, TBPF_NOPROGRESS);
    if (unread) tip += L" (" + std::to_wstring(unread) + L")";
    StringCchCopyNW(data.szTip, _countof(data.szTip), tip.c_str(), _countof(data.szTip) - 1);
    Shell_NotifyIconW(NIM_MODIFY, &data);
}

void addTray() {
    auto data = trayData(NIF_ICON | NIF_MESSAGE | NIF_TIP | NIF_SHOWTIP);
    data.uCallbackMessage = trayEvent;
    data.hIcon = static_cast<HICON>(LoadImageW(GetModuleHandleW(nullptr), MAKEINTRESOURCEW(1), IMAGE_ICON,
        GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), LR_SHARED));
    Shell_NotifyIconW(NIM_ADD, &data);
    data.uVersion = NOTIFYICON_VERSION_4;
    Shell_NotifyIconW(NIM_SETVERSION, &data);
    drawTray();
}

// A red dot on the taskbar button while there are unread notifications.
void drawBadge() {
    if (!taskbar) return;
    HICON icon = nullptr;
    if (unread) {
        constexpr int size = 16;
        std::vector<uint32_t> pixels(size * size);
        for (int y = 0; y < size; ++y) for (int x = 0; x < size; ++x) {
            const double edge = 7.5 - sqrt((x - 7.5) * (x - 7.5) + (y - 7.5) * (y - 7.5));
            const uint32_t alpha = edge <= 0 ? 0 : edge >= 1 ? 255 : uint32_t(edge * 255);
            pixels[y * size + x] = alpha << 24 | (0xe5 * alpha / 255) << 16 | (0x48 * alpha / 255) << 8 | (0x4d * alpha / 255);
        }
        ICONINFO info{TRUE};
        info.hbmColor = CreateBitmap(size, size, 1, 32, pixels.data());
        const std::vector<BYTE> mask(size * size / 8);
        info.hbmMask = CreateBitmap(size, size, 1, 1, mask.data());
        icon = CreateIconIndirect(&info);
        DeleteObject(info.hbmColor);
        DeleteObject(info.hbmMask);
    }
    taskbar->SetOverlayIcon(home.window, icon, unread ? std::to_wstring(unread).c_str() : L"");
    if (icon) DestroyIcon(icon);
}

void notify(const wstring &id, const wstring &title, const wstring &body) {
    if (title.empty() || smoke) return;
    noticeId = id;
    auto data = trayData(NIF_INFO);
    StringCchCopyNW(data.szInfoTitle, _countof(data.szInfoTitle), title.c_str(), _countof(data.szInfoTitle) - 1);
    StringCchCopyNW(data.szInfo, _countof(data.szInfo), body.empty() ? L" " : body.c_str(), _countof(data.szInfo) - 1);
    data.dwInfoFlags = NIIF_NONE | NIIF_RESPECT_QUIET_TIME;
    Shell_NotifyIconW(NIM_MODIFY, &data);
}

// --- Updates ---

void restart() {
    if (!update::install(true)) return;
    quitting = true;
    DestroyWindow(home.window);
}

void checkForUpdates() {
    update::check([] {
        const auto &s = update::state;
        wchar_t title[256];
        const auto ask = [](PCWSTR title, PCWSTR body, UINT buttons) {
            return MessageBoxW(home.window, (wstring(title) + L"\n\n" + body).c_str(), Labels::Title, buttons);
        };
        if (s.status == L"none") ask(Labels::Newest, (wstring(Labels::Title) + L" " + Labels::Version).c_str(), MB_OK);
        else if (s.status == L"ready") {
            StringCchPrintfW(title, 256, Labels::ReadyTitle, s.version.c_str());
            if (ask(title, Labels::ReadyBody, MB_OKCANCEL) == IDOK) restart();
        } else if (s.status == L"downloading") {
            StringCchPrintfW(title, 256, Labels::BusyTitle, s.version.c_str());
            ask(title, Labels::BusyBody, MB_OK);
        } else if (s.status == L"error") ask(Labels::UpdateFailed, Labels::UpdateFailedBody, MB_OK | MB_ICONWARNING);
    });
}

// --- Menus ---

HMENU popup(const std::vector<Row> &from, UINT base, HMENU menu = CreatePopupMenu()) {
    while (GetMenuItemCount(menu) > 0) DeleteMenu(menu, 0, MF_BYPOSITION);
    for (size_t i = 0; i < from.size(); ++i) {
        if (from[i].separator) { AppendMenuW(menu, MF_SEPARATOR, 0, nullptr); continue; }
        wstring label;
        for (wchar_t c : from[i].label) { label += c; if (c == L'&') label += c; }
        AppendMenuW(menu, MF_STRING | (from[i].off ? MF_GRAYED : 0), base + UINT(i), label.c_str());
    }
    return menu;
}

void endHelp(bool line) {
    if (line) AppendMenuW(helpMenu, MF_SEPARATOR, 0, nullptr);
    AppendMenuW(helpMenu, MF_STRING, Update, Labels::Update);
    AppendMenuW(helpMenu, MF_SEPARATOR, 0, nullptr);
    AppendMenuW(helpMenu, MF_STRING | MF_GRAYED, 0, (wstring(Labels::Title) + L" " + Labels::Version).c_str());
    AppendMenuW(helpMenu, MF_STRING, Browser, Labels::Browser);
}

HMENU makeMenu() {
    HMENU bar = CreateMenu(), edit = CreatePopupMenu(), view = CreatePopupMenu(), window = CreatePopupMenu();
    goMenu = CreatePopupMenu();
    helpMenu = CreatePopupMenu();
    const auto add = [](HMENU menu, UINT id, PCWSTR label) { AppendMenuW(menu, MF_STRING, id, label); };
    const auto line = [](HMENU menu) { AppendMenuW(menu, MF_SEPARATOR, 0, nullptr); };
    add(edit, Undo, Labels::Undo);
    add(edit, Redo, Labels::Redo);
    line(edit);
    add(edit, Cut, Labels::Cut);
    add(edit, Copy, Labels::Copy);
    add(edit, Paste, Labels::Paste);
    add(edit, SelectAll, Labels::SelectAll);
    for (UINT i = 0; i < _countof(titles); ++i) add(goMenu, Page + i, titles[i]);
    line(goMenu);
    add(goMenu, Back, Labels::Back);
    add(goMenu, Forward, Labels::Forward);
    add(view, Reload, Labels::Reload);
    line(view);
    add(view, Reset, Labels::Reset);
    add(view, Larger, Labels::Larger);
    add(view, Smaller, Labels::Smaller);
    line(view);
    add(view, FullScreen, Labels::FullScreen);
    add(window, Minimize, Labels::Minimize);
    add(window, Close, Labels::Close);
    endHelp(false);
    const auto top = [bar](HMENU menu, PCWSTR label) { AppendMenuW(bar, MF_POPUP, reinterpret_cast<UINT_PTR>(menu), label); };
    top(edit, Labels::Edit);
    top(goMenu, Labels::Go);
    top(view, Labels::View);
    top(window, Labels::Window);
    top(helpMenu, Labels::Help);
    return bar;
}

void zoomTo(View &view, double zoom) {
    if (view.controller && zoom >= 0.5 && zoom <= 2.0) view.controller->put_ZoomFactor(zoom);
    tell(view, L"zoom", L"{\"percent\":" + std::to_wstring(int(zoom * 100 + .5)) + L"}");
}

// Ctrl+Z and the like work in the page itself. From the menu, send the same key.
void press(View &view, WORD key) {
    focusPage(view);
    INPUT input[4]{};
    for (auto &i : input) i.type = INPUT_KEYBOARD;
    input[0].ki.wVk = input[3].ki.wVk = VK_CONTROL;
    input[1].ki.wVk = input[2].ki.wVk = key;
    input[2].ki.dwFlags = input[3].ki.dwFlags = KEYEVENTF_KEYUP;
    SendInput(4, input, sizeof(INPUT));
}

void command(UINT id, View &view);
void choose(const Row &row, View &view) {
    if (row.action == L"show") show(home);
    else if (row.action == L"quit") command(Quit, view);
    else if (row.action == L"update") checkForUpdates();
    else if (row.action == L"capture") showCapture();
    else if (row.action == L"back") command(Back, view);
    else if (row.action == L"forward") command(Forward, view);
    else if (!row.id.empty()) {
        if (row.id.rfind(L"focus:", 0) && row.id != L"gelezen") show(home);
        act(row.id, row.href);
    }
}

void command(UINT id, View &view) {
    if (id >= Rows && id < Rows + 300) {
        const auto &from = id < Rows + 100 ? goRows : id < Rows + 200 ? helpRows : trayRows;
        const size_t index = (id - Rows) % 100;
        if (index < from.size()) { const Row row = from[index]; choose(row, view); }
        return;
    }
    if (id >= Page && id < Page + _countof(titles)) {
        const wstring path = page(id - Page).substr(_countof(origin) - 1);
        return act(L"go:" + path, path);
    }
    double current;
    switch (id) {
        case Back: if (view.web) view.web->GoBack(); break;
        case Forward: if (view.web) view.web->GoForward(); break;
        case Retry: navigate(home, page(0)); break;
        case Reload: if (home.offline) navigate(home, page(0)); else if (view.web) view.web->Reload(); break;
        case Larger: case Smaller: case Reset:
            if (view.controller && SUCCEEDED(view.controller->get_ZoomFactor(&current)))
                zoomTo(view, hb_zoom(current, id == Larger ? 1 : id == Smaller ? -1 : 0));
            break;
        // The page gets a chance first: outside a text field it undoes your last step.
        case Undo: case Redo:
            if (inHomebase(source(view))) tell(view, L"edit", id == Undo ? L"{\"command\":\"undo\"}" : L"{\"command\":\"redo\"}");
            else press(view, id == Undo ? 'Z' : 'Y');
            break;
        case Cut: press(view, 'X'); break;
        case Copy: press(view, 'C'); break;
        case Paste: press(view, 'V'); break;
        case SelectAll: press(view, 'A'); break;
        case FullScreen: fullScreen(view); break;
        case Update: checkForUpdates(); break;
        case Browser: { const wstring url = source(home); external(inHomebase(url) ? url.c_str() : origin); break; }
        case Minimize: ShowWindow(view.window, SW_MINIMIZE); break;
        case Close: PostMessageW(view.window, WM_CLOSE, 0, 0); break;
        case Open: show(home); break;
        case Quit: quitting = true; DestroyWindow(home.window); break;
        case Capture: showCapture(); break;
    }
}

UINT shortcut(UINT key, bool ctrl, bool alt, bool shift) {
    if (alt && !ctrl && !shift) {
        if (key == VK_LEFT) return Back;
        if (key == VK_RIGHT) return Forward;
    }
    if (!alt && !ctrl && !shift) return key == VK_F5 ? Reload : key == VK_F11 ? FullScreen : 0;
    if (!ctrl || alt) return 0;
    if (key == VK_OEM_PLUS || key == VK_ADD) return Larger;
    if (shift) return 0;
    if (key == '0' || key == VK_NUMPAD0) return Reset;
    if (key == VK_OEM_MINUS || key == VK_SUBTRACT) return Smaller;
    if (key == 'R') return Reload;
    return 0;
}

UINT shortcut(UINT key) {
    return shortcut(key, GetKeyState(VK_CONTROL) < 0, GetKeyState(VK_MENU) < 0, GetKeyState(VK_SHIFT) < 0);
}

// --- Signing in with the normal browser ---

void finishLogin(bool ok) {
    if (!loginReply) return;
    const auto reply = loginReply;
    loginReply = nullptr;
    reply(ok);
}

bool startLogin(const wstring &state, const wstring &query) {
    if (state.size() < 16 || query.empty() || query.size() > 1000) return false;
    const int port = login::listen(std::string(state.begin(), state.end()), [](std::string code, login::Reply reply) {
        finishLogin(false);
        loginReply = reply;
        show(home);
        tell(home, L"code", L"{\"code\":" + quote(wstring(code.begin(), code.end())) + L"}");
    });
    if (!port) return false;
    external((wstring(origin) + L"/desktop/login?poort=" + std::to_wstring(port) + L"&" + query).c_str());
    return true;
}

// --- WebView2 ---

void received(View &view, const Fields &message) {
    const wstring type = get(message, L"type"), id = get(message, L"id");
    const auto reply = [window = view.window, id](const wstring &json) {
        View *target = find(window);
        if (target && !id.empty() && id.find_first_not_of(L"0123456789") == wstring::npos)
            tell(*target, L"reply", L"{\"id\":" + id + L",\"value\":" + json + L"}");
    };
    if (type == L"zoom") {
        const double zoom = number(message, L"data.percent") / 100;
        if (zoom >= .5 && zoom <= 2 && view.controller) view.controller->put_ZoomFactor(zoom);
    } else if (type == L"edit") press(view, get(message, L"data.command") == L"redo" ? 'Y' : 'Z');
    else if (type == L"open") openWindow(get(message, L"data.path"));
    else if (type == L"theme") {
        theme = get(message, L"data.theme");
        remember(L"Theme", theme);
        applyTheme(home);
        for (auto &extra : extras) applyTheme(*extra);
    } else if (type == L"hotkey") {
        bool ok = true;
        if (message.count(L"data.key")) {
            ok = registerHotkey(get(message, L"data.key"));
            if (ok) remember(L"Hotkey", hotkey);
        }
        wstring options;
        for (const auto &option : hotkeys) options += (options.empty() ? L"" : L",") + quote(option.name);
        reply(L"{\"ok\":" + wstring(ok ? L"true" : L"false") + L",\"current\":" + quote(hotkey) + L",\"options\":[" + options + L"]}");
    } else if (type == L"update") {
        const wstring action = get(message, L"data.do");
        if (action == L"check") update::check([reply] { reply(updateJson()); });
        else {
            reply(updateJson());
            if (action == L"install") post(restart);
        }
    } else if (type == L"login")
        reply(startLogin(get(message, L"data.state"), get(message, L"data.query")) ? L"{\"ok\":true}" : L"{\"ok\":false}");
    else if (type == L"notify") notify(get(message, L"data.id"), get(message, L"data.title"), get(message, L"data.body"));
    else if (view.main && type == L"tray") {
        trayRows = rows(message, L"data.rows");
        const int count = int(number(message, L"data.unread"));
        if (count != unread) { unread = count; drawBadge(); }
        drawTray();
    } else if (view.main && type == L"focus") {
        focus = {message.count(L"data.label") > 0, message.count(L"data.pausedMs") > 0, number(message, L"data.endsAt"),
                 number(message, L"data.startedAt"), number(message, L"data.pausedMs"), number(message, L"data.totalMs"),
                 get(message, L"data.label")};
        if (focus.on && !focus.paused) SetTimer(home.window, clockTimer, 1000, nullptr);
        else KillTimer(home.window, clockTimer);
        drawTray();
    } else if (view.main && type == L"menu") {
        goRows = rows(message, L"data.go");
        helpRows = rows(message, L"data.help");
        popup(goRows, Rows, goMenu);
        popup(helpRows, Rows + 100, helpMenu);
        endHelp(!helpRows.empty() && !helpRows.back().separator);
        menuArrived = true;
    }
}

// Read-only smoke test of the packaged app in the real WebView2.
void smokeTest() {
    double bigger = 0, reset = 0;
    command(Larger, home);
    home.controller->get_ZoomFactor(&bigger);
    command(Reset, home);
    home.controller->get_ZoomFactor(&reset);
    if (bigger < 1.09 || reset != 1) { PostQuitMessage(5); return; }
    if (FAILED(home.web->ExecuteScript(
        L"window.addEventListener('homebase:blood-go',e=>{e.stopImmediatePropagation();e.preventDefault();window.bloodMenu=e.detail},"
        L"{capture:true,once:true});location.origin==='https://homebase.dashboard-exit.com' && document.title.includes('Homebase') && "
        L"/HomebaseBlood\\/[0-9.]+ \\(win32\\)/.test(navigator.userAgent) && window.homebaseDesktop?.platform==='win32' && "
        L"typeof window.hbNative==='function'",
        Callback<ICoreWebView2ExecuteScriptCompletedHandler>([](HRESULT hr, PCWSTR value) -> HRESULT {
            if (FAILED(hr) || !value || lstrcmpW(value, L"true")) { PostQuitMessage(6); return S_OK; }
            command(Page + 1, home);
            SetTimer(home.window, smokeTimer, 2000, nullptr);
            return S_OK;
        }).Get()))) PostQuitMessage(6);
}

void finishSmoke() {
    KillTimer(home.window, smokeTimer);
    if (!menuArrived || goRows.size() < 6 || trayRows.size() < 6) { PostQuitMessage(12); return; }
    home.web->ExecuteScript(L"window.bloodMenu", Callback<ICoreWebView2ExecuteScriptCompletedHandler>(
        [](HRESULT hr, PCWSTR value) -> HRESULT {
            if (FAILED(hr) || !value || lstrcmpW(value, L"\"/inbox\"")) { PostQuitMessage(11); return S_OK; }
            ShowWindow(home.window, SW_MINIMIZE);
            BOOL showing = TRUE;
            home.controller->get_IsVisible(&showing);
            bool ok = !showing;
            ComPtr<ICoreWebView2_19> memory;
            if (SUCCEEDED(home.web.As(&memory))) {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL level;
                ok = ok && SUCCEEDED(memory->get_MemoryUsageTargetLevel(&level)) && level == COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW;
            }
            ShowWindow(home.window, SW_RESTORE);
            home.controller->get_IsVisible(&showing);
            // Closing only hides the main window, and the tray brings it back.
            SendMessageW(home.window, WM_CLOSE, 0, 0);
            ok = ok && showing && !IsWindowVisible(home.window);
            command(Open, home);
            PostQuitMessage(ok && IsWindowVisible(home.window) ? 0 : 7);
            return S_OK;
        }).Get());
}

void addScript(View &view, std::function<void()> then) {
    const wstring script = wstring(L"(()=>{const hbConfig={origin:'") + origin + L"',platform:'win32',version:'" + Labels::Version +
        L"',main:" + (view.main ? L"true" : L"false") + L"};" + bridgeSource + L"})()";
    view.web->AddScriptToExecuteOnDocumentCreated(script.c_str(),
        Callback<ICoreWebView2AddScriptToExecuteOnDocumentCreatedCompletedHandler>([then](HRESULT, PCWSTR) -> HRESULT { then(); return S_OK; }).Get());
}

HRESULT ready(HWND window, HRESULT hr, ICoreWebView2Controller *created) {
    View *found = find(window);
    if (!found) { if (created) created->Close(); return S_OK; }
    View &view = *found;
    const auto failed = [&] { if (view.main) PostMessageW(window, showError, 0, 0); else DestroyWindow(window); return S_OK; };
    if (FAILED(hr) || !created) return failed();
    view.controller = created;
    ComPtr<ICoreWebView2Settings> settings;
    EventRegistrationToken token;
    // The controller owns its events and is explicitly closed on the UI thread.
    // The callbacks look their window up again and never keep it alive.
    if (FAILED(view.controller->get_CoreWebView2(&view.web)) || FAILED(view.web->get_Settings(&settings)) ||
        FAILED(settings->put_AreHostObjectsAllowed(FALSE)) ||
        FAILED(view.web->add_WebMessageReceived(Callback<ICoreWebView2WebMessageReceivedEventHandler>(
            [window](ICoreWebView2 *, ICoreWebView2WebMessageReceivedEventArgs *args) -> HRESULT {
                PWSTR from = nullptr, text = nullptr;
                View *view = find(window);
                if (view && SUCCEEDED(args->get_Source(&from)) && from && inHomebase(from) &&
                    SUCCEEDED(args->TryGetWebMessageAsString(&text)) && text && wcslen(text) < 200000) received(*view, parse(text));
                CoTaskMemFree(from);
                CoTaskMemFree(text);
                return S_OK;
            }).Get(), &token)) ||
        FAILED(view.web->add_NavigationStarting(Callback<ICoreWebView2NavigationStartingEventHandler>(
            [](ICoreWebView2 *, ICoreWebView2NavigationStartingEventArgs *args) -> HRESULT {
                PWSTR url = nullptr;
                args->get_Uri(&url);
                const int target = route(url);
                if (target != 1) args->put_Cancel(TRUE);
                if (target == 2) external(url);
                CoTaskMemFree(url);
                return S_OK;
            }).Get(), &token)) ||
        FAILED(view.web->add_NewWindowRequested(Callback<ICoreWebView2NewWindowRequestedEventHandler>(
            [](ICoreWebView2 *web, ICoreWebView2NewWindowRequestedEventArgs *args) -> HRESULT {
                PWSTR url = nullptr;
                args->put_Handled(TRUE);
                args->get_Uri(&url);
                const int target = route(url);
                if (target == 1) web->Navigate(url);
                if (target == 2) external(url);
                CoTaskMemFree(url);
                return S_OK;
            }).Get(), &token)) ||
        FAILED(view.web->add_WindowCloseRequested(Callback<ICoreWebView2WindowCloseRequestedEventHandler>(
            [window](ICoreWebView2 *, IUnknown *) -> HRESULT {
                if (window != home.window) PostMessageW(window, WM_CLOSE, 0, 0);
                return S_OK;
            }).Get(), &token)) ||
        FAILED(view.web->add_ProcessFailed(Callback<ICoreWebView2ProcessFailedEventHandler>(
            [window](ICoreWebView2 *web, ICoreWebView2ProcessFailedEventArgs *args) -> HRESULT {
                COREWEBVIEW2_PROCESS_FAILED_KIND kind;
                if (FAILED(args->get_ProcessFailedKind(&kind))) return S_OK;
                if (kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED) web->Reload();
                else if (kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED && window == home.window)
                    PostMessageW(window, showError, 0, 0);
                return S_OK;
            }).Get(), &token)) ||
        FAILED(view.web->add_NavigationCompleted(Callback<ICoreWebView2NavigationCompletedEventHandler>(
            [window](ICoreWebView2 *, ICoreWebView2NavigationCompletedEventArgs *args) -> HRESULT {
                BOOL ok = FALSE;
                COREWEBVIEW2_WEB_ERROR_STATUS error;
                View *view = find(window);
                if (!view || !view->main || (SUCCEEDED(args->get_WebErrorStatus(&error)) &&
                    error == COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED)) return S_OK;
                args->get_IsSuccess(&ok);
                const wstring url = source(home);
                if (!ok) finishLogin(false);
                else if (inHomebase(url) && url.find(L"/desktop/login") == wstring::npos)
                    finishLogin(url.compare(_countof(origin) - 1, 6, L"/login") != 0);
                // An error page of the site itself is not a lost connection.
                const bool http = error == COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN;
                if (!smoke) setOffline(!ok && !http);
                else if (ok) smokeTest();
                else PostQuitMessage(4);
                return S_OK;
            }).Get(), &token)) ||
        FAILED(view.controller->add_AcceleratorKeyPressed(Callback<ICoreWebView2AcceleratorKeyPressedEventHandler>(
            [window](ICoreWebView2Controller *, ICoreWebView2AcceleratorKeyPressedEventArgs *args) -> HRESULT {
                COREWEBVIEW2_KEY_EVENT_KIND kind;
                UINT key;
                if (SUCCEEDED(args->get_KeyEventKind(&kind)) &&
                    (kind == COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN || kind == COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN) &&
                    SUCCEEDED(args->get_VirtualKey(&key))) {
                    if (UINT id = shortcut(key)) {
                        args->put_Handled(TRUE);
                        // WebView2 blocks synchronous browser calls inside this event.
                        PostMessageW(window, WM_COMMAND, id, 0);
                    }
                }
                return S_OK;
            }).Get(), &token))) return failed();
    ComPtr<ICoreWebView2Settings2> agent;
    PWSTR current = nullptr;
    if (SUCCEEDED(settings.As(&agent)) && SUCCEEDED(agent->get_UserAgent(&current)) && current)
        agent->put_UserAgent((wstring(current) + L" HomebaseBlood/" + Labels::Version + L" (win32)").c_str());
    CoTaskMemFree(current);
    applyTheme(view);
    resize(view);
    visibility(view);
    if (GetForegroundWindow() == window) focusPage(view);
    addScript(view, [window] {
        if (View *view = find(window)) navigate(*view, view->main ? page(0) : origin + view->path);
    });
    return S_OK;
}

HRESULT createWebView(HWND window) {
    return environment->CreateCoreWebView2Controller(window, Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
        [window](HRESULT hr, ICoreWebView2Controller *created) { return ready(window, hr, created); }).Get());
}

HRESULT start() {
    PWSTR local = nullptr;
    HRESULT hr = SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &local);
    if (FAILED(hr)) return hr;
    const wstring folder = wstring(local) + L"\\Homebase Blood\\WebView2";
    CoTaskMemFree(local);
    // Notifications and the focus timer keep their pace while the window is hidden.
    auto options = Make<CoreWebView2EnvironmentOptions>();
    options->put_AdditionalBrowserArguments(L"--disable-background-timer-throttling --disable-features=IntensiveWakeUpThrottling");
    return CreateCoreWebView2EnvironmentWithOptions(nullptr, folder.c_str(), options.Get(),
        Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
            [](HRESULT result, ICoreWebView2Environment *created) -> HRESULT {
                environment = created;
                if (home.window && (FAILED(result) || !created || FAILED(createWebView(home.window))))
                    PostMessageW(home.window, showError, 0, 0);
                return S_OK;
            }).Get());
}

void openWindow(const wstring &path) {
    if (!localPath(path) || !environment || extras.size() >= 20) return;
    const bool capture = path.rfind(L"/vastleggen", 0) == 0;
    RECT base;
    GetWindowRect(home.window, &base);
    const int dpi = int(GetDpiForWindow(home.window)), offset = 28 * (int(extras.size()) % 6 + 1);
    const int width = MulDiv(capture ? 530 : 1100, dpi, 96), height = capture ? MulDiv(620, dpi, 96) : base.bottom - base.top;
    auto view = std::make_unique<View>();
    view->path = path;
    HWND window = CreateWindowExW(0, L"HomebaseBloodExtra", Labels::Title, WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN,
        capture ? (GetSystemMetrics(SM_CXSCREEN) - width) / 2 : base.left + offset,
        capture ? (GetSystemMetrics(SM_CYSCREEN) - height) / 2 : base.top + offset,
        capture || width < base.right - base.left ? width : base.right - base.left, height,
        nullptr, nullptr, GetModuleHandleW(nullptr), nullptr);
    if (!window) return;
    view->window = window;
    extras.push_back(std::move(view));
    applyTheme(*extras.back());
    ShowWindow(window, SW_SHOWNORMAL);
    SetForegroundWindow(window);
    if (FAILED(createWebView(window))) DestroyWindow(window);
}

// --- Window events ---

void savePosition() {
    WINDOWPLACEMENT place{sizeof place};
    if (!home.full && GetWindowPlacement(home.window, &place))
        RegSetKeyValueW(HKEY_CURRENT_USER, settingsKey, L"Window", REG_BINARY, &place, sizeof place);
}

void restorePosition() {
    WINDOWPLACEMENT place{};
    DWORD size = sizeof place;
    const LSTATUS result = RegGetValueW(HKEY_CURRENT_USER, settingsKey, L"Window", RRF_RT_REG_BINARY, nullptr, &place, &size);
    const bool ok = !result && size == sizeof place && place.length == sizeof place &&
        MonitorFromRect(&place.rcNormalPosition, MONITOR_DEFAULTTONULL) &&
        place.rcNormalPosition.right - place.rcNormalPosition.left >= 400;
    if (ok && !smoke) {
        if (place.showCmd != SW_SHOWMAXIMIZED) place.showCmd = SW_SHOWNORMAL;
        SetWindowPlacement(home.window, &place);
    } else ShowWindow(home.window, SW_SHOWNORMAL);
}

LRESULT CALLBACK events(HWND hwnd, UINT msg, WPARAM w, LPARAM l) {
    static const UINT taskbarCreated = RegisterWindowMessageW(L"TaskbarCreated"), taskbarButton = RegisterWindowMessageW(L"TaskbarButtonCreated");
    View *view = find(hwnd);
    const bool main = view == &home && view->window;
    if (main && msg == taskbarCreated) addTray(); // Explorer restarted.
    if (main && msg == taskbarButton && SUCCEEDED(CoCreateInstance(CLSID_TaskbarList, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&taskbar)))) {
        drawBadge();
        drawTray();
    }
    switch (msg) {
        case runOnWindow: {
            std::unique_ptr<std::function<void()>> task(reinterpret_cast<std::function<void()> *>(l));
            (*task)();
            return 0;
        }
        case WM_COMMAND: if (view) command(LOWORD(w), *view); return 0;
        case WM_HOTKEY: showCapture(); return 0;
        case showAgain: show(home); return 0;
        case quitNow: quitting = true; DestroyWindow(home.window); return 0;
        case trayEvent:
            if (LOWORD(l) == NIN_SELECT || LOWORD(l) == NIN_KEYSELECT) show(home);
            else if (LOWORD(l) == NIN_BALLOONUSERCLICK) {
                if (noticeId == L"update") restart();
                else { show(home); if (!noticeId.empty()) act(noticeId, L""); }
            } else if (LOWORD(l) == WM_CONTEXTMENU) {
                HMENU menu;
                if (trayRows.empty()) {
                    menu = CreatePopupMenu();
                    AppendMenuW(menu, MF_STRING, Open, Labels::Open);
                    AppendMenuW(menu, MF_STRING, Quit, Labels::Quit);
                } else menu = popup(trayRows, Rows + 200);
                SetForegroundWindow(hwnd);
                TrackPopupMenu(menu, TPM_RIGHTBUTTON, GET_X_LPARAM(w), GET_Y_LPARAM(w), 0, hwnd, nullptr);
                DestroyMenu(menu);
            }
            return 0;
        case WM_TIMER:
            if (w == wakeTimer) tell(home, L"wake");
            else if (w == clockTimer) drawTray();
            else if (w == updateTimer) update::check({});
            else if (w == firstUpdate) { KillTimer(hwnd, firstUpdate); update::check({}); }
            else if (w == retryTimer) navigate(home, page(0));
            else if (w == smokeTimer) finishSmoke();
            return 0;
        case WM_ACTIVATE: if (main && LOWORD(w)) tell(home, L"wake"); break;
        case WM_POWERBROADCAST: if (main && w == PBT_APMRESUMEAUTOMATIC) tell(home, L"wake"); break;
        case WM_SETTINGCHANGE: if (view) applyTheme(*view); break;
        case WM_SETFOCUS:
            if (main && home.offline) SetFocus(retry);
            else if (view) focusPage(*view);
            return 0;
        case WM_MOVE:
            if (view && view->controller) view->controller->NotifyParentWindowPositionChanged();
            break;
        case WM_SIZE:
            if (view && view->minimized != (w == SIZE_MINIMIZED)) {
                view->minimized = w == SIZE_MINIMIZED;
                visibility(*view);
            }
            if (view) resize(*view);
            return 0;
        case WM_DPICHANGED: {
            const RECT &r = *reinterpret_cast<RECT *>(l);
            SetWindowPos(hwnd, nullptr, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_NOZORDER | SWP_NOACTIVATE);
            return 0;
        }
        case WM_GETMINMAXINFO:
            reinterpret_cast<MINMAXINFO *>(l)->ptMinTrackSize = main ? POINT{720, 480} : POINT{380, 500};
            return 0;
        case WM_CLOSE:
            if (!main || quitting) break;
            savePosition();
            ShowWindow(hwnd, SW_HIDE);
            visibility(home);
            if (!smoke && setting(L"TrayExplained").empty()) {
                remember(L"TrayExplained", L"1");
                notify(L"", Labels::TrayTitle, Labels::TrayBody);
            }
            return 0;
        case WM_ENDSESSION:
            if (main && w) { quitting = true; savePosition(); }
            return 0;
        case showError:
            if (!smoke) MessageBoxW(hwnd, Labels::Failed, Labels::Title, MB_OK | MB_ICONERROR);
            PostQuitMessage(3);
            return 0;
        case WM_DESTROY:
            if (main) {
                if (!smoke && IsWindowVisible(hwnd)) savePosition();
                auto data = trayData(0);
                Shell_NotifyIconW(NIM_DELETE, &data);
                // Install a waiting update on exit, as restart() already did.
                if (!smoke) update::install(false);
                if (home.controller) home.controller->Close();
                home.window = nullptr;
                PostQuitMessage(0);
            } else if (view) {
                if (view->controller) view->controller->Close();
                for (size_t i = 0; i < extras.size(); ++i) if (extras[i].get() == view) { extras.erase(extras.begin() + i); break; }
            }
            return 0;
    }
    return DefWindowProcW(hwnd, msg, w, l);
}

int test() {
    for (UINT i = 0; i < _countof(titles); ++i) if (page(i).empty() || route(page(i).c_str()) != 1) return 20 + i;
    if (page(0) != L"https://homebase.dashboard-exit.com/mijn-werk") return 26;
    if (page(5) != L"https://homebase.dashboard-exit.com/instellingen" || !page(6).empty()) return 27;
    if (route(L"https://user@homebase.dashboard-exit.com/") != 0) return 28;
    if (route(L"https://homebase.dashboard-exit.com.example.org/") != 2) return 29;
    if (route(L"file:///C:/test") || route(L"javascript:alert(1)")) return 30;
    if (route(L"https://login.microsoftonline.com:443/") != 1 ||
        route(L"https://homebase.dashboard-exit.com:444/") != 2) return 31;
    if (route(L"mailto:voorbeeld@example.org") != 2 || route(L"tel:+31000000000") != 2) return 32;
    if (hb_zoom(1, 1) != 1.1 || hb_zoom(2, 1) != 2 || hb_zoom(0.5, -1) != 0.5 || hb_zoom(1.6, 0) != 1) return 33;
    if (!inHomebase(page(0)) || inHomebase(L"https://homebase.dashboard-exit.com.example.org/")) return 34;
    if (!localPath(L"/p/1?a=b") || localPath(L"//example.org") || localPath(L"/a\\b") || localPath(L"x")) return 35;
    const Fields f = parse(L"type=tray\ndata.rows.length=2\ndata.rows.0.label=A=B\\n\\\\C\ndata.rows.0.off=true");
    const auto r = rows(f, L"data.rows");
    if (get(f, L"type") != L"tray" || r.size() != 2 || r[0].label != L"A=B\n\\C" || !r[0].off || !r[1].separator) return 36;
    if (quote(L"a\"\\\n") != L"\"a\\\"\\\\\\u000a\"" || clockText(1478000) != L"24:38" || clockText(3899000) != L"1:04:59") return 37;
    if (shortcut('R', true, false, false) != Reload || shortcut(VK_F11, false, false, false) != FullScreen || shortcut('Z', true, false, false)) return 38;
    if (int code = login::test()) return code;
    return update::test();
}

int run() {
    int argc = 0;
    auto argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    const bool testing = argc == 2 && !lstrcmpW(argv[1], L"--test");
    smoke = argc == 2 && !lstrcmpW(argv[1], L"--smoke");
    LocalFree(argv);
    if (testing) return test();
    // One instance: starting the app again shows the window from the tray.
    HANDLE single = CreateMutexW(nullptr, FALSE, L"Local\\HomebaseBlood");
    if (single && GetLastError() == ERROR_ALREADY_EXISTS) {
        HWND other = FindWindowW(L"HomebaseBlood", nullptr);
        DWORD process = 0;
        GetWindowThreadProcessId(other, &process);
        AllowSetForegroundWindow(process);
        PostMessageW(other, showAgain, 0, 0);
        return smoke ? 13 : 0;
    }
    theme = setting(L"Theme");
    WNDCLASSEXW wc{sizeof wc};
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    wc.hIcon = LoadIconW(wc.hInstance, MAKEINTRESOURCEW(1));
    wc.hbrBackground = CreateSolidBrush(dark() ? RGB(0x16, 0x19, 0x1a) : RGB(0xf6, 0xf8, 0xf2));
    wc.lpfnWndProc = events;
    wc.lpszClassName = L"HomebaseBloodExtra";
    if (!RegisterClassExW(&wc)) return 8;
    wc.lpszClassName = L"HomebaseBlood";
    if (!RegisterClassExW(&wc)) return 8;
    RECT screen{};
    SystemParametersInfoW(SPI_GETWORKAREA, 0, &screen, 0);
    int w = screen.right - screen.left, h = screen.bottom - screen.top;
    int width = w < 1320 ? w : 1320, height = h < 860 ? h : 860;
    home.main = true;
    home.window = CreateWindowExW(0, wc.lpszClassName, Labels::Title, WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN,
        screen.left + (w - width) / 2, screen.top + (h - height) / 2, width, height,
        nullptr, makeMenu(), wc.hInstance, nullptr);
    if (!home.window) return 9;
    applyTheme(home);
    update::changed = [] {
        const wstring json = updateJson();
        tell(home, L"update", json);
        for (auto &extra : extras) tell(*extra, L"update", json);
    };
    if (FAILED(start())) PostMessageW(home.window, showError, 0, 0);
    retry = CreateWindowExW(0, L"BUTTON", Labels::Retry, WS_CHILD | WS_TABSTOP | BS_PUSHBUTTON,
        0, 0, 0, 0, home.window, reinterpret_cast<HMENU>(UINT_PTR(Retry)), wc.hInstance, nullptr);
    addTray();
    restorePosition();
    SetTimer(home.window, wakeTimer, 45000, nullptr);
    if (!smoke) {
        registerHotkey(setting(L"Hotkey"));
        SetTimer(home.window, firstUpdate, 5000, nullptr);
        SetTimer(home.window, updateTimer, 4 * 3600 * 1000, nullptr);
    }
    MSG message{};
    BOOL result;
    while ((result = GetMessageW(&message, nullptr, 0, 0)) > 0) {
        if ((message.message == WM_KEYDOWN || message.message == WM_SYSKEYDOWN) &&
            (find(message.hwnd) || message.hwnd == retry)) {
            if (UINT id = shortcut(static_cast<UINT>(message.wParam))) { command(id, active()); continue; }
        }
        TranslateMessage(&message);
        DispatchMessageW(&message);
    }
    extras.clear();
    home.web.Reset();
    home.controller.Reset();
    environment.Reset();
    taskbar.Reset();
    if (home.window) { quitting = true; DestroyWindow(home.window); }
    return result < 0 ? 10 : static_cast<int>(message.wParam);
}
} // namespace

void post(std::function<void()> task) {
    auto copy = new std::function<void()>(std::move(task));
    if (!home.window || !PostMessageW(home.window, runOnWindow, 0, reinterpret_cast<LPARAM>(copy))) delete copy;
}

extern "C" uint8_t hb_run() {
    if (FAILED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED))) return 1;
    const auto code = run();
    CoUninitialize();
    return static_cast<uint8_t>(code);
}
