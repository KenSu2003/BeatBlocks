#pragma once
#include <stdint.h>

namespace beatblocks::song::rock {
constexpr unsigned eighthsPerBar=8, barsPerSystem=4;
// A bit for each written eighth, first eighth in bit 0. Repeat each system.
constexpr uint8_t hiHats[]={0x00,0x11,0x33,0x77,0xff};
constexpr unsigned playedBars=2*barsPerSystem*sizeof(hiHats);
// Kick and snare use their catalog IDs. The synthesized hat has its own
// diagnostic bit immediately above the 16 sample instruments.
constexpr uint32_t kick=1u, snare=2u, closedHat=1u<<16;

constexpr uint8_t writtenBar(unsigned playedBar){
  return 1+(playedBar/(2*barsPerSystem))*barsPerSystem+playedBar%barsPerSystem;
}
constexpr uint32_t hits(uint8_t written,unsigned eighth){
  const unsigned bit=1u<<eighth;
  return ((0x33&bit) ? kick : 0) | ((0x44&bit) ? snare : 0)
       | ((hiHats[(written-1)/barsPerSystem]&bit) ? closedHat : 0);
}
}
