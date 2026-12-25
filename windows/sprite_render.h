#pragma once

#include "animation.h"

#include <array>
#include <cmath>
#include <cstdint>

using SpritePixel = std::uint32_t;

struct SpriteRaster {
    SpriteFrame frame;
    int side;
    int padding = 0;
    int rotation = 0;

    int extent() const { return side + 2 * padding; }
    int center() const { return side / 2 + padding; }
};

inline constexpr double cos45 = 0.7071067811865476;

inline SpriteRaster spriteRaster(SpriteFrame frame, int side, bool directionalPaws) {
    SpriteRaster raster{frame, side};
    if (frame.tapDirection < 0) {
        return raster;
    }
    if (directionalPaws) {
        const int paw = frame.row == leftPaw ? 0 : (frame.row == bothPaws ? 1 : 2);
        raster.frame.row = spriteRows + frame.tapDirection * 3 + paw;
        return raster;
    }

    // The base strike points down, which is direction 2 in screen coordinates.
    raster.rotation = (frame.tapDirection + 6) % 8;
    if (raster.rotation % 2 != 0) {
        raster.padding = static_cast<int>(std::ceil(side * (cos45 - 0.5)));
    } else if (raster.rotation != 0 && side % 2 == 0) {
        // A pixel pivot on an even-sized grid leaves one more sample on its left and top.
        raster.padding = 1;
    }
    return raster;
}

inline void drawSprite(const SpritePixel* atlas, SpritePixel* destination, const SpriteRaster& raster,
                       bool markHotspot) {
    constexpr int stride = spriteCell * spriteColumns;
    const auto& frame = raster.frame;
    const auto* tile = atlas + frame.row * spriteCell * stride + frame.column * spriteCell;
    const int width = raster.extent();
    const int center = raster.center();
    if (raster.rotation == 0) {
        for (int y = 0; y < width; ++y) {
            const auto* source = tile + (y * spriteCell / width) * stride;
            for (int x = 0; x < width; ++x) {
                const int sourceX = x * spriteCell / width;
                destination[y * width + x] = source[frame.mirrored ? spriteCell - 1 - sourceX : sourceX];
            }
        }
    } else {
        constexpr std::array<double, 8> cosines{1, cos45, 0, -cos45, -1, -cos45, 0, cos45};
        const double scale = static_cast<double>(spriteCell) / raster.side;
        const double cosine = cosines[raster.rotation] * scale;
        const double sine = cosines[(raster.rotation + 6) % 8] * scale;
        for (int y = 0; y < width; ++y) {
            const int dy = y - center;
            for (int x = 0; x < width; ++x) {
                const int dx = x - center;
                const int sourceX = static_cast<int>(std::floor(spriteCell / 2 + dx * cosine + dy * sine));
                const int sourceY = static_cast<int>(std::floor(spriteCell / 2 - dx * sine + dy * cosine));
                destination[y * width + x] = sourceX >= 0 && sourceX < spriteCell &&
                                             sourceY >= 0 && sourceY < spriteCell
                                                 ? tile[sourceY * stride + sourceX] : 0;
            }
        }
    }
    if (markHotspot) {
        const int hotspot = center * width + center;
        destination[hotspot - width] = 0xff202020;
        destination[hotspot - 1] = 0xff202020;
        destination[hotspot + 1] = 0xff202020;
        destination[hotspot + width] = 0xff202020;
        destination[hotspot] = 0xffffffff;
    }
}
