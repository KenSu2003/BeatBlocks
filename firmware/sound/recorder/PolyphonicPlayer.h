#pragma once
#include "AvengersChart.h"
#include "PitchedSample.h"
#include "SongChallenge.h"
#include "WakandaChart.h"

namespace beatblocks::song {

struct PolyphonicScore {
  const PolyphonicNote* notes;
  unsigned noteCount,ticksPerPass,polyphony;
};

// Count keys after applying note-offs and note-ons at the same tick.
template<unsigned Ticks,typename Notes>
constexpr unsigned scorePolyphony(const Notes& notes){
  int changes[Ticks+1]{};
  for(const auto& note:notes){
    ++changes[note.start];
    --changes[note.start+note.duration];
  }
  int sounding=0,peak=0;
  for(int change:changes){
    sounding+=change;
    if(sounding>peak)peak=sounding;
  }
  return peak;
}

inline constexpr PolyphonicScore wakandaScore{
  &wakanda::notes[0],wakanda::noteCount,wakanda::ticksPerPass,
  scorePolyphony<wakanda::ticksPerPass>(wakanda::notes)
};
inline constexpr PolyphonicScore avengersScore{
  &avengers::notes[0],avengers::noteCount,avengers::ticksPerPass,
  scorePolyphony<avengers::ticksPerPass>(avengers::notes)
};
static_assert(wakandaScore.polyphony==6,"Wakanda has six simultaneous written keys");
static_assert(wakanda::ticksPerQuarter==avengers::ticksPerQuarter &&
              wakanda::ticksPerBar==avengers::ticksPerBar,"Both scores use the same 4/4 grid");

class PolyphonicPlayer {
  static constexpr unsigned capacity=wakandaScore.polyphony>avengersScore.polyphony ?
                                     wakandaScore.polyphony : avengersScore.polyphony;
  static constexpr unsigned fullGain=256,ticksPerQuarter=wakanda::ticksPerQuarter;
  static constexpr uint32_t endFrame=uint64_t(KICK_SAMPLE_RATE)*(runLimitMs-countMs)/1000;
  // Keep fractional PCM frames through tempo changes and page repeats. Rounding
  // tick lengths up at 2^-32 frame precision preserves half-frame ties. The
  // accumulated approximation over the entire run is under 0.000001 frame.
  static constexpr uint64_t frameUnit=uint64_t{1}<<32;
  static constexpr uint32_t frameAt(uint64_t time){return (time+frameUnit/2)>>32;}
  static constexpr uint64_t tickLength(unsigned bpm){
    const unsigned divisor=bpm*ticksPerQuarter;
    return (frameUnit*KICK_SAMPLE_RATE*60+divisor-1)/divisor;
  }
  uint64_t durationAt(unsigned inPass)const{
    return score==&wakandaScore ? tickLength(wakanda::bpm) : tickLength(avengers::tempoAtTick(inPass));
  }

  struct Key {
    PitchedSample sample;
    uint16_t endTick=0,gain=0;
    uint8_t pitch=0;
  };
  struct Tail {
    PitchedSample sample;
    uint16_t remaining=0,startGain=0;
    uint8_t shift=0;
    unsigned gain()const{return (unsigned(remaining)*startGain)>>shift;}
  };
  const PolyphonicScore* score=&wakandaScore;
  Key keys[capacity]{};
  Tail tails[capacity]{};
  uint32_t frame=0,nextBeatFrame=0;
  uint64_t nextTickTime=0;
  uint16_t nextTick=0,nextNote=0,scoreGain=fullGain;

