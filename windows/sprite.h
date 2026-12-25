#pragma once

#include <windows.h>
#include <wincodec.h>
#include <wrl/client.h>

#include <vector>

#include "sprite_render.h"

class SpriteAtlas {
public:
    bool load(HINSTANCE instance, WORD resourceId, IWICImagingFactory* factory) {
        using Microsoft::WRL::ComPtr;
        const auto resource = FindResourceW(instance, MAKEINTRESOURCEW(resourceId), RT_RCDATA);
        const auto resourceHandle = resource ? LoadResource(instance, resource) : nullptr;
        auto bytes = static_cast<BYTE*>(resourceHandle ? LockResource(resourceHandle) : nullptr);
        if (!bytes) {
            return false;
        }

        ComPtr<IWICStream> stream;
        ComPtr<IWICBitmapDecoder> decoder;
        ComPtr<IWICBitmapFrameDecode> bitmap;
        ComPtr<IWICFormatConverter> convert;
        UINT width{}, height{};
        if (FAILED(factory->CreateStream(&stream)) ||
            FAILED(stream->InitializeFromMemory(bytes, SizeofResource(instance, resource))) ||
            FAILED(factory->CreateDecoderFromStream(stream.Get(), nullptr, WICDecodeMetadataCacheOnDemand, &decoder)) ||
            FAILED(decoder->GetFrame(0, &bitmap)) ||
            FAILED(bitmap->GetSize(&width, &height)) ||
            width != spriteCell * spriteColumns ||
            (height != spriteCell * spriteRows && height != spriteCell * directionalSpriteRows) ||
            FAILED(factory->CreateFormatConverter(&convert)) ||
            FAILED(convert->Initialize(bitmap.Get(), GUID_WICPixelFormat32bppPBGRA, WICBitmapDitherTypeNone,
                                       nullptr, 0, WICBitmapPaletteTypeCustom))) {
            return false;
        }
        directionalPaws_ = height == spriteCell * directionalSpriteRows;
        pixels_.resize(static_cast<std::size_t>(width) * height);
        return SUCCEEDED(convert->CopyPixels(nullptr, width * sizeof(Pixel),
                                            static_cast<UINT>(pixels_.size() * sizeof(Pixel)),
                                            reinterpret_cast<BYTE*>(pixels_.data())));
    }

    using Pixel = SpritePixel;

    SpriteRaster raster(SpriteFrame frame, int side) const {
        return spriteRaster(frame, side, directionalPaws_);
    }

    void draw(Pixel* destination, const SpriteRaster& raster, bool markHotspot) const {
        drawSprite(pixels_.data(), destination, raster, markHotspot);
    }

private:
    std::vector<Pixel> pixels_;
    bool directionalPaws_ = false;
};

class SpriteSurface {
public:
    SpriteSurface() : dc_(CreateCompatibleDC(nullptr)) {}

    ~SpriteSurface() {
        reset();
        if (dc_) {
            DeleteDC(dc_);
        }
    }

    bool resize(int side) {
        if (!dc_) {
            return false;
        }
        if (side_ == side) {
            return true;
        }
        reset();
        BITMAPINFO info{};
        info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
        info.bmiHeader.biWidth = side;
        info.bmiHeader.biHeight = -side;
        info.bmiHeader.biPlanes = 1;
        info.bmiHeader.biBitCount = 32;
        info.bmiHeader.biCompression = BI_RGB;
        void* pixels = nullptr;
        bitmap_ = CreateDIBSection(dc_, &info, DIB_RGB_COLORS, &pixels, nullptr, 0);
        if (!bitmap_) {
            return false;
        }
        previous_ = SelectObject(dc_, bitmap_);
        if (!previous_ || previous_ == HGDI_ERROR) {
            DeleteObject(bitmap_);
            bitmap_ = nullptr;
            return false;
        }
        pixels_ = static_cast<SpriteAtlas::Pixel*>(pixels);
        side_ = side;
        return true;
    }

    HDC dc() const { return dc_; }
    HBITMAP bitmap() const { return bitmap_; }
    SpriteAtlas::Pixel* pixels() const { return pixels_; }

    void reset() {
        if (bitmap_) {
            SelectObject(dc_, previous_);
            DeleteObject(bitmap_);
            bitmap_ = nullptr;
            pixels_ = nullptr;
            side_ = 0;
        }
    }

private:
    HDC dc_{};
    HGDIOBJ previous_{};
    HBITMAP bitmap_{};
    SpriteAtlas::Pixel* pixels_{};
    int side_ = 0;
};
