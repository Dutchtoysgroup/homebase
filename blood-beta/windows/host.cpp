// Win32 and WebView2 callbacks for the native Blood executable.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <urlmon.h>
#include <strsafe.h>
#include <wrl.h>
#include <stdint.h>
#include <wchar.h>
#include "WebView2.h"
#include "Labels.h"

using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;

extern "C" const char *hb_path(int32_t);
extern "C" int32_t hb_destination(const char *, const char *, int64_t);
extern "C" double hb_zoom(double, int64_t);

namespace {
constexpr wchar_t origin[] = L"https://homebase.dashboard-exit.com";
constexpr const wchar_t *titles[] = {
    Labels::Work, Labels::Inbox, Labels::Boards, Labels::Notes, Labels::Focus, Labels::Settings
};
enum Command : UINT { Back = 1, Forward, Reload, Larger, Smaller, Reset, Retry, Page = 10 };
constexpr UINT showError = WM_APP + 1;
HWND window;
HWND retry;
bool smoke, offline, minimized;
UINT menuRequest;
ComPtr<ICoreWebView2Controller> controller;
ComPtr<ICoreWebView2> web;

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

bool page(int index, wchar_t (&url)[128]) {
    const char *path = hb_path(index);
    size_t n;
    if (!path || FAILED(StringCchLengthA(path, 64, &n)) || n <= 1 || path[0] != '/') return false;
    StringCchCopyW(url, _countof(url), origin);
    for (size_t i = 0; i < n; ++i) {
        if (i && (path[i] < 'a' || path[i] > 'z') && path[i] != '-') return false;
        url[_countof(origin) - 1 + i] = path[i];
    }
    url[_countof(origin) - 1 + n] = 0;
    return true;
}

void external(PCWSTR url) {
    if (reinterpret_cast<INT_PTR>(ShellExecuteW(window, L"open", url, nullptr, nullptr, SW_SHOWNORMAL)) <= 32)
        MessageBeep(MB_ICONEXCLAMATION);
}

void resize() {
    RECT bounds;
    GetClientRect(window, &bounds);
    if (controller && !minimized) controller->put_Bounds(bounds);
    if (retry && offline && !minimized) MoveWindow(retry, 0, 0, bounds.right, bounds.bottom, TRUE);
}

void visibility() {
    if (!controller) return;
    const bool hidden = minimized || offline;
    controller->put_IsVisible(!hidden);
    // Let Edge reclaim memory in the background without suspending timers.
    ComPtr<ICoreWebView2_19> memory;
    if (SUCCEEDED(web.As(&memory)))
        memory->put_MemoryUsageTargetLevel(hidden ? COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
                                                  : COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL);
}

void setOffline(bool failed) {
    if (offline == failed) return;
    offline = failed;
    visibility();
    resize();
    ShowWindow(retry, failed ? SW_SHOW : SW_HIDE);
    if (failed) SetFocus(retry);
    else controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
}

void go(int index) {
    wchar_t url[128];
    setOffline(false);
    if (!page(index, url) || FAILED(web->Navigate(url))) {
        if (smoke) PostQuitMessage(4);
        else setOffline(true);
    }
}

void finishSmoke();

// Dispatch only a validated, static Blood path in the Homebase document.
// Fall back to an ordinary navigation during sign-in, offline or on an older site.
void menuPage(int index) {
    const UINT generation = ++menuRequest;
    PWSTR source = nullptr;
    const bool home = !offline && SUCCEEDED(web->get_Source(&source)) && source &&
        wcsncmp(source, origin, _countof(origin) - 1) == 0 && source[_countof(origin) - 1] == L'/';
    CoTaskMemFree(source);
    wchar_t url[128], script[320];
    if (home && page(index, url) && SUCCEEDED(StringCchPrintfW(script, _countof(script),
        L"location.origin === '%s' && !window.dispatchEvent(new CustomEvent('homebase:blood-go',"
        L"{detail:'%s',cancelable:true}))", origin, url + _countof(origin) - 1))) {
        const HRESULT started = web->ExecuteScript(script,
            Callback<ICoreWebView2ExecuteScriptCompletedHandler>([index, generation](HRESULT hr, PCWSTR value) -> HRESULT {
                if (!window || !web || generation != menuRequest) return S_OK;
                const bool handled = SUCCEEDED(hr) && value && !lstrcmpW(value, L"true");
                if (smoke) {
                    if (handled) finishSmoke();
                    else PostQuitMessage(11);
                } else if (!handled) go(index);
                return S_OK;
            }).Get());
        if (SUCCEEDED(started)) return;
    }
    if (smoke) PostQuitMessage(11);
    else go(index);
}

void command(UINT id) {
    if (!web) return;
    if (id >= Page && id < Page + _countof(titles)) return menuPage(id - Page);
    switch (id) {
        case Back: web->GoBack(); break;
        case Forward: web->GoForward(); break;
        case Retry: go(0); break;
        case Reload: if (offline) go(0); else web->Reload(); break;
        case Larger: case Smaller: case Reset: {
            double current;
            if (SUCCEEDED(controller->get_ZoomFactor(&current))) {
                const double zoom = hb_zoom(current, id == Larger ? 1 : id == Smaller ? -1 : 0);
                if (zoom >= 0.5 && zoom <= 2.0) controller->put_ZoomFactor(zoom);
            }
            break;
        }
    }
}

UINT shortcut(UINT key, bool ctrl, bool alt, bool shift) {
    if (alt && !ctrl && !shift) {
        if (key == VK_LEFT) return Back;
        if (key == VK_RIGHT) return Forward;
    }
    if (key == VK_F5 && !alt && !ctrl && !shift) return Reload;
    if (!ctrl || alt) return 0;
    if (key == VK_OEM_PLUS || key == VK_ADD) return Larger;
    if (shift) return 0;
    if (key >= '1' && key <= '6') return Page + key - '1';
    if (key == '0' || key == VK_NUMPAD0) return Reset;
    if (key == VK_OEM_MINUS || key == VK_SUBTRACT) return Smaller;
    if (key == 'R') return Reload;
    return 0;
}

UINT shortcut(UINT key) {
    return shortcut(key, GetKeyState(VK_CONTROL) < 0, GetKeyState(VK_MENU) < 0, GetKeyState(VK_SHIFT) < 0);
}

HMENU makeMenu() {
    HMENU bar = CreateMenu(), go = CreatePopupMenu(), view = CreatePopupMenu();
    AppendMenuW(go, MF_STRING, Back, Labels::Back);
    AppendMenuW(go, MF_STRING, Forward, Labels::Forward);
    AppendMenuW(go, MF_SEPARATOR, 0, nullptr);
    for (UINT i = 0; i < _countof(titles); ++i) {
        wchar_t text[128];
        StringCchPrintfW(text, _countof(text), L"%s\tCtrl+%u", titles[i], i + 1);
        AppendMenuW(go, MF_STRING, Page + i, text);
    }
    AppendMenuW(view, MF_STRING, Reload, Labels::Reload);
    AppendMenuW(view, MF_STRING, Larger, Labels::Larger);
    AppendMenuW(view, MF_STRING, Smaller, Labels::Smaller);
    AppendMenuW(view, MF_STRING, Reset, Labels::Reset);
    AppendMenuW(bar, MF_POPUP, reinterpret_cast<UINT_PTR>(go), Labels::Go);
    AppendMenuW(bar, MF_POPUP, reinterpret_cast<UINT_PTR>(view), Labels::View);
    return bar;
}

void smokeTest() {
    double bigger = 0, reset = 0;
    command(Larger);
    controller->get_ZoomFactor(&bigger);
    command(Reset);
    controller->get_ZoomFactor(&reset);
    if (bigger < 1.09 || reset != 1) { PostQuitMessage(5); return; }
    if (FAILED(web->ExecuteScript(
        L"window.addEventListener('homebase:blood-go',e=>{e.stopImmediatePropagation();"
        L"if(e.detail==='/inbox')e.preventDefault()},{capture:true,once:true});"
        L"location.origin === 'https://homebase.dashboard-exit.com' && document.title.includes('Homebase')",
        Callback<ICoreWebView2ExecuteScriptCompletedHandler>([](HRESULT hr, PCWSTR value) -> HRESULT {
            if (FAILED(hr) || !value || lstrcmpW(value, L"true")) { PostQuitMessage(6); return S_OK; }
            command(Page + 1);
            return S_OK;
        }).Get()))) PostQuitMessage(6);
}

void finishSmoke() {
    ShowWindow(window, SW_MINIMIZE);
    BOOL showing = TRUE;
    controller->get_IsVisible(&showing);
    bool ok = !showing;
    ComPtr<ICoreWebView2_19> memory;
    if (SUCCEEDED(web.As(&memory))) {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL level;
        ok = ok && SUCCEEDED(memory->get_MemoryUsageTargetLevel(&level)) &&
            level == COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW;
    }
    ShowWindow(window, SW_RESTORE);
    controller->get_IsVisible(&showing);
    PostQuitMessage(ok && showing ? 0 : 7);
}

HRESULT ready(HRESULT hr, ICoreWebView2Controller *created) {
    if (!window) return S_OK;
    if (FAILED(hr) || !created) { PostMessageW(window, showError, 0, 0); return S_OK; }
    controller = created;
    ComPtr<ICoreWebView2Settings> settings;
    EventRegistrationToken token;
    // The controller owns its events and is explicitly closed on the UI thread.
    // The callbacks never capture a strong reference back to it.
    if (FAILED(controller->get_CoreWebView2(&web)) || FAILED(web->get_Settings(&settings)) ||
        FAILED(settings->put_AreHostObjectsAllowed(FALSE)) || FAILED(settings->put_IsWebMessageEnabled(FALSE)) ||
        FAILED(web->add_NavigationStarting(Callback<ICoreWebView2NavigationStartingEventHandler>(
            [](ICoreWebView2 *, ICoreWebView2NavigationStartingEventArgs *args) -> HRESULT {
                PWSTR url = nullptr;
                BOOL user = FALSE, redirect = TRUE;
                args->get_Uri(&url);
                const int target = route(url);
                if (target != 1) args->put_Cancel(TRUE);
                if (target == 2 && SUCCEEDED(args->get_IsUserInitiated(&user)) && user &&
                    SUCCEEDED(args->get_IsRedirected(&redirect)) && !redirect) external(url);
                CoTaskMemFree(url);
                return S_OK;
            }).Get(), &token)) ||
        FAILED(web->add_NewWindowRequested(Callback<ICoreWebView2NewWindowRequestedEventHandler>(
            [](ICoreWebView2 *, ICoreWebView2NewWindowRequestedEventArgs *args) -> HRESULT {
                PWSTR url = nullptr;
                BOOL user = FALSE;
                args->put_Handled(TRUE);
                args->get_Uri(&url);
                const int target = route(url);
                if (target == 1) web->Navigate(url);
                if (target == 2 && SUCCEEDED(args->get_IsUserInitiated(&user)) && user) external(url);
                CoTaskMemFree(url);
                return S_OK;
            }).Get(), &token)) ||
        FAILED(web->add_NavigationCompleted(Callback<ICoreWebView2NavigationCompletedEventHandler>(
            [](ICoreWebView2 *, ICoreWebView2NavigationCompletedEventArgs *args) -> HRESULT {
                BOOL ok = FALSE;
                COREWEBVIEW2_WEB_ERROR_STATUS error;
                if (SUCCEEDED(args->get_WebErrorStatus(&error)) &&
                    error == COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED) return S_OK;
                args->get_IsSuccess(&ok);
                if (!smoke) setOffline(!ok);
                else if (ok) smokeTest();
                else PostQuitMessage(4);
                return S_OK;
            }).Get(), &token)) ||
        FAILED(controller->add_AcceleratorKeyPressed(Callback<ICoreWebView2AcceleratorKeyPressedEventHandler>(
            [](ICoreWebView2Controller *, ICoreWebView2AcceleratorKeyPressedEventArgs *args) -> HRESULT {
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
            }).Get(), &token))) {
        PostMessageW(window, showError, 0, 0);
        return S_OK;
    }
    resize();
    visibility();
    if (GetForegroundWindow() == window) controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
    go(0);
    return S_OK;
}

HRESULT start() {
    PWSTR local = nullptr;
    HRESULT hr = SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &local);
    if (FAILED(hr)) return hr;
    wchar_t folder[1024];
    hr = StringCchPrintfW(folder, _countof(folder), L"%s\\Homebase Blood\\WebView2", local);
    CoTaskMemFree(local);
    if (FAILED(hr)) return hr;
    return CreateCoreWebView2EnvironmentWithOptions(nullptr, folder, nullptr,
        Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
            [](HRESULT result, ICoreWebView2Environment *environment) -> HRESULT {
                if (window && (FAILED(result) || !environment || FAILED(environment->CreateCoreWebView2Controller(window,
                    Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(ready).Get()))))
                    PostMessageW(window, showError, 0, 0);
                return S_OK;
            }).Get());
}

