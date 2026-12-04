#pragma once
#include "SampleMixer.h"
#include "SongChallenge.h"
#include "AntManChart.h"
#include "GoldenHourChart.h"
#include "JasmineFlowerChart.h"
#include "RockDrumChart.h"
#include "PolyphonicPlayer.h"
#include <cstring>

namespace beatblocks::song {
// Play each instrument's own PCM attack, then sustain its calibrated loop.
static_assert(sizeof(melodyInstruments)/sizeof(melodyInstruments[0])==kInstrumentCount,
              "Melody and row instrument IDs must agree");
class SongPlayer {
  // These two melodies use a 250 ms subdivision: 12 per Golden Hour bar, 16 per
  // four-beat Jasmine Flower bar at quarter note = 60.
  static constexpr uint32_t subdivisionFrames=KICK_SAMPLE_RATE/4;
  static constexpr uint16_t jasmineBars=sizeof(jasmine::notes)/sizeof(jasmine::notes[0]);
  static_assert(jasmineBars==16 && sizeof(jasmine::notes[0])==16,"Jasmine Flower score dimensions");
  // The drum page gives no tempo. Fit all written repeats into the playing
  // time after count-in (about 82 BPM), rounding each eighth to a PCM frame.
  static constexpr uint32_t rockTimeDivisor=1000*rock::playedBars*rock::eighthsPerBar;
  static constexpr uint32_t rockEighthFrames=
    (uint64_t(KICK_SAMPLE_RATE)*(runLimitMs-countMs)+rockTimeDivisor/2)/rockTimeDivisor;
  // The part marks Allegro. Four passes at 129.23 BPM fill the 117s game window.
  static constexpr uint32_t antManQuarterFrames=uint64_t(KICK_SAMPLE_RATE)*(runLimitMs-countMs)/
    (1000*antman::passes*antman::quartersPerPass);
  static constexpr uint32_t antManTickFrame(unsigned tick){return (antManQuarterFrames*tick+2)/4;}
  static_assert(kInstrumentCount<=16,"Reserve a diagnostic bit for the synthesized hi-hat");
  static constexpr uint32_t unit=PitchedSample::unit;
  struct Voice {
    PitchedSample sample;
    uint32_t gain=0;
    uint8_t midi=0,fadeInFrames=0;
    bool released=false;
  };
  Voice voices[4]{};
  SampleMixer drums;
  PolyphonicPlayer polyphonic;
  uint8_t writtenBar=0,steps=12,notes[16]{};
  uint8_t track=goldenHourTrack;
  uint32_t elapsed=0,nextMelodyTick=0;
  uint8_t subdivision=12,nextVoice=0,envelopeClock=0;
  int16_t previous=-1;
  uint8_t instrument=pianoId;
  uint16_t trackIndex=0;
  uint32_t trackFrames=0;
  bool ended=false;

