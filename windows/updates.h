#pragma once

#include <windows.h>

#include <memory>

inline constexpr wchar_t appVersion[] = L"1.1.0";

class UpdateChecker {
public:
    void start(HINSTANCE instance, HWND owner);
    void displayResult(HWND owner);
    bool resultReady() const;
    bool busy() const { return static_cast<bool>(result_); }

private:
    struct Result;
    std::shared_ptr<Result> result_;
};
