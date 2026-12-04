#pragma once
#include <stdint.h>
#include "RowSounds.h"

// The sequencer supplies the same step, tempo and transition time used by the LEDs.
namespace roomlink {
void start();
void rows(uint8_t top,uint8_t bottom);
struct SongOutput {uint32_t rev;bool music;int8_t led;bool active;uint8_t instrument=6,track=0;
  bool feedback=false;uint16_t ticks=0,matches=0;};
void songLayout(uint16_t validMask);
SongOutput songTick(uint16_t physical,uint8_t tempo);
void songAudioProgress(uint32_t revision,uint8_t bar,bool finished);
void reportSong(uint32_t i2sNotes,uint32_t i2sInstruments,uint32_t i2sTicks,uint32_t i2sAccents);
beatblocks::SoundPair step(uint8_t position,uint8_t bpm,uint8_t hits,uint32_t litAt,bool& changed);
bool queueSounds(const char* line);
uint8_t hatAtLoopStart();
bool command(const char* line);
void report(uint8_t playingHat, uint32_t outputHits);
}
