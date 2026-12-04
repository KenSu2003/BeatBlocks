#pragma once
#include "SoundBank.h"

namespace beatblocks::song {
// Short, quiet woodblock taps and a bronze chime are mixed over the score.
// Two simultaneous insertions get distinct attacks 30 ms apart.
class SongFeedback {
  static constexpr uint16_t tickLength=KICK_SAMPLE_RATE*45/1000;
  static constexpr uint16_t spacing=KICK_SAMPLE_RATE*30/1000;
  static constexpr uint16_t fadeFrames=KICK_SAMPLE_RATE*5/1000;
  uint16_t tickPosition[2]{tickLength,tickLength};
  uint8_t nextVoice=0;
  uint16_t pendingTicks=0,framesUntilTick=0;
  size_t accentPosition=BIANZHONG_NUM_SAMPLES;
  bool accentPending=false;
public:
  struct Starts {unsigned ticks=0,accents=0;};
  void queue(uint16_t ticks,bool matched){
    pendingTicks+=ticks;
    accentPending|=matched;
  }
  Starts mix(int16_t* mono,size_t frames,uint32_t nextBeat){
    Starts starts{};
    for(size_t i=0;i<frames;++i){
      if(!framesUntilTick && pendingTicks){
        tickPosition[nextVoice]=0;nextVoice^=1;--pendingTicks;
        framesUntilTick=spacing;++starts.ticks;
      }
      if(framesUntilTick)--framesUntilTick;
      if(accentPending && i==nextBeat){
        accentPosition=0;accentPending=false;++starts.accents;
      }
      int32_t sum=mono[i];
      for(auto& pos:tickPosition){
        if(pos==tickLength)continue;
        const int32_t pcm=static_cast<int16_t>(pgm_read_word(WOODBLOCK_PCM+pos))/10;
        const int left=tickLength-pos++;
        sum+=left<fadeFrames ? pcm*left/fadeFrames : pcm;
      }
      if(accentPosition<BIANZHONG_NUM_SAMPLES){
        sum+=static_cast<int16_t>(pgm_read_word(BIANZHONG_PCM+accentPosition++))/8;
      }
      mono[i]=static_cast<int16_t>(sum>32767 ? 32767 : sum< -32768 ? -32768 : sum);
    }
    return starts;
  }
};
}
