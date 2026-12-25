#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>

struct CursorPoint {
    int x;
    int y;
};

enum SpriteRow : int {
    idle = 8,
    leftPaw,
    sleep,
    drag,
    roll,
    sit,
    stretch,
    meow,
    purr,
    bothPaws,
    lieDown,
    wake,
    spinFall,
    rightPaw,
    loading,
    walkEast
};

struct SpriteFrame {
    int row;
    int column;
    bool mirrored;
    double since = 0;
    int tapDirection = -1;

    bool operator==(const SpriteFrame& other) const {
        return row == other.row && column == other.column && mirrored == other.mirrored &&
               tapDirection == other.tapDirection;
    }
};

inline constexpr int spriteCell = 64;
inline constexpr int spriteColumns = 8;
inline constexpr int spriteRows = 31;
inline constexpr int directionalSpriteRows = spriteRows + 8 * 3;

class Animation {
public:
    void configure(int sleepAfter, double sensitivity, double speed) {
        sleepDelay_ = sleepAfter == 0 ? 1e12 : sleepAfter;
        sensitivity_ = sensitivity;
        speed_ = speed;
    }

    void reset(double now, CursorPoint point) {
        const double sleepDelay = sleepDelay_, sensitivity = sensitivity_, speed = speed_;
        *this = Animation{};
        sleepDelay_ = sleepDelay;
        sensitivity_ = sensitivity;
        speed_ = speed;
        movementPoint_ = point;
        lastActivity_ = now;
        lastMotion_ = now;
    }

    void tap(double now, CursorPoint point, bool right, bool both) {
        lastActivity_ = now;
        pressAt_ = now;
        dragOrigin_ = point;
        dragging_ = false;
        resetShake();
        const auto dx = static_cast<double>(point.x) - movementPoint_.x;
        const auto dy = static_cast<double>(point.y) - movementPoint_.y;
        const int direction = std::hypot(dx, dy) >= motionThreshold / sensitivity_ ? directionForMotion(dx, dy)
                                                                    : (hasMoved_ ? direction_ : 2);
        trigger(both ? bothPaws : (right ? rightPaw : leftPaw), now, 24, direction);
    }

    void scroll(double now) {
        lastActivity_ = now;
        if (!reaction_.activeAt(now) && pressAt_ == inactive && now - lastRoll_ >= 0.65) {
            trigger(roll, now, 13);
            lastRoll_ = now;
        }
    }

    void react(double now, SpriteRow row) {
        lastActivity_ = now;
        trigger(row, now, 8);
    }

    void volumeChanged(double now) {
        if (now - lastMeow_ >= 1) {
            volumeReactionUntil_ = now + 1.2;
        }
    }

    SpriteFrame advance(double now, CursorPoint point, bool buttonHeld, bool systemBusy = false) {
        const auto dx = static_cast<double>(point.x) - movementPoint_.x;
        const auto dy = static_cast<double>(point.y) - movementPoint_.y;
        const double distance = std::hypot(dx, dy);
        if (distance >= motionThreshold / sensitivity_) {
            if (now - lastActivity_ >= sleepDelay_ && !reaction_.activeAt(now)) {
                trigger(wake, now, 15);
            }
            if (!hasMoved_ || now - lastMotion_ >= runHold) {
                runSince_ = now;
            }
            const double speed = distance / std::clamp(now - lastMotion_, 0.010, 0.050);
            running_ = speed * speed_ >= (running_ ? 175 : 230);
            hasMoved_ = true;
            lastMotion_ = now;
            lastActivity_ = now;
            movementPoint_ = point;
            direction_ = directionForMotion(dx, dy);
            if (direction_ == 0 || direction_ == 1 || direction_ == 7) {
                mirrored_ = false;
            } else if (direction_ == 3 || direction_ == 4 || direction_ == 5) {
                mirrored_ = true;
            }
            if (!buttonHeld && std::abs(dx) >= 2 && std::abs(dx) >= std::abs(dy)) {
                recordShake(now, dx);
            }
        }

        if (!buttonHeld) {
            dragging_ = false;
            pressAt_ = inactive;
        } else if (pressAt_ == inactive) {
            pressAt_ = now;
            dragOrigin_ = point;
        } else if (!dragging_ && pressAt_ != inactive && now - pressAt_ >= 0.08 &&
                   std::hypot(static_cast<double>(point.x) - dragOrigin_.x,
                              static_cast<double>(point.y) - dragOrigin_.y) >= 6 / sensitivity_) {
            dragging_ = true;
            dragAt_ = now;
        }

        const bool heldStill = buttonHeld && pressAt_ != inactive && !dragging_ &&
                               now - std::max(pressAt_, lastMotion_) >= 0.8;
        const bool busy = heldStill || systemBusy;
        if (busy && !busy_) {
            busyAt_ = now;
        }
        busy_ = busy;
        if (busy || buttonHeld) {
            lastActivity_ = now;
        }

        if (!buttonHeld && now <= volumeReactionUntil_ && !reaction_.activeAt(now) && now - lastMeow_ >= 1) {
            volumeReactionUntil_ = inactive;
            lastActivity_ = now;
            lastMeow_ = now;
            trigger(meow, now, 8);
        }

        if (dragging_) {
            return frame(drag, now, dragAt_, 15);
        }
        if (reaction_.activeAt(now)) {
            auto result = frame(reaction_.row, now, reaction_.since, reaction_.fps,
                                reaction_.tapDirection < 0, false);
            result.tapDirection = reaction_.tapDirection;
            return result;
        }
        if (busy) {
            return frame(loading, now, busyAt_, 8);
        }
        if (hasMoved_ && now - lastMotion_ < runHold) {
            return running_ ? frame(direction_, now, runSince_, 16, false)
                            : frame(walkEast + direction_, now, runSince_, 11, false);
        }

        const double rest = now - lastActivity_;
        const double lieDownAt = std::min(lieDownDelay, std::max(sitDelay, sleepDelay_ - 2));
        if (rest >= sleepDelay_) {
            return frame(sleep, now, lastActivity_ + sleepDelay_, 5);
        }
        if (rest >= lieDownAt) {
            return frame(lieDown, now, lastActivity_ + lieDownAt, 9, true, false);
        }
        if (rest >= stretchDelay && rest < stretchDelay + static_cast<double>(spriteColumns) / stretchFps) {
            return frame(stretch, now, lastActivity_ + stretchDelay, stretchFps, true, false);
        }
        if (rest >= sitDelay) {
            return frame(sit, now, lastActivity_ + sitDelay, 9, true, false);
        }
        return frame(idle, now, lastActivity_, 8);
    }

private:
    static constexpr double inactive = -1000;
    static constexpr double motionThreshold = 2;
    static constexpr double runHold = 0.085;
    static constexpr double sitDelay = 3;
    static constexpr double stretchDelay = 15;
    static constexpr int stretchFps = 8;
    static constexpr double lieDownDelay = 28;
    double sleepDelay_ = 30;
    double sensitivity_ = 1;
    double speed_ = 1;

