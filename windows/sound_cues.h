#pragma once

#include "animation.h"
#include "resource.h"

#include <string_view>

enum class SoundCue { tap, roll, meow, purr, fall, sleep, tapRight, tapBoth, wake, none };
enum class PetVoice { cat, dog, pug, dachshund, hamster, rabbit, redpanda, fennec, raccoon, otter, count };

constexpr SoundCue soundCueFor(std::wstring_view name) {
    if (name == L"tap") return SoundCue::tap;
    if (name == L"tapRight") return SoundCue::tapRight;
    if (name == L"tapBoth") return SoundCue::tapBoth;
    if (name == L"roll") return SoundCue::roll;
    if (name == L"meow") return SoundCue::meow;
    if (name == L"purr") return SoundCue::purr;
    if (name == L"fall") return SoundCue::fall;
    if (name == L"sleep") return SoundCue::sleep;
    if (name == L"wake") return SoundCue::wake;
    return SoundCue::none;
}

constexpr SoundCue soundCueFor(int row) {
    switch (row) {
    case leftPaw: return SoundCue::tap;
    case bothPaws: return SoundCue::tapBoth;
    case rightPaw: return SoundCue::tapRight;
    case roll: return SoundCue::roll;
    case meow: return SoundCue::meow;
    case purr: return SoundCue::purr;
    case spinFall: return SoundCue::fall;
    case sleep: return SoundCue::sleep;
    default: return SoundCue::none;
    }
}

constexpr unsigned short soundResourceFor(SoundCue cue, PetVoice voice, unsigned variation = 0) {
    constexpr unsigned short vocals[][3] = {
        {ID_MEOW, ID_PURR, ID_SLEEP},
        {ID_DOG_MEOW, ID_DOG_PURR, ID_DOG_SLEEP},
        {ID_PUG_MEOW, ID_PUG_PURR, ID_PUG_SLEEP},
        {ID_DACHSHUND_MEOW, ID_DACHSHUND_PURR, ID_DACHSHUND_SLEEP},
        {ID_HAMSTER_MEOW, ID_HAMSTER_PURR, ID_HAMSTER_SLEEP},
        {ID_RABBIT_MEOW, ID_RABBIT_PURR, ID_RABBIT_SLEEP},
        {ID_REDPANDA_MEOW, ID_REDPANDA_PURR, ID_REDPANDA_SLEEP},
        {ID_FENNEC_MEOW, ID_FENNEC_PURR, ID_FENNEC_SLEEP},
        {ID_RACCOON_MEOW, ID_RACCOON_PURR, ID_RACCOON_SLEEP},
        {ID_OTTER_MEOW, ID_OTTER_PURR, ID_OTTER_SLEEP},
    };
    const auto& vocal = vocals[static_cast<int>(voice)];
    constexpr unsigned short voiceVariants[][2] = {
        {ID_MEOW_2, ID_MEOW_3}, {ID_DOG_MEOW_2, ID_DOG_MEOW_3}, {ID_PUG_MEOW_2, ID_PUG_MEOW_3},
        {ID_DACHSHUND_MEOW_2, ID_DACHSHUND_MEOW_3}, {ID_HAMSTER_MEOW_2, ID_HAMSTER_MEOW_3},
        {ID_RABBIT_MEOW_2, ID_RABBIT_MEOW_3},
        {ID_REDPANDA_MEOW_2, ID_REDPANDA_MEOW_3},
        {ID_FENNEC_MEOW_2, ID_FENNEC_MEOW_3},
        {ID_RACCOON_MEOW_2, ID_RACCOON_MEOW_3},
        {ID_OTTER_MEOW_2, ID_OTTER_MEOW_3},
    };
    switch (cue) {
    case SoundCue::tap: return ID_TAP;
    case SoundCue::tapRight: return ID_TAP_RIGHT;
    case SoundCue::tapBoth: return ID_TAP_BOTH;
    case SoundCue::roll: return ID_ROLL;
    case SoundCue::meow: return variation % 3 == 0 ? vocal[0] : voiceVariants[static_cast<int>(voice)][variation % 3 - 1];
    case SoundCue::purr: return vocal[1];
    case SoundCue::fall: return ID_FALL;
    case SoundCue::sleep: return vocal[2];
    case SoundCue::wake:
    case SoundCue::none: return 0;
    }
    return 0;
}
