#pragma once
#include <stdint.h>
#include "MelodyInstruments.h"

namespace beatblocks::song {
constexpr uint32_t countMs=3000, measureMs=3000, dwellMs=50, contactTimeoutMs=2200, runLimitMs=120000;
constexpr uint16_t bottomSix=1u<<13;
constexpr uint8_t goldenHourTrack=0,jasmineFlowerTrack=1,rockDrumTrack=2,antManTrack=3,wakandaTrack=4,avengersTrack=5,maxSongTrack=avengersTrack;
constexpr bool validSongTrack(int id){return id>=0 && id<=maxSongTrack;}
constexpr uint8_t firstSongBar(uint8_t id){
  if(id==goldenHourTrack)return 36;
  if(id==antManTrack)return 17;
  return 1;
}

enum class Phase { Ready, Count, Play, Paused, Lost, Won };
enum class Result { None, Ok, Miss };
inline const char* name(Phase phase) {
  constexpr const char* names[]={"ready","count","play","paused","lost","won"};
  return names[static_cast<unsigned>(phase)];
}
inline const char* name(Result result) {
  constexpr const char* names[]={"none","ok","miss"};
  return names[static_cast<unsigned>(result)];
}
inline bool playablePattern(uint16_t mask) {
  const unsigned blocks=__builtin_popcount(mask);
  return (mask&255) && (mask>>8) && (blocks==3 || blocks==4);
}

struct Game {
  Phase phase=Phase::Ready, resumePhase=Phase::Count;
  Result last=Result::None, decision=Result::None;
  uint32_t rev=0, seq=0, due=0, windowMs=0, lastContact=0, musicSeq=0;
  uint32_t ends=0;
  uint16_t round=0,hits=0,target=0;
  uint16_t missMissing=0,missExtra=0;
  uint8_t lives=3,bar=0,bpm=96,instrument=pianoId,track=goldenHourTrack;
  bool musicPlaying=false;
  uint16_t placementTicks=0,matchedPatterns=0;