    struct Reaction {
        SpriteRow row = idle;
        double since = inactive;
        int fps = 8;
        int tapDirection = -1;

        bool activeAt(double now) const {
            return now - since < static_cast<double>(spriteColumns) / fps;
        }
    };

    struct Reversal {
        double time;
        double distance;
    };

    SpriteFrame frame(int row, double now, double since, int fps, bool canMirror = true, bool loop = true) const {
        const auto ticks = std::floor(std::max(0.0, now - since) * fps * speed_);
        const int column = loop ? static_cast<int>(std::fmod(ticks, spriteColumns))
                                : static_cast<int>(std::min(ticks, static_cast<double>(spriteColumns - 1)));
        return {row, column, canMirror && mirrored_, since};
    }

    static int directionForMotion(double dx, double dy) {
        constexpr double octantsPerRadian = 1.2732395447351627;
        return static_cast<int>(std::lround(std::atan2(dy, dx) * octantsPerRadian) + 8) % 8;
    }

    void trigger(SpriteRow row, double now, int fps, int tapDirection = -1) {
        reaction_ = {row, now, fps, tapDirection};
    }

    void resetShake() {
        shakeDirection_ = 0;
        strokeDistance_ = 0;
        reversalCount_ = 0;
    }

    void recordShake(double now, double dx) {
        constexpr double shakeWindow = 0.45;
        if (now - lastHorizontalMove_ > shakeWindow) {
            resetShake();
        }
        lastHorizontalMove_ = now;
        const int sign = dx < 0 ? -1 : 1;
        while (reversalCount_ > 0 && now - reversals_[0].time > shakeWindow) {
            std::move(reversals_.begin() + 1, reversals_.begin() + reversalCount_, reversals_.begin());
            --reversalCount_;
        }
        if (shakeDirection_ != 0 && sign != shakeDirection_) {
            if (strokeDistance_ >= 5 / sensitivity_) {
                if (reversalCount_ == reversals_.size()) {
                    std::move(reversals_.begin() + 1, reversals_.end(), reversals_.begin());
                    --reversalCount_;
                }
                reversals_[reversalCount_++] = {now, strokeDistance_};
            }
            strokeDistance_ = 0;
        }
        shakeDirection_ = sign;
        strokeDistance_ += std::abs(dx);

        if (reversalCount_ == reversals_.size() && now >= nextShake_ && !reaction_.activeAt(now)) {
            const double travel = reversals_[0].distance + reversals_[1].distance + reversals_[2].distance;
            const bool hard = travel >= 78 / sensitivity_ && now - reversals_[0].time <= 0.28;
            trigger(hard ? spinFall : purr, now, hard ? 10 : 8);
            nextShake_ = now + 1.2;
            resetShake();
        }
    }

    CursorPoint movementPoint_{};
    CursorPoint dragOrigin_{};
    Reaction reaction_;
    std::array<Reversal, 3> reversals_{};
    std::size_t reversalCount_ = 0;
    int direction_ = 0;
    int shakeDirection_ = 0;
    bool mirrored_ = false;
    bool dragging_ = false;
    bool running_ = false;
    bool hasMoved_ = false;
    bool busy_ = false;
    double lastActivity_ = inactive;
    double lastMotion_ = inactive;
    double runSince_ = inactive;
    double pressAt_ = inactive;
    double dragAt_ = inactive;
    double busyAt_ = inactive;
    double strokeDistance_ = 0;
    double lastHorizontalMove_ = inactive;
    double nextShake_ = 0;
    double lastRoll_ = inactive;
    double lastMeow_ = inactive;
    double volumeReactionUntil_ = inactive;
};
