#pragma once
#include <stdint.h>
#include <stddef.h>
#include "RowSounds.h"

namespace roomlink {
struct Frame {
  uint32_t seq, take, ms;
  uint8_t top, bottom, bpm, kit, step, hits, end, topSound, bottomSound;
};

// The sequencer and network worker share this state under captureLock.
struct Capture {
  Frame* buffer=nullptr;
  size_t capacity=0, head=0, count=0;
  uint32_t sequence=0, take=0, started=0, lost=0;
  beatblocks::SoundSetState sounds;
  uint8_t top=0,bottom=0,bpm=96,step=0;
  bool enabled=false;

  void reset(bool on){
    head=count=0;sequence=take=started=lost=0;enabled=on;sounds.newStream();
  }
  uint32_t elapsed(uint32_t now)const{
    return take ? now-started : 0;
  }
  void append(uint32_t now,uint8_t hits,uint8_t end=0){
    Frame frame{++sequence,take,elapsed(now),top,bottom,bpm,sounds.active.legacyKit(),step,hits,end,sounds.active.top,sounds.active.bottom};
    if(count==capacity){++lost;return;}
    buffer[(head+count)%capacity]=frame;++count;
  }
  void setRecording(uint32_t now,bool record){
    if(!enabled || record==(take!=0))return;
    if(record){
      take=sequence+1;
      started=now;
      append(now,0);
    }else{
      append(now,0,1);
      take=0;
    }
  }
  void observe(uint32_t now,uint8_t a,uint8_t b){
    if(a==top && b==bottom)return;
    top=a;bottom=b;
    if(take)append(now,0);
  }
  bool tick(uint32_t now,uint8_t position,uint8_t tempo,uint8_t hits){
    const bool changed=sounds.atStep(position);
    step=position;bpm=tempo;
    if(take)append(now,hits);
    return changed;
  }
  size_t copy(Frame* out,size_t limit)const{
    const size_t size=count<limit?count:limit;
    for(size_t i=0;i<size;i++)out[i]=buffer[(head+i)%capacity];
    return size;
  }
  void acknowledge(uint32_t seq){
    while(count && buffer[head].seq<=seq){head=(head+1)%capacity;--count;}
  }
};
}