  bool active() const {return phase!=Phase::Ready;}
  bool timed() const {return phase==Phase::Count || phase==Phase::Play;}
  bool running() const {return timed() || phase==Phase::Paused;}
  bool ownsTransport() const {return active();}
  uint8_t led(uint32_t now) const {
    if(!timed())return 0;
    const int32_t remaining=static_cast<int32_t>(due-now);
    if(remaining<=0)return 8;
    const uint32_t elapsed=remaining>=static_cast<int32_t>(windowMs) ? 0 : windowMs-remaining;
    return 1+elapsed*8/windowMs;
  }
  void setLayout(uint16_t mask) {configured=mask & ~bottomSix;}
  void resetStream(uint32_t seed) {
    const auto slots=configured;
    *this=Game{};
    configured=usable=slots;rng=seed ? seed : 1;
  }
  void pause() {
    if(!timed())return;
    listeningForPlacements=false;
    resumePhase=phase;phase=Phase::Paused;due=0;decision=Result::None;++seq;
  }
  // The audio task reports the score position. The monotonic run clock owns
  // the game deadline, even during a network interruption or a silent passage.
  void audioProgress(uint32_t revision,uint8_t written,bool finished) {
    if(revision!=rev || !musicPlaying)return;
    if(written!=bar){bar=written;++musicSeq;}
    if(!finished)return;
    musicPlaying=false;++musicSeq;
  }
  void command(uint32_t revision,bool run,bool watched,uint32_t now,
               uint32_t sentSeq,Result sentDecision,bool viewerSawDeadline,int selectedInstrument=-1,int selectedTrack=-1) {
    if(revision<rev)return;
    if(isMelodyInstrument(selectedInstrument) && selectedInstrument!=instrument){
      instrument=static_cast<uint8_t>(selectedInstrument);++musicSeq;
    }
    if(revision>rev){
      const uint16_t previous=target;
      placementTicks=matchedPatterns=lastAccentRound=0;listeningForPlacements=false;
      rev=revision;round=hits=target=0;lives=3;last=decision=Result::None;
      missMissing=missExtra=0;
      phase=Phase::Ready;bar=0;due=windowMs=ends=0;musicPlaying=musicQueued=false;
      lastContact=now;++seq;++musicSeq;
      usable=configured;
      if(!run)return;
      if(validSongTrack(selectedTrack))
        track=static_cast<uint8_t>(selectedTrack);
      if(!canDraw())return;
      phase=Phase::Count;bar=firstSongBar(track);round=1;target=draw(previous);
      ends=now+runLimitMs;
      windowMs=countMs;due=now+windowMs;musicStartAt=due;musicQueued=true;
      if(!watched)pause();
      return;
    }
    if(!run || !running() || expire(now))return;
    if(!watched){pause();return;}
    if(timed() && now-lastContact>=contactTimeoutMs)pause();
    if(sentSeq!=seq)return;
    lastContact=now;
    if(phase==Phase::Paused){
      if(resumePhase==Phase::Count && !musicPlaying) {
        phase=Phase::Count;windowMs=countMs;due=now+windowMs;
      }else startSweep(now);
      ++seq;
    }else if(phase==Phase::Play && decision!=Result::None && decision==sentDecision &&
             (decision==Result::Ok || viewerSawDeadline)){
      last=decision;decision=Result::None;
      if(last==Result::Ok){
        ++hits;missMissing=missExtra=0;
      }else{
        --lives;
        missMissing=target & ~rowsAtMiss;
        missExtra=rowsAtMiss & ~target;
      }
      if(!lives){
        phase=Phase::Lost;due=windowMs=0;
        musicQueued=musicPlaying=false;++musicSeq;
      }
      else{++round;target=draw(target);startSweep(now);}
      ++seq;
    }
  }
  void tick(uint32_t now,uint16_t physical) {
    expire(now);
    if(musicQueued && static_cast<int32_t>(now-musicStartAt)>=0){
      musicQueued=false;musicPlaying=true;++musicSeq;
    }
    if(timed() && now-lastContact>=contactTimeoutMs)pause();
    const bool atDeadline=timed() && static_cast<int32_t>(now-due)>=0;
    const uint32_t sampleUntil=atDeadline ? due : now;
    const bool listen=timed() && decision==Result::None;
    if(listen && (!listeningForPlacements || placementRound!=round)){
      // Magnets already held or debouncing when the target becomes live must
      // release before they can produce an insertion edge in this arrangement.
      heldAtBoundary=stable|candidate;
      placementRound=round;
    }
    listeningForPlacements=listen;
    const uint16_t previousStable=stable;
    if(candidate!=stable && static_cast<int32_t>(sampleUntil-(changedAt+dwellMs))>=0)
      stable=candidate;
    physical&=usable;
    if(physical!=candidate){candidate=physical;changedAt=now;}
    if(listen){
      const uint16_t inserted=stable & ~previousStable & target & ~heldAtBoundary;
      placementTicks+=__builtin_popcount(inserted);
    }
    heldAtBoundary&=stable|candidate;
    if(phase==Phase::Count && atDeadline){startSweep(now);++seq;}
    if(phase!=Phase::Play || decision!=Result::None)return;
    if(stable==target){
      decision=Result::Ok;
      if(lastAccentRound!=round){lastAccentRound=round;++matchedPatterns;}
    }
    else if(static_cast<int32_t>(now-due)>=0){
      rowsAtMiss=stable & usable;
      decision=Result::Miss;
    }
  }
private:
  bool expire(uint32_t now) {
    if(!running() || static_cast<int32_t>(now-ends)<0)return false;
    phase=Phase::Won;due=windowMs=0;decision=Result::None;
    musicQueued=musicPlaying=false;++musicSeq;++seq;
    return true;
  }
  uint16_t heldAtBoundary=0,placementRound=0,lastAccentRound=0;
  bool listeningForPlacements=false;
  uint32_t rng=1,changedAt=0,musicStartAt=0;
  uint16_t candidate=0,stable=0,configured=uint16_t(~bottomSix),usable=uint16_t(~bottomSix);
  uint16_t rowsAtMiss=0;
  bool musicQueued=false;
  bool canDraw() const {return (usable&255) && (usable>>8) && __builtin_popcount(usable)>=4;}
  void startSweep(uint32_t now){
    phase=Phase::Play;
    windowMs=8*(60000u/bpm);due=now+windowMs;
  }
  uint32_t random(){
    rng^=rng<<13;rng^=rng>>17;rng^=rng<<5;return rng;
  }
  uint16_t pick(uint16_t choices){
    unsigned selected=random()%__builtin_popcount(choices);
    while(selected--)choices &= choices-1;
    return choices & -choices;
  }
  // Choose distinct subsets of old and empty slots. Removing each tried slot
  // from its pool bounds the search even when a sparse board has no such move.
  uint16_t findPattern(uint16_t oldSlots, unsigned keep, uint16_t emptySlots, unsigned add,
                       uint16_t previous, uint16_t chosen=0) {
    if(!keep && !add)
      return playablePattern(chosen) && chosen!=previous && chosen!=(candidate&usable) ? chosen : 0;
    uint16_t& pool=keep ? oldSlots : emptySlots;
    const unsigned needed=keep ? keep : add;
    while(static_cast<unsigned>(__builtin_popcount(pool))>=needed) {
      const uint16_t slot=pick(pool);
      pool^=slot;
      const uint16_t found=findPattern(oldSlots,keep ? keep-1 : 0,emptySlots,
                                       keep ? add : add-1,previous,chosen|slot);
      if(found)return found;
    }
    return 0;
  }
  uint16_t draw(uint16_t previous) {
    const uint16_t empty=usable & ~previous;
    const auto variation=[&](unsigned keep,unsigned add) {
      return findPattern(previous,keep,empty,add,previous);
    };
    uint16_t next;
    if(round==1) next=findPattern(0,0,usable,3,previous);
    else if(round<=4) next=variation(2,1);
    else {
      const bool three=__builtin_popcount(previous)==3;
      // With three, shift two or add the fourth. With four, shift two or
      // move one and lift another to return to three.
      const unsigned keepForThree=three ? 1 : 2, addForThree=three ? 2 : 1;
      const unsigned keepForFour=three ? 3 : 2, addForFour=three ? 1 : 2;
      const bool wantFour=random()&1;
      next=wantFour ? variation(keepForFour,addForFour) : variation(keepForThree,addForThree);
      if(!next)next=wantFour ? variation(keepForThree,addForThree) : variation(keepForFour,addForFour);
      // Four calibrated sensors can leave just one empty slot, or none.
      if(!next)next=three ? variation(2,1) : variation(3,0);
    }
    // Reeds may have moved while the previous verdict was in flight. The
    // physical mask is excluded above. A departed mask must earn a new dwell
    // if it is requested again, even when it was the last debounced reading.
    if(next==stable && stable!=candidate)stable=0;
    return next;
  }
};
}
