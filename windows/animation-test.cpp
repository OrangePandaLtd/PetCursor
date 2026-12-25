#include "sprite_render.h"
#include "sound_cues.h"

#include <array>
#include <cstdlib>
#include <iostream>
#include <vector>

void expect(bool condition, const char* message) {
    if (!condition) {
        std::cerr << message << '\n';
        std::exit(1);
    }
}

void checkSoundCues() {
    struct VoiceResources {
        PetVoice voice;
        unsigned short meow;
        unsigned short purr;
        unsigned short sleep;
    };
    const VoiceResources voices[] = {
        {PetVoice::cat, ID_MEOW, ID_PURR, ID_SLEEP},
        {PetVoice::dog, ID_DOG_MEOW, ID_DOG_PURR, ID_DOG_SLEEP},
        {PetVoice::pug, ID_PUG_MEOW, ID_PUG_PURR, ID_PUG_SLEEP},
        {PetVoice::dachshund, ID_DACHSHUND_MEOW, ID_DACHSHUND_PURR, ID_DACHSHUND_SLEEP},
        {PetVoice::hamster, ID_HAMSTER_MEOW, ID_HAMSTER_PURR, ID_HAMSTER_SLEEP},
        {PetVoice::rabbit, ID_RABBIT_MEOW, ID_RABBIT_PURR, ID_RABBIT_SLEEP},
        {PetVoice::redpanda, ID_REDPANDA_MEOW, ID_REDPANDA_PURR, ID_REDPANDA_SLEEP},
        {PetVoice::fennec, ID_FENNEC_MEOW, ID_FENNEC_PURR, ID_FENNEC_SLEEP},
        {PetVoice::raccoon, ID_RACCOON_MEOW, ID_RACCOON_PURR, ID_RACCOON_SLEEP},
        {PetVoice::otter, ID_OTTER_MEOW, ID_OTTER_PURR, ID_OTTER_SLEEP},
    };
    for (const auto voice : voices) {
        expect(soundResourceFor(soundCueFor(L"meow"), voice.voice) == voice.meow &&
               soundResourceFor(soundCueFor(meow), voice.voice) == voice.meow,
               "both renderers select the active pet's volume reaction");
        expect(soundResourceFor(soundCueFor(L"purr"), voice.voice) == voice.purr &&
               soundResourceFor(soundCueFor(purr), voice.voice) == voice.purr,
               "both renderers select the active pet's gentle shake reaction");
        expect(soundResourceFor(soundCueFor(L"sleep"), voice.voice) == voice.sleep &&
               soundResourceFor(soundCueFor(sleep), voice.voice) == voice.sleep,
               "both renderers select the active pet's sleep sound");
        expect(soundResourceFor(soundCueFor(leftPaw), voice.voice) == ID_TAP &&
               soundResourceFor(soundCueFor(L"roll"), voice.voice) == ID_ROLL &&
               soundResourceFor(soundCueFor(spinFall), voice.voice) == ID_FALL,
               "tap, roll, and fall are shared by every pet");
    }
    expect(soundCueFor(L"wake") == SoundCue::wake && soundResourceFor(SoundCue::wake, PetVoice::cat) == 0,
           "live wake is recognized without a sound resource");
    expect(soundCueFor(L"") == SoundCue::none && soundCueFor(idle) == SoundCue::none,
           "silent frames do not select a sound");
}

