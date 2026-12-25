#pragma once

#include "settings.h"
#include "sound_cues.h"

#include <windows.h>
#include <mmsystem.h>

#include <algorithm>
#include <array>
#include <cstdint>
#include <random>
#include <vector>

class SoundPlayer {
public:
    explicit SoundPlayer(HINSTANCE instance) : instance_(instance) {
        lastPlayed_.fill(-1000);
        voiceVariation_.fill(3);
    }
    ~SoundPlayer() { stop(); }

    void configure(bool enabled, const Preferences& prefs) {
        stop();
        enabled_ = enabled;
        volume_ = prefs.volume;
        categories_ = prefs.soundCategories;
        levels_[soundPaws] = prefs.pawsVolume;
        levels_[soundMotion] = prefs.motionVolume;
        levels_[soundVoice] = prefs.voiceVolume;
        levels_[soundRest] = prefs.restVolume;
        levels_[soundShake] = prefs.shakeVolume;
    }

    void stop() {
        if (output_) {
            waveOutReset(output_);
            if (header_.dwFlags & WHDR_PREPARED) {
                waveOutUnprepareHeader(output_, &header_, sizeof(header_));
            }
            waveOutClose(output_);
            output_ = nullptr;
        }
        header_ = {};
        playing_ = SoundCue::none;
    }

    void reset() {
        stop();
        previousRow_ = -1;
        previousStart_ = -1;
        lastAnySound_ = -1000;
        lastPaw_ = -1000;
        lastPlayed_.fill(-1000);
    }

    void tick(double now) {
        if (playing_ != SoundCue::none && now >= endsAt_) stop();
    }

    void onFrame(const SpriteFrame& frame, PetVoice voice, double now) {
        if (playing_ == SoundCue::sleep && frame.row != sleep) {
            fadeRest(now);
        }
        if (frame.row == previousRow_ && frame.since == previousStart_) {
            return;
        }
        previousRow_ = frame.row;
        previousStart_ = frame.since;
        play(soundCueFor(frame.row), voice, now);
    }

    void play(SoundCue cue, PetVoice voice, double now) {
        if (cue == SoundCue::wake) {
            if (playing_ == SoundCue::sleep) {
                fadeRest(now);
            }
            return;
        }
        if (!enabled_ || volume_ == 0 || !(categories_ & category(cue))) {
            return;
        }
        int gain = (volume_ * levels_[category(cue)] + 50) / 100;
        if (category(cue) == soundPaws) {
            const double interval = now - lastPaw_;
            lastPaw_ = now;
            if (interval < 0.08) return;
            if (interval < 0.32) gain = gain * 45 / 100;
        }
        if (cue != SoundCue::fall && now - lastAnySound_ < 0.10) {
            return;
        }
        const auto index = static_cast<std::size_t>(cue);
        if (now - lastPlayed_[index] < cooldowns[index]) return;
        auto& previous = voiceVariation_[static_cast<std::size_t>(voice)];
        unsigned variation = 0;
        if (cue == SoundCue::meow) {
            variation = previous < 3 ? (previous + 1 + generator_() % 2) % 3 : generator_() % 3;
        }
        if (gain > 0 && playWave(soundResourceFor(cue, voice, variation), gain, now)) {
            if (cue == SoundCue::meow) previous = variation;
            lastPlayed_[index] = now;
            lastAnySound_ = now;
            playing_ = cue;
        }
    }

private:
    // Only touch sample memory after the driver has released the old buffer.
    // All packaged WAVs are verified 44.1 kHz mono PCM. Do not change device volume.
    void fadeRest(double now) {
        MMTIME pos{};
        pos.wType = TIME_SAMPLES;
        if (!output_ || waveOutGetPosition(output_, &pos, sizeof(pos)) != MMSYSERR_NOERROR ||
            pos.wType != TIME_SAMPLES || pos.u.sample >= samples_.size()) {
            stop();
            return;
        }
        const std::size_t start = pos.u.sample;
        const auto length = std::min<std::size_t>(5292, samples_.size() - start);
        if (waveOutReset(output_) != MMSYSERR_NOERROR ||
            waveOutUnprepareHeader(output_, &header_, sizeof(header_)) != MMSYSERR_NOERROR) {
            stop();
            return;
        }
        for (std::size_t i = 0; i < length; ++i) {
            samples_[i] = static_cast<std::int16_t>(samples_[start+i] * static_cast<int>(length-i-1) / static_cast<int>(length));
        }
        header_ = {};
        header_.lpData = reinterpret_cast<LPSTR>(samples_.data());
        header_.dwBufferLength = static_cast<DWORD>(2 * length);
        if (waveOutPrepareHeader(output_, &header_, sizeof(header_)) != MMSYSERR_NOERROR ||
            waveOutWrite(output_, &header_, sizeof(header_)) != MMSYSERR_NOERROR) {
            stop();
            return;
        }
        playing_ = SoundCue::wake;
        endsAt_ = now + 0.20;
    }

