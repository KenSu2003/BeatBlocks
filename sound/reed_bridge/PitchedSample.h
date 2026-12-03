#pragma once
#include <cmath>
#include "MelodyInstruments.h"
#include "SoundBank.h"

namespace beatblocks::song {
// A transposed attack and calibrated sustain loop from the board's PCM bank.
struct PitchedSample {
  static constexpr uint32_t unit=65536;
  const int16_t* data=nullptr;
  uint32_t position=0,increment=0,loopEnd=0,loopLength=0;

  void begin(uint8_t instrument,uint8_t midi,bool sustained){
    const auto patch=melodyInstruments[instrument];
    data=sampleFor(instrument).data;
    position=sustained ? patch.loopStart*unit : 0;
    increment=static_cast<uint32_t>(unit*std::exp2((int(midi)-patch.rootMidi)/12.0)+0.5);
    loopEnd=(patch.loopStart+patch.loopLength)*unit;
    loopLength=patch.loopLength*unit;
  }
  int32_t next(){
    const auto pos=position/unit;
    const int32_t a=static_cast<int16_t>(pgm_read_word(data+pos));
    const int32_t b=static_cast<int16_t>(pgm_read_word(data+pos+1));
    const int32_t pcm=a+((b-a)*static_cast<int32_t>((position>>8)&255))/256;
    position+=increment;
    if(position>=loopEnd)position-=loopLength;
    return pcm;
  }
};
}
