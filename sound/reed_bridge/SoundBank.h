#pragma once
#include <Arduino.h>
#include "RowSounds.h"

namespace beatblocks {
struct Sample { const int16_t* data; size_t length; };
}
#include "generated/InstrumentSamples.h"

namespace beatblocks {
static_assert(sizeof(kSamples)/sizeof(kSamples[0])==kInstrumentCount,"Missing instrument samples");
inline Sample sampleFor(uint8_t id) {
  return id<kInstrumentCount ? kSamples[id] : Sample{nullptr,0};
}
}
