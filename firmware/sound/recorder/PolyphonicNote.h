#pragma once
#include <stdint.h>

namespace beatblocks::song {
struct PolyphonicNote {
  uint16_t start;     // Tick within a single written pass.
  uint8_t duration;   // Includes ties across barlines.
  uint8_t pitch;      // MIDI, middle C = 60.
};
}
