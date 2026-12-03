#pragma once
#include <cstring>
#include "generated/InstrumentLayout.h"

namespace beatblocks {
struct SoundPair {
  uint8_t top=kPresets[0].top, bottom=kPresets[0].bottom;

  // A legacy client can only label preset pairs. Prefer the matching top row in a tie.
  uint8_t legacyKit() const {
    for(uint8_t i=0;i<sizeof(kPresets)/sizeof(kPresets[0]);++i)
      if(kPresets[i].top==top) return i;
    for(uint8_t i=0;i<sizeof(kPresets)/sizeof(kPresets[0]);++i)
      if(kPresets[i].bottom==bottom) return i;
    return 0;
  }
};

// USB and the network worker stage edits under the same lock used by the physical clock.
struct SoundSetState {
  SoundPair active{}, pending{};
  uint32_t revision=0, newestRevision=0;
  bool hasPending=false, fromUsb=false;

  static bool readId(const char*& text,uint8_t& id) {
    if(*text<'0' || *text>'9')return false;
    unsigned number=0;
    do{
      number=number*10+(*text++-'0');
      if(number>=kInstrumentCount)return false;
    }while(*text>='0' && *text<='9');
    id=number;return true;
  }

  bool queueCommand(const char* line) {
    SoundPair next;
    if(std::strncmp(line,"SOUNDS:",7)==0){
      const char* text=line+7;
      if(!readId(text,next.top) || *text++!=',' || !readId(text,next.bottom) || *text)return false;
    }else{
      if(std::strncmp(line,"KIT:",4)!=0)return false;
      size_t i=0;
      while(i<sizeof(kPresets)/sizeof(kPresets[0]) && std::strcmp(line+4,kPresets[i].name)!=0)++i;
      if(i==sizeof(kPresets)/sizeof(kPresets[0]))return false;
      next={kPresets[i].top,kPresets[i].bottom};
    }
    pending=next;hasPending=true;fromUsb=true;
    return true;
  }

  bool queueRemote(uint8_t top,uint8_t bottom,uint32_t requestRevision) {
    if(top>=kInstrumentCount || bottom>=kInstrumentCount || requestRevision<=newestRevision)return false;
    pending={top,bottom};
    newestRevision=requestRevision;hasPending=true;fromUsb=false;
    return true;
  }

  bool atStep(uint8_t step) {
    if(step!=0 || !hasPending)return false;
    active=pending;
    // A later USB edit also consumes a superseded remote request at this boundary.
    revision=newestRevision;hasPending=false;
    return true;
  }

  void newStream() {
    revision=newestRevision=0;
    if(!fromUsb)hasPending=false;
  }
};
}
