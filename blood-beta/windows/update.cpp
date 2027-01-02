// Updates come from the same GitHub release as the web app. HTTPS and a digest
// guard the download. The installer must also carry our own signature, whose
// certificate is pinned because it has no public root.
#include "host.h"
#include <bcrypt.h>
#include <shellapi.h>
#include <shlobj.h>
#include <softpub.h>
#include <thread>
#include <vector>
#include <wincrypt.h>
#include <winhttp.h>
#include <wintrust.h>
#include "Labels.h"

namespace update {
State state;
std::function<void()> changed;
namespace {
std::wstring installer;
constexpr char signer[] = "6e62db6bcb7ad0171d351ff90c0b153cb5fa870e087f3f37fd6eb278ca2b21dd";
constexpr wchar_t releases[] = L"/Dutchtoysgroup/homebase/releases/";

std::string hex(const BYTE *data, size_t size) {
    std::string text;
    for (size_t i = 0; i < size; ++i) { text += "0123456789abcdef"[data[i] >> 4]; text += "0123456789abcdef"[data[i] & 15]; }
    return text;
}

std::string sha256(const std::string &data) {
    BYTE hash[32];
    return BCryptHash(BCRYPT_SHA256_ALG_HANDLE, nullptr, 0, reinterpret_cast<PUCHAR>(const_cast<char *>(data.data())),
                      ULONG(data.size()), hash, sizeof hash) == 0 ? hex(hash, sizeof hash) : "";
}

// The feed is small and written by our own workflow. Find "key":"value" after a position.
std::string field(const std::string &json, const std::string &key, size_t from = 0) {
    size_t at = json.find("\"" + key + "\"", from);
    if (at == std::string::npos) return {};
    at = json.find_first_not_of(" \r\n\t:", at + key.size() + 2);
    if (at == std::string::npos || json[at] != '"') return {};
    const size_t end = json.find('"', at + 1);
    return end == std::string::npos ? "" : json.substr(at + 1, end - at - 1);
}

bool version(const std::string &text, int (&parts)[3]) {
    int count = 0, digits = 0;
    parts[0] = parts[1] = parts[2] = 0;
    for (char c : text) {
        if (c == '.') { if (!digits || ++count > 2) return false; digits = 0; }
        else if (c >= '0' && c <= '9' && ++digits <= 5) parts[count] = parts[count] * 10 + c - '0';
        else return false;
    }
    return count == 2 && digits;
}

bool newer(const std::string &next, const std::string &current) {
    int a[3], b[3];
    if (!version(next, a) || !version(current, b)) return false;
    for (int i = 0; i < 3; ++i) if (a[i] != b[i]) return a[i] > b[i];
    return false;
}

std::string narrow(const wchar_t *text) { std::string out; while (*text) out += char(*text++); return out; }
std::wstring wide(const std::string &text) { return std::wstring(text.begin(), text.end()); }

struct Internet {
    HINTERNET handle;
    ~Internet() { if (handle) WinHttpCloseHandle(handle); }
    operator HINTERNET() const { return handle; }
};

bool download(const std::wstring &path, size_t maximum, std::string &body, const std::function<void(int)> &progress = {}) {
    Internet session{WinHttpOpen(L"HomebaseBlood", WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, nullptr, nullptr, 0)};
    Internet connection{session ? WinHttpConnect(session, L"github.com", INTERNET_DEFAULT_HTTPS_PORT, 0) : nullptr};
    Internet request{connection ? WinHttpOpenRequest(connection, L"GET", path.c_str(), nullptr, nullptr, nullptr, WINHTTP_FLAG_SECURE) : nullptr};
    if (!request || !WinHttpSendRequest(request, nullptr, 0, nullptr, 0, 0, 0) || !WinHttpReceiveResponse(request, nullptr)) return false;
    DWORD status = 0, total = 0, size = sizeof status;
    if (!WinHttpQueryHeaders(request, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &status, &size, nullptr) || status != 200) return false;
    size = sizeof total;
    WinHttpQueryHeaders(request, WINHTTP_QUERY_CONTENT_LENGTH | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &total, &size, nullptr);
    std::vector<char> buffer(65536);
    for (int shown = -1;;) {
        DWORD count = 0;
        if (!WinHttpReadData(request, buffer.data(), DWORD(buffer.size()), &count)) return false;
        if (!count) return !total || body.size() == total;
        body.append(buffer.data(), count);
        if (body.size() > maximum) return false;
        const int percent = total ? int(body.size() * 100ull / total) : 0;
        if (progress && percent != shown) progress(shown = percent);
    }
}

// Windows checks the file digest. An untrusted root is expected; every other
// error, such as a changed file, rejects the installer.
bool trusted(const std::wstring &file) {
    WINTRUST_FILE_INFO info{sizeof info, file.c_str()};
    WINTRUST_DATA data{sizeof data};
    data.dwUIChoice = WTD_UI_NONE;
    data.fdwRevocationChecks = WTD_REVOKE_NONE;
    data.dwUnionChoice = WTD_CHOICE_FILE;
    data.pFile = &info;
    data.dwStateAction = WTD_STATEACTION_VERIFY;
    GUID action = WINTRUST_ACTION_GENERIC_VERIFY_V2;
    const LONG result = WinVerifyTrust(static_cast<HWND>(INVALID_HANDLE_VALUE), &action, &data);
    bool ok = false;
    if (result == ERROR_SUCCESS || result == CERT_E_UNTRUSTEDROOT || result == CERT_E_CHAINING) {
        auto provider = WTHelperProvDataFromStateData(data.hWVTStateData);
        auto chain = provider ? WTHelperGetProvSignerFromChain(provider, 0, FALSE, 0) : nullptr;
        auto leaf = chain ? WTHelperGetProvCertFromChain(chain, 0) : nullptr;
        BYTE hash[32];
        DWORD size = sizeof hash;
        ok = leaf && CertGetCertificateContextProperty(leaf->pCert, CERT_SHA256_HASH_PROP_ID, hash, &size) && hex(hash, size) == signer;
    }
    data.dwStateAction = WTD_STATEACTION_CLOSE;
    WinVerifyTrust(static_cast<HWND>(INVALID_HANDLE_VALUE), &action, &data);
    return ok;
}

std::wstring save(const std::string &body) {
    PWSTR local = nullptr;
    if (FAILED(SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &local))) return {};
    const std::wstring folder = std::wstring(local) + L"\\Homebase Blood", file = folder + L"\\Update.exe";
    CoTaskMemFree(local);
    SHCreateDirectoryExW(nullptr, folder.c_str(), nullptr);
    HANDLE out = CreateFileW(file.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (out == INVALID_HANDLE_VALUE) return {};
    DWORD written = 0;
    const bool ok = WriteFile(out, body.data(), DWORD(body.size()), &written, nullptr) && written == body.size();
    CloseHandle(out);
    return ok ? file : L"";
}

void set(const wchar_t *status, const std::string &version = {}, int percent = -1, const wchar_t *message = L"") {
    state = {status, wide(version), message, percent};
    if (changed) changed();
}

void fetch(const std::string &next, const std::string &digest) {
    std::thread([=] {
        std::string body;
        const auto progress = [=](int percent) { post([=] { set(L"downloading", next, percent); }); };
        const std::wstring path = releases + (L"download/v" + wide(next)) + L"/Homebase-Blood-Windows-x64-Setup.exe";
        const bool ok = download(path, 64u << 20, body, progress) && sha256(body) == digest;
        const std::wstring file = ok ? save(body) : L"";
        const bool good = !file.empty() && trusted(file);
        post([=] {
            installer = good ? file : L"";
            if (good) set(L"ready", next);
            else set(L"error", {}, -1, ok ? L"signature" : L"download");
        });
    }).detach();
}
}

void check(std::function<void()> done) {
    if (state.status == L"ready" || state.status == L"checking" || state.status == L"downloading") {
        if (done) done();
        return;
    }
    set(L"checking");
    std::thread([=] {
        std::string feed;
        const bool ok = download(std::wstring(releases) + L"latest/download/Homebase-Blood.json", 65536, feed);
        post([=] {
            const std::string next = field(feed, "version"), digest = field(feed, "sha256", feed.find("\"windows\""));
            int parts[3];
            if (!ok || !version(next, parts) || digest.size() != 64) set(L"error", {}, -1, L"feed");
            else if (!newer(next, narrow(Labels::Version))) set(L"none", narrow(Labels::Version));
            else { set(L"downloading", next, 0); fetch(next, digest); }
            if (done) done();
        });
    }).detach();
}

bool install(bool relaunch) {
    // Check again: other programs of this user can write in the same folder.
    if (state.status != L"ready" || !trusted(installer)) return false;
    std::wstring command = L"\"" + installer + L"\" /S" + (relaunch ? L" /RELAUNCH" : L"");
    STARTUPINFOW start{sizeof start};
    PROCESS_INFORMATION process{};
    if (!CreateProcessW(installer.c_str(), command.data(), nullptr, nullptr, FALSE, 0, nullptr, nullptr, &start, &process)) return false;
    CloseHandle(process.hThread);
    CloseHandle(process.hProcess);
    return true;
}

int test() {
    if (sha256("abc") != "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad") return 50;
    if (!newer("1.80.0", "1.79.12") || newer("1.80.0", "1.80.0") || newer("1.9.0", "1.80.0") || newer("2.0", "1.0.0")) return 51;
    const std::string feed = "{\"version\": \"1.80.0\", \"mac\": {\"sha256\": \"aa\"}, \"windows\": {\"sha256\": \"bb\"}}";
    if (field(feed, "version") != "1.80.0" || field(feed, "sha256", feed.find("\"windows\"")) != "bb" || !field(feed, "x").empty()) return 52;
    return trusted(L"C:\\Windows\\System32\\notepad.exe") ? 53 : 0;
}
}