  void fade(const Key& key,unsigned shift){
    Tail* slot=&tails[0];
    for(unsigned i=0;i<score->polyphony;++i){
      auto& tail=tails[i];
      if(!tail.remaining){slot=&tail;break;}
      if(tail.gain()<slot->gain())slot=&tail;
    }
    slot->sample=key.sample;
    slot->remaining=1u<<shift;slot->startGain=key.gain;slot->shift=shift;
  }
  void press(const PolyphonicNote& note,unsigned end,uint8_t instrument,bool tied){
    for(unsigned i=0;i<score->polyphony;++i){
      auto& key=keys[i];
      if(key.pitch)continue;
      key.sample.begin(instrument,note.pitch,tied);
      key.pitch=note.pitch;key.endTick=end;key.gain=tied ? 0 : fullGain;
      break;
    }
  }
  unsigned playTick(uint8_t instrument){
    const unsigned inPass=nextTick%score->ticksPerPass;
    // Pedalled releases resonate for 93 ms; ordinary key releases decay in 23 ms.
    const unsigned releaseShift=score==&wakandaScore || avengers::pedalAtTick(inPass) ? 12 : 10;
    for(unsigned i=0;i<score->polyphony;++i){
      auto& key=keys[i];
      if(key.pitch && key.endTick==nextTick){
        fade(key,releaseShift);key.pitch=0;
      }
    }
    if(!inPass)nextNote=0;
    if(score==&avengersScore)scoreGain=avengers::gainAtTick(inPass);
    unsigned attacks=0;
    while(nextNote<score->noteCount && score->notes[nextNote].start==inPass){
      const auto& note=score->notes[nextNote++];
      press(note,nextTick+note.duration,instrument,false);
      ++attacks;
    }
    if(inPass%ticksPerQuarter==0){
      uint64_t beatEnd=nextTickTime;
      for(unsigned i=0;i<ticksPerQuarter;++i)beatEnd+=durationAt(inPass+i);
      nextBeatFrame=frameAt(beatEnd);
    }
    nextTickTime+=durationAt(inPass);
    ++nextTick;
    return attacks;
  }
  int16_t mixFrame(){
    int32_t sum=0;
    unsigned weight=0;
    for(unsigned i=0;i<score->polyphony;++i){
      auto& key=keys[i];
      if(!key.pitch)continue;
      sum+=key.sample.next()*int32_t(key.gain);
      weight+=key.gain;
      if(key.gain<fullGain)key.gain+=2;
    }
    for(unsigned i=0;i<score->polyphony;++i){
      auto& tail=tails[i];
      if(!tail.remaining)continue;
      const unsigned gain=tail.gain();
      sum+=tail.sample.next()*int32_t(gain);
      weight+=gain;
      --tail.remaining;
    }
    // The largest written chord sets the headroom. Share it with any overlapping
    // releases first, then apply the page dynamic to held keys and tails alike.
    const unsigned chordGain=score->polyphony*fullGain;
    const int32_t mixed=sum/int32_t(weight>chordGain ? weight : chordGain);
    return static_cast<int16_t>(mixed*int32_t(scoreGain)/int32_t(fullGain));
  }
public:
  bool finished()const{return frame==endFrame;}
  uint8_t currentBar()const{
    const unsigned tick=frame==frameAt(nextTickTime) ? nextTick : nextTick-1;
    return (tick%score->ticksPerPass)/wakanda::ticksPerBar+1;
  }
  uint32_t framesToBeat()const{return finished() ? UINT32_MAX : nextBeatFrame-frame;}
  void seek(uint8_t track,int index,uint8_t instrument){
    *this=PolyphonicPlayer{};
    score=track==avengersTrack ? &avengersScore : &wakandaScore;
    if(index<=0)return;
    const unsigned target=unsigned(index)*wakanda::ticksPerBar;
    uint64_t time=0;
    for(unsigned t=0;t<target;++t){
      time+=durationAt(t%score->ticksPerPass);
      if(frameAt(time)>=endFrame)return;
    }
    nextTick=target;nextTickTime=time;
    frame=nextBeatFrame=frameAt(time);
    const unsigned inPass=nextTick%score->ticksPerPass;
    while(nextNote<score->noteCount && score->notes[nextNote].start<inPass){
      const auto& note=score->notes[nextNote++];
      const unsigned end=note.start+note.duration;
      if(end>inPass)press(note,nextTick+(end-inPass),instrument,true);
    }
  }
  void setInstrument(uint8_t instrument){
    for(unsigned i=0;i<score->polyphony;++i){
      auto& key=keys[i];
      if(!key.pitch)continue;
      fade(key,7);
      key.sample.begin(instrument,key.pitch,true);
      key.gain=0;
    }
  }
  unsigned render(int16_t* output,size_t frames,uint8_t instrument,uint32_t* instruments){
    unsigned attacks=0;
    while(frames && !finished()){
      if(frame==frameAt(nextTickTime))attacks+=playTick(instrument);
      const uint32_t nextFrame=frameAt(nextTickTime);
      const uint32_t boundary=nextFrame<endFrame ? nextFrame : endFrame;
      const size_t count=frames<boundary-frame ? frames : boundary-frame;
      for(size_t i=0;i<count;++i)*output++=mixFrame();
      frame+=count;frames-=count;
    }
    while(frames--)*output++=0;
    if(instruments)*instruments=attacks ? 1u<<instrument : 0;
    return attacks;
  }
};
}