  bool usesPolyphonicScore()const{return track==wakandaTrack || track==avengersTrack;}
  void release() {for(auto& voice:voices)voice.released=true;}
  void startVoice(uint8_t midi,bool tied=false,uint32_t gain=unit) {
    release();
    Voice& voice=voices[nextVoice];
    voice.sample.begin(instrument,midi,tied);
    voice.midi=midi;voice.released=false;voice.gain=gain;
    voice.fadeInFrames=tied ? 128 : 0;
    nextVoice=(nextVoice+1)%4;
  }
  void reset(){
    const auto selected=instrument,score=track;
    *this=SongPlayer{};
    instrument=selected;track=score;
  }
  uint16_t bars()const{
    if(track==rockDrumTrack)return rock::playedBars;
    if(track==antManTrack)return antman::barsPerPass*antman::passes;
    return track==jasmineFlowerTrack ? jasmineBars : cueCount;
  }
  uint32_t phraseFrames()const{
    if(track==antManTrack)return antManTickFrame(steps);
    return steps*(track==rockDrumTrack ? rockEighthFrames : subdivisionFrames);
  }
  uint32_t antManGain()const{
    constexpr uint32_t mp=unit*3/5;
    if(writtenBar<25)return mp;
    if(writtenBar>26)return unit;
    // Swell on the held B flat from the midpoint of m25 to the rest in m26.
    const uint32_t frame=elapsed+(writtenBar==26 ? 4*antManQuarterFrames : 0);
    constexpr uint32_t from=2*antManQuarterFrames,span=4*antManQuarterFrames;
    if(frame<=from)return mp;
    if(frame>=from+span)return unit;
    return mp+(frame-from)*(unit-mp)/span;
  }
  unsigned renderDrums(int16_t* output,size_t frames,uint32_t& instruments){
    unsigned starts=0;
    while(frames){
      if(subdivision<steps && elapsed==subdivision*rockEighthFrames){
        const auto hits=rock::hits(writtenBar,subdivision++);
        uint32_t started=0;
        if((hits&rock::kick) && drums.trigger({KICK_PCM,KICK_NUM_SAMPLES}))started|=rock::kick;
        if((hits&rock::snare) && drums.trigger({SNARE_PCM,SNARE_NUM_SAMPLES}))started|=rock::snare;
        if(hits&rock::closedHat){drums.triggerHat();started|=rock::closedHat;}
        instruments|=started;
        starts+=__builtin_popcount(started);
      }
      size_t count=frames;
      if(subdivision<steps){
        const uint32_t untilNext=subdivision*rockEighthFrames-elapsed;
        if(untilNext<count)count=untilNext;
      }
      drums.render(output,count,true);
      output+=count;frames-=count;elapsed+=count;
    }
    return starts;
  }
public:
  void setInstrument(uint8_t id){
    if(!isMelodyInstrument(id) || id==instrument)return;
    instrument=id;
    if(usesPolyphonicScore()){polyphonic.setInstrument(id);return;}
    // Crossfade a sustained key, including a tie. Keep the original score clock
    // and note count. A written rest remains silent until the next attack.
    for(const auto& voice:voices){
      if(voice.gain && !voice.released){
        startVoice(voice.midi,true,voice.gain);
        break;
      }
    }
  }
  void beginScore(uint8_t selected=goldenHourTrack){
    reset();track=validSongTrack(selected) ? selected : goldenHourTrack;
    setPhrase(0);
  }
  uint8_t currentBar()const{return usesPolyphonicScore() ? polyphonic.currentBar() : writtenBar;}
  bool finished()const{return usesPolyphonicScore() ? polyphonic.finished() : ended;}
  uint32_t framesToBeat()const{
    if(usesPolyphonicScore())return polyphonic.framesToBeat();
    if(ended || trackIndex>=bars())return UINT32_MAX;
    // Golden Hour has two dotted beats per bar. The other scores use quarters.
    const uint32_t beatFrames=track==antManTrack ? antManQuarterFrames :
                              track==rockDrumTrack ? rockEighthFrames*2 :
                              subdivisionFrames*(track==goldenHourTrack ? 6 : 4);
    const uint32_t phase=trackFrames%beatFrames;
    return phase ? beatFrames-phase : 0;
  }
  unsigned renderScore(int16_t* output,size_t frames,uint32_t* startedInstruments=nullptr){
    if(usesPolyphonicScore())return polyphonic.render(output,frames,instrument,startedInstruments);
    unsigned starts=0;
    uint32_t instruments=0;
    while(frames){
      if(ended){for(size_t i=0;i<frames;++i)output[i]=0;break;}
      // Give the final released key its natural decay before returning the amp.
      const uint32_t length=trackIndex<bars() ? phraseFrames() : KICK_SAMPLE_RATE/5;
      const size_t available=length-trackFrames;
      const size_t count=frames<available ? frames : available;
      starts+=renderPhrase(output,count,instruments);
      output+=count;frames-=count;trackFrames+=count;
      if(trackFrames!=length)continue;
      trackFrames=0;
      if(trackIndex==bars())ended=true;
      else if(trackIndex+1<bars())setPhrase(trackIndex+1);
      else if(track==jasmineFlowerTrack)setPhrase(0);
      else if(track==rockDrumTrack || track==antManTrack)ended=true;
      else{++trackIndex;release();}
    }
    if(startedInstruments)*startedInstruments=instruments;
    return starts;
  }
  void setPhrase(int16_t index) {
    if(usesPolyphonicScore()){polyphonic.seek(track,index,instrument);return;}
    if(index<0 || index>=bars()){reset();return;}
    const bool repeating=track==jasmineFlowerTrack && previous==jasmineBars-1 && index==0;
    const bool adjacent=previous>=0 && index==previous+1;
    const bool continuing=(adjacent || repeating) && (track!=antManTrack || elapsed==phraseFrames());
    if(!continuing)reset();
    elapsed=trackFrames=nextMelodyTick=0;subdivision=0;previous=index;trackIndex=index;
    if(track==antManTrack){
      const auto barIndex=index%antman::barsPerPass;
      const auto& bar=antman::score[barIndex];
      writtenBar=antman::firstBar+barIndex;steps=antman::ticksInBar(barIndex);
      std::memcpy(notes,bar.ticks,steps);
      if(!continuing && bar.tiedPitch)startVoice(bar.tiedPitch,true,antManGain());
    }else if(track==rockDrumTrack){
      writtenBar=rock::writtenBar(index);steps=rock::eighthsPerBar;
    }else if(track==jasmineFlowerTrack){
      writtenBar=index+1;steps=sizeof(jasmine::notes[0]);
      std::memcpy(notes,jasmine::notes[index],steps);
    }else{
      const auto cue=cueAt(index);
      writtenBar=cue.bar;steps=sizeof(cue.notes);
      std::memcpy(notes,cue.notes,steps);
      const uint8_t tied=tiedPitch(writtenBar);
      if(!continuing && tied)startVoice(tied,true,unit/2);
    }
  }
  unsigned render(int16_t* output,size_t frames) {
    if(usesPolyphonicScore())return polyphonic.render(output,frames,instrument,nullptr);
    uint32_t instruments=0;
    return renderPhrase(output,frames,instruments);
  }
private:
  unsigned renderPhrase(int16_t* output,size_t frames,uint32_t& instruments) {
    if(track==rockDrumTrack)return renderDrums(output,frames,instruments);
    unsigned starts=0;
    for(size_t i=0;i<frames;++i){
      if(subdivision<steps && elapsed==nextMelodyTick){
        if(track==goldenHourTrack && dampAt(writtenBar,subdivision))release();
        const uint8_t midi=notes[subdivision];
        if(track==antManTrack && midi==antman::release)release();
        else if(midi){startVoice(midi,false,track==antManTrack ? antManGain() : unit);++starts;}
        ++subdivision;
        nextMelodyTick=track==antManTrack ? antManTickFrame(subdivision) : subdivision*subdivisionFrames;
      }
      ++elapsed;
      envelopeClock=(envelopeClock+1)%32;
      int32_t sum=0;
      for(auto& voice:voices){
        if(!voice.gain)continue;
        const int32_t pcm=voice.sample.next();
        int32_t value=pcm*static_cast<int32_t>(voice.gain)/int32_t(unit);
        if(voice.fadeInFrames){
          value=value*(128-voice.fadeInFrames)/128;
          --voice.fadeInFrames;
        }
        sum+=value;
        // Released keys decay in ~80 ms. The oboe line sustains its written
        // dynamic, including the crescendo on the tied note; other scores decay.
        if(!envelopeClock){
          if(track==antManTrack && !voice.released)voice.gain=antManGain();
          else{
            const unsigned shift=voice.released ? 4 : 11;
            voice.gain-=(voice.gain+(1u<<shift)-1)>>shift;
          }
        }
      }
      output[i]=static_cast<int16_t>(sum>32767 ? 32767 : sum< -32768 ? -32768 : sum);
    }
    if(starts)instruments|=1u<<instrument;
    return starts;
  }
};
}