LRESULT CALLBACK events(HWND hwnd, UINT msg, WPARAM w, LPARAM l) {
    switch (msg) {
        case WM_COMMAND: command(LOWORD(w)); return 0;
        case WM_SETFOCUS:
            if (offline) SetFocus(retry);
            else if (controller) controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
            return 0;
        case WM_MOVE:
            if (controller) controller->NotifyParentWindowPositionChanged();
            break;
        case WM_SIZE:
            if (minimized != (w == SIZE_MINIMIZED)) {
                minimized = w == SIZE_MINIMIZED;
                visibility();
            }
            if (window) resize();
            return 0;
        case WM_DPICHANGED: {
            const RECT &r = *reinterpret_cast<RECT *>(l);
            SetWindowPos(hwnd, nullptr, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_NOZORDER | SWP_NOACTIVATE);
            return 0;
        }
        case WM_GETMINMAXINFO: {
            auto info = reinterpret_cast<MINMAXINFO *>(l);
            info->ptMinTrackSize = {720, 480};
            return 0;
        }
        case showError:
            if (!smoke) MessageBoxW(hwnd, Labels::Failed, Labels::Title, MB_OK | MB_ICONERROR);
            PostQuitMessage(3);
            return 0;
        case WM_DESTROY:
            window = nullptr;
            PostQuitMessage(0);
            return 0;
    }
    return DefWindowProcW(hwnd, msg, w, l);
}

