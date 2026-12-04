#pragma once
#include "SoundBank.h"

namespace beatblocks {
// Eight voices cover overlapping two-row hits at 170 BPM with the supplied samples.
// No allocation, sample conversion, or serial work in the audio loop.
class SampleMixer {
  struct Voice { Sample sample{nullptr,0}; size_t position=0; };
  Voice voices[8];
  static constexpr int hatLength=2205; // 50 ms at 44.1 kHz
  int hatRemaining=0, previousNoise=0;
  uint32_t noise=0x9e3779b9;

public:
  void triggerHat() { hatRemaining=hatLength; }
  bool trigger(Sample sample) {
    for(auto& voice:voices) {
      if(voice.position>=voice.sample.length) {
        voice={sample,0};return true;
      }
    }
    return false;
  }
  void render(int16_t* output,size_t frames,bool halfGain=false) {
    for(size_t i=0;i<frames;++i) {
      int32_t sum=0;
      if(hatRemaining){
        noise^=noise<<13;noise^=noise>>17;noise^=noise<<5;
        int value=static_cast<int>(noise>>17)-16384;
        int high=(value-previousNoise)/4;
        sum=(high*hatRemaining/hatLength)*hatRemaining/hatLength;
        previousNoise=value;--hatRemaining;
      }
      for(auto& voice:voices) {
        if(voice.position<voice.sample.length)
          sum+=static_cast<int16_t>(pgm_read_word(voice.sample.data+voice.position++));
      }
      if(halfGain)sum/=2;  // Leave headroom for simultaneous score drums and game feedback.
      output[i]=static_cast<int16_t>(sum>32767 ? 32767 : sum< -32768 ? -32768 : sum);
    }
  }
};
}