    static unsigned category(SoundCue cue) {
        switch (cue) {
        case SoundCue::tap:
        case SoundCue::tapRight:
        case SoundCue::tapBoth: return soundPaws;
        case SoundCue::roll: return soundMotion;
        case SoundCue::fall:
        case SoundCue::purr: return soundShake;
        case SoundCue::meow: return soundVoice;
        case SoundCue::sleep: return soundRest;
        default: return 0;
        }
    }

    static std::uint32_t number(const BYTE* data, int bytes) {
        std::uint32_t value = 0;
        for (int i = 0; i < bytes; ++i) {
            value |= static_cast<std::uint32_t>(data[i]) << (8 * i);
        }
        return value;
    }

    bool playWave(WORD id, int gain, double now) {
        const auto source = FindResourceW(instance_, MAKEINTRESOURCEW(id), L"WAVE");
        const auto loaded = source ? LoadResource(instance_, source) : nullptr;
        const auto data = static_cast<const BYTE*>(loaded ? LockResource(loaded) : nullptr);
        const DWORD size = source ? SizeofResource(instance_, source) : 0;
        if (!data || size < 12 || number(data, 4) != mmioFOURCC('R','I','F','F') ||
            number(data + 8, 4) != mmioFOURCC('W','A','V','E')) {
            return false;
        }
        WAVEFORMATEX format{};
        const BYTE* samples{};
        DWORD sampleBytes{};
        for (DWORD offset = 12; size - offset >= 8;) {
            const DWORD name = number(data + offset, 4);
            const DWORD length = number(data + offset + 4, 4);
            offset += 8;
            if (length > size - offset) {
                return false;
            }
            const auto* chunk = data + offset;
            if (name == mmioFOURCC('f','m','t',' ') && length >= 16) {
                format.wFormatTag = static_cast<WORD>(number(chunk, 2));
                format.nChannels = static_cast<WORD>(number(chunk + 2, 2));
                format.nSamplesPerSec = number(chunk + 4, 4);
                format.nAvgBytesPerSec = number(chunk + 8, 4);
                format.nBlockAlign = static_cast<WORD>(number(chunk + 12, 2));
                format.wBitsPerSample = static_cast<WORD>(number(chunk + 14, 2));
            } else if (name == mmioFOURCC('d','a','t','a')) {
                samples = chunk;
                sampleBytes = length;
            }
            offset += length;
            if ((length & 1) && offset != size) {
                ++offset;
            }
        }
        if (format.wFormatTag != WAVE_FORMAT_PCM || format.wBitsPerSample != 16 || !format.nBlockAlign || !format.nAvgBytesPerSec ||
            !samples || !sampleBytes || sampleBytes % format.nBlockAlign || sampleBytes % 2) {
            return false;
        }
        stop();
        samples_.resize(sampleBytes / 2);
        for (std::size_t index = 0; index < samples_.size(); ++index) {
            const int value = static_cast<std::int16_t>(number(samples + 2 * index, 2));
            samples_[index] = static_cast<std::int16_t>(value * gain / 100);
        }
        if (waveOutOpen(&output_, WAVE_MAPPER, &format, 0, 0, CALLBACK_NULL) != MMSYSERR_NOERROR) {
            output_ = nullptr;
            return false;
        }
        header_.lpData = reinterpret_cast<LPSTR>(samples_.data());
        header_.dwBufferLength = sampleBytes;
        if (waveOutPrepareHeader(output_, &header_, sizeof(header_)) == MMSYSERR_NOERROR &&
            waveOutWrite(output_, &header_, sizeof(header_)) == MMSYSERR_NOERROR) {
            endsAt_ = now + static_cast<double>(sampleBytes) / format.nAvgBytesPerSec + 0.15;
            return true;
        }
        stop();
        return false;
    }

    static constexpr std::array<double, static_cast<std::size_t>(SoundCue::wake)> cooldowns{
        0.16, 0.65, 1, 1.3, 1, 2, 0.16, 0.16
    };

    HINSTANCE instance_;
    HWAVEOUT output_{};
    WAVEHDR header_{};
    std::vector<std::int16_t> samples_;
    bool enabled_ = true;
    int volume_ = 70;
    unsigned categories_ = allSounds;
    std::array<int, soundShake + 1> levels_{};
    std::array<unsigned, static_cast<std::size_t>(PetVoice::count)> voiceVariation_{};
    std::minstd_rand generator_{static_cast<std::minstd_rand::result_type>(GetTickCount64())};
    int previousRow_ = -1;
    double previousStart_ = -1;
    double lastAnySound_ = -1000;
    double lastPaw_ = -1000;
    double endsAt_ = 0;
    SoundCue playing_ = SoundCue::none;
    std::array<double, cooldowns.size()> lastPlayed_;
};
