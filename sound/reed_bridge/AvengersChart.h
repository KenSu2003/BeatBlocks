#pragma once
#include <stdint.h>
#include "PolyphonicNote.h"

namespace beatblocks::song::avengers {
// Alan Silvestri, arranged for piano by Toms Mucenieks. The supplied pages
// contain bars 1–27. One tick is a twelfth of a quarter note.
constexpr unsigned ticksPerQuarter=12,ticksPerBar=48,barsPerPass=27;
constexpr unsigned ticksPerPass=ticksPerBar*barsPerPass;
using Note=PolyphonicNote;
constexpr Note at(unsigned bar,unsigned tick,unsigned duration,unsigned pitch){
  return {static_cast<uint16_t>((bar-1)*ticksPerBar+tick),
          static_cast<uint8_t>(duration),static_cast<uint8_t>(pitch)};
}
constexpr Note notes[]={
#include "AvengersPageOne.h"
#include "AvengersPageTwo.h"
};
constexpr unsigned noteCount=sizeof(notes)/sizeof(notes[0]);
constexpr unsigned tempoAtTick(unsigned tickInPass){
  if(tickInPass<8*ticksPerBar)return 116;
  if(tickInPass<12*ticksPerBar+3*ticksPerQuarter)return 112;
  return 92;
}
constexpr bool pedalAtTick(unsigned tickInPass){
  const unsigned bar=tickInPass/ticksPerBar+1, beatTick=tickInPass%ticksPerBar;
  if(bar<4)return false;
  if(bar==4)return (beatTick>=24 && beatTick<34) || (beatTick>=36 && beatTick<46);
  // Use a short release at a pedal change. Elsewhere let the keys resonate.
  if(beatTick==0)return false;
  if(beatTick==24 && (bar==6 || bar==7 || bar==8 || bar==12 || bar==14 ||
                      bar==16 || bar==18 || bar==20 || bar==22 || bar==24))return false;
  if(beatTick==36 && (bar==8 || bar==12 || bar==20))return false;
  return true;
}
constexpr unsigned gainAtTick(unsigned tickInPass){
  constexpr unsigned mp=166,mf=222;
  constexpr unsigned diminuendo=12*ticksPerBar+2*ticksPerQuarter;
  if(tickInPass<9*ticksPerBar)return mp;
  if(tickInPass<diminuendo)return mf;
  if(tickInPass<13*ticksPerBar)return mf-(mf-mp)*(tickInPass-diminuendo)/(2*ticksPerQuarter);
  constexpr unsigned crescendo=20*ticksPerBar+2*ticksPerQuarter;
  if(tickInPass<crescendo)return mp;
  if(tickInPass<21*ticksPerBar)return mp+(mf-mp)*(tickInPass-crescendo)/(2*ticksPerQuarter);
  return mf;
}
}
