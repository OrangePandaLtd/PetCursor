#pragma once

#include <windows.h>
#include <endpointvolume.h>
#include <mmdeviceapi.h>
#include <wrl/client.h>

#include <cmath>
#include <string>

class VolumeMonitor {
public:
    void reset() { hasSample_ = false; }

    bool changed(double now) {
        if (now < nextRead_) {
            return false;
        }
        nextRead_ = now + 0.12;
        if (now >= nextConnection_) {
            connect(now);
        }

        float value = 0;
        BOOL muted = FALSE;
        if (!endpoint_ || FAILED(endpoint_->GetMasterVolumeLevelScalar(&value)) ||
            FAILED(endpoint_->GetMute(&muted))) {
            endpoint_.Reset();
            hasSample_ = false;
            return false;
        }

        const bool different = hasSample_ && (std::abs(value - volume_) >= 0.001f || muted != muted_);
        volume_ = value;
        muted_ = muted;
        hasSample_ = true;
        return different;
    }

private:
    void connect(double now) {
        nextConnection_ = now + 2;
        using Microsoft::WRL::ComPtr;
        if (!enumerator_ &&
            FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_INPROC_SERVER,
                                    IID_PPV_ARGS(enumerator_.GetAddressOf())))) {
            return;
        }

        ComPtr<IMMDevice> device;
        if (FAILED(enumerator_->GetDefaultAudioEndpoint(eRender, eMultimedia, &device))) {
            endpoint_.Reset();
            hasSample_ = false;
            return;
        }

        PWSTR deviceId = nullptr;
        if (FAILED(device->GetId(&deviceId))) {
            return;
        }
        const bool same = endpoint_ && deviceId_ == deviceId;
        if (!same) {
            deviceId_ = deviceId;
        }
        CoTaskMemFree(deviceId);
        if (same) {
            return;
        }

        endpoint_.Reset();
        hasSample_ = false;
        device->Activate(__uuidof(IAudioEndpointVolume), CLSCTX_ALL, nullptr,
                         reinterpret_cast<void**>(endpoint_.GetAddressOf()));
    }

    Microsoft::WRL::ComPtr<IMMDeviceEnumerator> enumerator_;
    Microsoft::WRL::ComPtr<IAudioEndpointVolume> endpoint_;
    std::wstring deviceId_;
    double nextRead_ = 0;
    double nextConnection_ = 0;
    float volume_ = 0;
    BOOL muted_ = FALSE;
    bool hasSample_ = false;
};