void checkTapRaster() {
    constexpr int stride = spriteCell * spriteColumns;
    constexpr int center = spriteCell / 2;
    constexpr int column = 2;
    constexpr SpritePixel pawPixel = 0xff17afc4;
    const std::array<SpriteRow, 3> paws{leftPaw, bothPaws, rightPaw};
    const std::array<CursorPoint, 8> pawOffsets{{{16, 0}, {11, 11}, {0, 16}, {-11, 11},
                                                 {-16, 0}, {-11, -11}, {0, -16}, {11, -11}}};
    std::vector<SpritePixel> atlas(stride * spriteCell * directionalSpriteRows);
    for (const auto paw : paws) {
        auto* tile = atlas.data() + paw * spriteCell * stride + column * spriteCell;
        for (int y = center + 15; y <= center + 17; ++y) {
            for (int x = center - 1; x <= center + 1; ++x) {
                tile[y * stride + x] = pawPixel;
            }
        }
    }

    for (int direction = 0; direction < 8; ++direction) {
        for (std::size_t paw = 0; paw < paws.size(); ++paw) {
            const SpriteFrame frame{paws[paw], column, false, 0, direction};
            const auto authored = spriteRaster(frame, spriteCell, true);
            const int expectedRow = spriteRows + direction * 3 + static_cast<int>(paw);
            expect(authored.frame.row == expectedRow && authored.rotation == 0 && authored.padding == 0,
                   "directional atlas selects its authored row without a transform");
            atlas[(expectedRow * spriteCell + center) * stride + column * spriteCell + center + 4] = pawPixel;
            std::vector<SpritePixel> selected(spriteCell * spriteCell);
            drawSprite(atlas.data(), selected.data(), authored, false);
            expect(selected[center * spriteCell + center + 4] == pawPixel, "the selected atlas row is drawn");

            const auto fallback = spriteRaster(frame, spriteCell, false);
            const int extent = fallback.extent();
            const int pivot = fallback.center();
            std::vector<SpritePixel> rotated(extent * extent);
            drawSprite(atlas.data(), rotated.data(), fallback, true);
            const auto offset = pawOffsets[direction];
            expect(rotated[(pivot + offset.y) * extent + pivot + offset.x] == pawPixel,
                   "legacy atlas paw is rotated into the direction of motion");
            expect(rotated[pivot * extent + pivot] == 0xffffffff, "rotated paw keeps the same hotspot");
        }
    }
}

