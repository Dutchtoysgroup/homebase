#pragma once
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <winsock2.h>
#include <windows.h>
#include <functional>
#include <string>

// Background work posts its result to the window thread. Every callback below
// runs there, so the rest of the app needs no locks.
constexpr UINT runOnWindow = WM_APP + 2;
void post(std::function<void()> task);

namespace update {
struct State { std::wstring status = L"idle", version, message; int percent = -1; };
extern State state;
extern std::function<void()> changed;
void check(std::function<void()> done);
// Starts the verified silent installer. It waits until this process has exited.
bool install(bool relaunch);
int test();
}

namespace login {
using Reply = std::function<void(bool)>;
// Returns the loopback port, or 0. Calls back once with the one-time code.
int listen(const std::string &state, std::function<void(std::string code, Reply reply)> found);
int test();
}
