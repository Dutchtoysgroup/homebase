// The browser returns a one-time code to 127.0.0.1 (RFC 8252). Without the
// PKCE verifier in the app window it is useless. See desktop/src/browser-login.ts.
#include "host.h"
#include <atomic>
#include <thread>
#include <ws2tcpip.h>

namespace login {
namespace {
std::atomic<unsigned> generation;

void respond(SOCKET client, const char *status, const char *query) {
    std::string text = std::string("HTTP/1.1 ") + status + "\r\n";
    if (query) text += std::string("Location: https://homebase.dashboard-exit.com/desktop/login/klaar") + query + "\r\n";
    text += "Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
    send(client, text.data(), int(text.size()), 0);
    shutdown(client, SD_SEND);
    closesocket(client);
}

std::string lower(std::string text) {
    for (char &c : text) if (c >= 'A' && c <= 'Z') c += 32;
    return text;
}

std::string parameter(const std::string &query, const std::string &name) {
    for (size_t at = 0; at < query.size();) {
        size_t end = query.find('&', at);
        if (end == std::string::npos) end = query.size();
        if (query.compare(at, name.size() + 1, name + "=") == 0) return query.substr(at + name.size() + 1, end - at - name.size() - 1);
        at = end + 1;
    }
    return {};
}

// 0: not our address, 1: wrong attempt, 2: a code for this attempt. Codes and
// states are base64url, so they need no percent decoding.
int parse(const std::string &request, int port, const std::string &state, std::string &code) {
    const std::string start = "GET /homebase-login?";
    const size_t end = request.find(' ', start.size());
    if (request.compare(0, start.size(), start) || end == std::string::npos) return 0;
    // Reject other host names: a website could point its own domain at 127.0.0.1.
    if (lower(request).find("\r\nhost: 127.0.0.1:" + std::to_string(port) + "\r\n") == std::string::npos) return 0;
    const std::string query = request.substr(start.size(), end - start.size());
    code = parameter(query, "code");
    if (code.empty() || code.size() > 200 || parameter(query, "state") != state ||
        code.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_") != std::string::npos) return 1;
    return 2;
}

std::string receive(SOCKET client) {
    DWORD limit = 5000;
    setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, reinterpret_cast<char *>(&limit), sizeof limit);
    std::string data;
    char buffer[4096];
    while (data.size() < 32768 && data.find("\r\n\r\n") == std::string::npos) {
        const int count = recv(client, buffer, sizeof buffer, 0);
        if (count <= 0) return {};
        data.append(buffer, size_t(count));
    }
    return data;
}
}

int listen(const std::string &state, std::function<void(std::string, Reply)> found) {
    static const int started = [] { WSADATA data; return WSAStartup(MAKEWORD(2, 2), &data); }();
    if (started) return 0;
    SOCKET server = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    sockaddr_in address{};
    address.sin_family = AF_INET;
    address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    int size = sizeof address;
    if (server == INVALID_SOCKET) return 0;
    if (bind(server, reinterpret_cast<sockaddr *>(&address), size) || ::listen(server, 8) ||
        getsockname(server, reinterpret_cast<sockaddr *>(&address), &size)) {
        closesocket(server);
        return 0;
    }
    const int port = ntohs(address.sin_port);
    const unsigned mine = ++generation; // A new attempt ends the previous one.
    std::thread([=] {
        const ULONGLONG end = GetTickCount64() + 10 * 60 * 1000;
        while (generation == mine && GetTickCount64() < end) {
            fd_set waiting;
            FD_ZERO(&waiting);
            FD_SET(server, &waiting);
            timeval second{1, 0};
            if (select(0, &waiting, nullptr, nullptr, &second) <= 0) continue;
            SOCKET client = accept(server, nullptr, nullptr);
            if (client == INVALID_SOCKET) continue;
            std::string code;
            const int result = parse(receive(client), port, state, code);
            if (result == 2 && generation == mine) {
                post([=] { found(code, [=](bool ok) { respond(client, "303 See Other", ok ? "" : "?fout=app"); }); });
                break;
            }
            if (result) respond(client, "303 See Other", "?fout=state");
            else respond(client, "404 Not Found", nullptr);
        }
        closesocket(server);
    }).detach();
    return port;
}

int test() {
    std::string code;
    const std::string host = " HTTP/1.1\r\nHost: 127.0.0.1:5000\r\n\r\n";
    if (parse("GET /homebase-login?code=ab_-9&state=goed" + host, 5000, "goed", code) != 2 || code != "ab_-9") return 40;
    if (parse("GET /homebase-login?code=ab&state=fout" + host, 5000, "goed", code) != 1) return 41;
    if (parse("GET /homebase-login?code=ab&state=goed" + host, 5001, "goed", code) != 0) return 42;
    if (parse("GET /anders?code=ab&state=goed" + host, 5000, "goed", code) != 0) return 43;
    if (parse("POST /homebase-login?code=ab&state=goed" + host, 5000, "goed", code) != 0 || parse("", 5000, "goed", code)) return 44;
    return 0;
}
}
