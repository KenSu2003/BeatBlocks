#pragma once
#include <stdint.h>

namespace beatblocks::song {
// Native sample pitch and a pair of matching waveform boundaries at 44.1 kHz.
// Each loop spans whole cycles at the sample's root pitch. The longer metal
// loops retain the bell/chime overtones after the original attack has sounded.
struct MelodyInstrument {uint8_t rootMidi;uint16_t loopStart,loopLength;};
constexpr MelodyInstrument melodyInstruments[]={
  {},{},{},{},{},{},
  {60,4470,169},    // 6 Piano, C4
  {45,3080,2005},   // 7 Electric bass, A2
  {52,3124,1338},   // 8 Plucked guitar, E3
  {},
  {72,7806,1180},   // 10 Bell, C5
  {62,3158,751},    // 11 Guzheng, D4
  {57,3724,1002},   // 12 Pipa, A3
  {69,7494,902},    // 13 Erhu, A4
  {74,3832,976},    // 14 Dizi, D5
  {55,5900,3600}    // 15 Bianzhong, G3
};
constexpr uint8_t pianoId=6;
constexpr bool isMelodyInstrument(unsigned id){
  return id<sizeof(melodyInstruments)/sizeof(melodyInstruments[0]) && melodyInstruments[id].rootMidi;
}
}
