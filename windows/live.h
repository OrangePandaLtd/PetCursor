#pragma once

#include "settings.h"
#include "sound_cues.h"
#include <chrono>
#include <memory>

#include <windows.h>

#include <string>
#include <vector>

enum class LiveEvent { reset, left, right, both, up, wheel, volume, typing, lowBattery, charging, returned, file };
struct LiveInput {
    LiveEvent event;
    POINT pressPoint{};
    int wheelDelta = 0;
};

struct FrameMetrics {
    using Clock = std::chrono::steady_clock;
    double fps = 0;
    double milliseconds = 0;

    void record(Clock::time_point began) {
        const auto now = Clock::now();
        milliseconds = std::chrono::duration<double, std::milli>(now - began).count();
        const double interval = std::chrono::duration<double>(now - previous_).count();
        if (interval > 0 && interval <= 0.25) {
            const auto rate = 1 / interval;
            fps = fps == 0 ? rate : fps * 0.8 + rate * 0.2;
        } else {
            fps = 0;
        }
        previous_ = now;
    }

private:
    Clock::time_point previous_{};
};

class LiveOverlay {
public:
    explicit LiveOverlay(HINSTANCE instance, bool enabled);
    ~LiveOverlay();

    LiveOverlay(const LiveOverlay&) = delete;
    LiveOverlay& operator=(const LiveOverlay&) = delete;

    bool acceptsInput() const;
    bool draw(POINT point, const wchar_t* coat, int buttons, bool busy, const Preferences& settings,
              CursorMode cursor, bool reducedMotion, int edgeX, int edgeY, std::vector<LiveInput>& events);
    int frameRate() const;
    FrameMetrics metrics() const;
    const wchar_t* status() const;
    void retry();
    void hide();
    void trimWhenHidden();
    SoundCue takeSound();

private:
    class State;
    HINSTANCE instance_;
    bool enabled_;
    std::shared_ptr<State> state_;
    ULONGLONG retryAt_ = 0;
    unsigned failures_ = 0;
};