int test() {
    wchar_t url[128];
    for (UINT i = 0; i < _countof(titles); ++i) {
        if (!page(i, url) || route(url) != 1 || shortcut('1' + i, true, false, false) != Page + i) return 20 + i;
    }
    if (!page(0, url) || lstrcmpW(url, L"https://homebase.dashboard-exit.com/mijn-werk")) return 26;
    if (!page(5, url) || lstrcmpW(url, L"https://homebase.dashboard-exit.com/instellingen") || page(6, url)) return 27;
    if (route(L"https://user@homebase.dashboard-exit.com/") != 0) return 28;
    if (route(L"https://homebase.dashboard-exit.com.example.org/") != 2) return 29;
    if (route(L"file:///C:/test") || route(L"javascript:alert(1)")) return 30;
    if (route(L"https://login.microsoftonline.com:443/") != 1 ||
        route(L"https://homebase.dashboard-exit.com:444/") != 2) return 31;
    if (route(L"mailto:voorbeeld@example.org") != 2 || route(L"tel:+31000000000") != 2) return 32;
    if (hb_zoom(1, 1) != 1.1 || hb_zoom(2, 1) != 2 || hb_zoom(0.5, -1) != 0.5 || hb_zoom(1.6, 0) != 1) return 33;
    return 0;
}