int main() {
    const CursorPoint origin{0, 0};
    const std::array<CursorPoint, 8> motions{{{30, 0}, {30, 30}, {0, 30}, {-30, 30},
                                              {-30, 0}, {-30, -30}, {0, -30}, {30, -30}}};
    Animation animation;
    for (int i = 0; i < static_cast<int>(motions.size()); ++i) {
        const auto point = motions[i];
        animation.reset(0, origin);
        expect(animation.advance(0, origin, false).row == idle, "initial idle");
        expect(animation.advance(0.016, point, false).row == i, "eight run directions");
        animation.reset(0, origin);
        expect(animation.advance(0.05, {point.x / 15, point.y / 15}, false).row == i + walkEast,
               "eight walk directions");

        double tapAt = 0.3;
        for (const auto paw : {leftPaw, bothPaws, rightPaw}) {
            animation.tap(tapAt, point, paw == rightPaw, paw == bothPaws);
            const auto strike = animation.advance(tapAt + 0.01, point, true);
            expect(strike.row == paw && strike.tapDirection == i && !strike.mirrored,
                   "all buttons use the last movement direction");
            tapAt += 0.02;
        }
    }

    animation.reset(0, origin);
    animation.tap(0.1, origin, false, false);
    const auto firstTap = animation.advance(0.11, origin, true);
    expect(firstTap.row == leftPaw && firstTap.tapDirection == 2, "stationary tap uses its base direction");
    animation.tap(0.13, origin, false, false);
    const auto repeatedTap = animation.advance(0.15, origin, true);
    expect(repeatedTap.row == leftPaw && repeatedTap.since > firstTap.since, "second tap has its own sound cue");
    expect(animation.advance(0.23, {10, 0}, true).row == drag, "drag while held and moving");
    expect(animation.advance(0.24, {10, 0}, false).row != drag, "release ends the drag");
    animation.tap(0.5, {10, 0}, true, false);
    expect(animation.advance(0.52, {10, 0}, false).row == rightPaw, "right tap");
    animation.tap(0.6, {10, 0}, false, true);
    expect(animation.advance(0.62, {10, 0}, false).row == bothPaws, "tap with both paws");

    animation.reset(0, origin);
    animation.advance(1, {10, 0}, false);
    expect(animation.advance(3.99, {10, 0}, false).row == idle, "stay idle for three seconds after moving");
    expect(animation.advance(4, {10, 0}, false).row == sit, "sit after three quiet seconds");
    expect(animation.advance(15.99, {10, 0}, false).row == sit, "wait fifteen quiet seconds to stretch");
    expect(animation.advance(16, {10, 0}, false).row == stretch, "stretch after fifteen quiet seconds");
    expect(animation.advance(17, {10, 0}, false).row == sit, "sit again after one stretch cycle");
    expect(animation.advance(28.99, {10, 0}, false).row == sit, "sit until the lie-down delay");
    expect(animation.advance(29, {10, 0}, false).row == lieDown, "lie down after twenty-eight quiet seconds");
    expect(animation.advance(30.99, {10, 0}, false).row == lieDown, "stay awake until thirty quiet seconds");
    const auto firstSleep = animation.advance(31, {10, 0}, false);
    expect(firstSleep.row == sleep && firstSleep.since == 31, "sleep after thirty quiet seconds");
    expect(animation.advance(31.8, {10, 0}, false).since == firstSleep.since, "sleep cue does not restart");
    expect(animation.advance(31.9, {30, 0}, false).row == wake, "moving wakes the pet");

    animation.reset(0, origin);
    animation.advance(0.1, {30, 0}, false);
    animation.tap(0.11, {30, -20}, false, false);
    const auto up = animation.advance(0.12, {30, -20}, false);
    expect(up.tapDirection == 6, "tap samples motion since the previous draw");
    expect(animation.advance(0.13, {30, 20}, false).tapDirection == 6, "tap locks its direction until it ends");
    animation.tap(0.14, {31, 20}, false, false);
    const auto down = animation.advance(0.15, {31, 20}, false);
    expect(down.tapDirection == 2, "a new tap follows the last movement and ignores one-pixel jitter");
    expect(!(up == down), "frame comparison includes the tap direction");

    animation.reset(0, origin);
    animation.scroll(0.1);
    const auto firstRoll = animation.advance(0.11, origin, false);
    expect(firstRoll.row == roll, "scroll triggers roll");
    animation.scroll(0.15);
    expect(animation.advance(0.18, origin, false).since == firstRoll.since, "scroll burst cannot restart the roll");
    animation.volumeChanged(1.0);
    const auto firstMeow = animation.advance(1.01, origin, false);
    expect(firstMeow.row == meow, "volume change triggers meow");
    animation.volumeChanged(1.25);
    expect(animation.advance(1.3, origin, false).since == firstMeow.since, "meow has a cooldown");
    expect(animation.advance(2.2, origin, false, true).row == loading, "system wait cursor triggers loading");
    expect(animation.advance(2.3, origin, false, false).row != loading, "leaving wait cursor ends loading");

    animation.reset(0, origin);
    animation.tap(0.1, origin, false, false);
    expect(animation.advance(0.65, origin, true).row != loading, "short hold does not trigger loading");
    expect(animation.advance(0.95, origin, true).row == loading, "still hold triggers loading");
    expect(animation.advance(1.05, origin, false).row != loading, "release ends loading");

    animation.reset(2, origin);
    expect(animation.advance(2.01, origin, true).row != loading, "held button starts a new hold after reset");
    expect(animation.advance(2.82, origin, true).row == loading, "hold survives reset without a second press event");
    expect(animation.advance(2.9, origin, false).row != loading, "release ends the restored hold");

    animation.configure(5, 1, 1);
    animation.reset(0, origin);
    expect(animation.advance(4.99, origin, false).row != sleep, "custom sleep timer keeps the pet awake at first");
    expect(animation.advance(5, origin, false).row == sleep, "custom sleep timer survives reset");
    animation.configure(0, 1, 1);
    animation.reset(0, origin);
    expect(animation.advance(7200, origin, false).row != sleep, "zero disables sleep");
    animation.configure(30, 1, 1);

    animation.reset(0, origin);
    animation.advance(0.01, {8, 0}, false);
    animation.advance(0.1, origin, false);
    animation.advance(0.19, {8, 0}, false);
    expect(animation.advance(0.25, origin, false).row == purr, "gentle shake triggers purr");
    animation.advance(0.34, {8, 0}, false);
    expect(animation.advance(0.42, origin, false).row == purr, "additional small reversals do not cause a fall");

    animation.reset(0, origin);
    animation.advance(0.02, {15, 0}, false);
    animation.advance(0.04, {30, 0}, false);
    animation.advance(0.06, {15, 0}, false);
    animation.advance(0.08, origin, false);
    animation.advance(0.10, {15, 0}, false);
    animation.advance(0.12, {30, 0}, false);
    expect(animation.advance(0.15, {15, 0}, false).row == spinFall, "fast, wide shake triggers spin and fall");

    animation.reset(0, origin);
    animation.advance(0.01, {30, 0}, false);
    animation.advance(0.04, origin, false);
    animation.advance(0.34, {30, 0}, false);
    expect(animation.advance(0.42, origin, false).row == purr, "wide but slow shake still purrs");
    checkTapRaster();
    checkSoundCues();
    std::cout << "Windows animation checks passed\n";
}