int run() {
    int argc = 0;
    auto argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    const bool testing = argc == 2 && !lstrcmpW(argv[1], L"--test");
    smoke = argc == 2 && !lstrcmpW(argv[1], L"--smoke");
    LocalFree(argv);
    if (testing) return test();
    WNDCLASSEXW wc{sizeof wc};
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    wc.hIcon = LoadIconW(wc.hInstance, MAKEINTRESOURCEW(1));
    wc.hbrBackground = reinterpret_cast<HBRUSH>(COLOR_WINDOW + 1);
    wc.lpszClassName = L"HomebaseBlood";
    wc.lpfnWndProc = events;
    if (!RegisterClassExW(&wc)) return 8;
    RECT screen{};
    SystemParametersInfoW(SPI_GETWORKAREA, 0, &screen, 0);
    int w = screen.right - screen.left, h = screen.bottom - screen.top;
    int width = w < 1320 ? w : 1320, height = h < 860 ? h : 860;
    window = CreateWindowExW(0, wc.lpszClassName, Labels::Title, WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN,
        screen.left + (w - width) / 2, screen.top + (h - height) / 2, width, height,
        nullptr, makeMenu(), wc.hInstance, nullptr);
    if (!window) return 9;
    if (FAILED(start())) PostMessageW(window, showError, 0, 0);
    retry = CreateWindowExW(0, L"BUTTON", Labels::Retry, WS_CHILD | WS_TABSTOP | BS_PUSHBUTTON,
        0, 0, 0, 0, window, reinterpret_cast<HMENU>(Retry), wc.hInstance, nullptr);
    ShowWindow(window, SW_SHOWNORMAL);
    MSG message{};
    BOOL result;
    while ((result = GetMessageW(&message, nullptr, 0, 0)) > 0) {
        if ((message.message == WM_KEYDOWN || message.message == WM_SYSKEYDOWN) &&
            (message.hwnd == window || message.hwnd == retry)) {
            if (UINT id = shortcut(static_cast<UINT>(message.wParam))) { command(id); continue; }
        }
        TranslateMessage(&message);
        DispatchMessageW(&message);
    }
    if (controller) controller->Close();
    web.Reset();
    controller.Reset();
    if (window) DestroyWindow(window);
    return result < 0 ? 10 : static_cast<int>(message.wParam);
}
} // namespace

extern "C" uint8_t hb_run() {
    if (FAILED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED))) return 1;
    const auto code = run();
    CoUninitialize();
    return static_cast<uint8_t>(code);
}
