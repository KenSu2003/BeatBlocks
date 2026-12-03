#include <algorithm>
#include <array>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <initializer_list>
#include <vector>
#include "../reed_bridge/SongPlayer.h"

using namespace beatblocks::song;
constexpr unsigned quarter=23625,barFrames=4*quarter,pageFrames=17*barFrames;
constexpr unsigned deadline=117*KICK_SAMPLE_RATE;
constexpr unsigned frameAtTick(unsigned tick){return (tick*quarter+6)/12;}

// Calculate the interpolated source sample directly from the play position.
static int sampleAt(unsigned instrument,unsigned pitch,unsigned frame,bool sustained=false){
  const auto patch=melodyInstruments[instrument];
  const int16_t* source=beatblocks::sampleFor(instrument).data;
  const unsigned step=unsigned(65536*std::exp2((int(pitch)-patch.rootMidi)/12.)+.5);
  const uint64_t loop=uint64_t(patch.loopStart)*65536,length=uint64_t(patch.loopLength)*65536;
  uint64_t pos=uint64_t(frame)*step+(sustained ? loop : 0u);
  if(pos>=loop+length)pos=loop+(pos-loop)%length;
  const auto index=pos/65536;
  return source[index]+(int(source[index+1])-source[index])*int((pos>>8)&255)/256;
}

static int chordAt(unsigned instrument,std::initializer_list<unsigned> pitches,unsigned frame,bool sustained=false){
  int sum=0;
  for(auto pitch:pitches)sum+=sampleAt(instrument,pitch,frame,sustained);
  return sum/6;
}

static void checkPcm(){
  constexpr std::array<unsigned,9> timbres{6,7,8,10,11,12,13,14,15};
  std::array<std::array<int16_t,256>,timbres.size()> opening{};
  for(unsigned i=0;i<timbres.size();++i){
    const auto id=timbres[i];
    SongPlayer player;
    player.setInstrument(id);player.beginScore(wakandaTrack);
    uint32_t mask=0;
    assert(player.renderScore(opening[i].data(),opening[i].size(),&mask)==4 && mask==(1u<<id));
    for(unsigned j=0;j<opening[i].size();++j)
      assert(opening[i][j]==chordAt(id,{36,48,60,72},j));
    for(unsigned other=0;other<i;++other)assert(opening[other]!=opening[i]);
  }

  // Bar 11 holds a six-key chord for two beats. Switch while all six sound.
  SongPlayer player;
  player.beginScore(wakandaTrack);player.setPhrase(10);
  std::array<int16_t,1024> pcm{};
  uint32_t mask=0;
  assert(player.renderScore(pcm.data(),pcm.size(),&mask)==6 && mask==(1u<<6));
  for(unsigned j=0;j<pcm.size();++j)
    assert(pcm[j]==chordAt(6,{38,50,57,64,65,69},j));
  player.setInstrument(14);
  assert(player.renderScore(pcm.data(),pcm.size(),&mask)==0 && !mask);
  assert(pcm[0]==chordAt(6,{38,50,57,64,65,69},pcm.size()));
  for(unsigned j=128;j<pcm.size();++j)
    assert(pcm[j]==chordAt(14,{38,50,57,64,65,69},j,true));

  // In m16 the left hand rests at tick 12 while the C5/C6 octave remains tied
  // from m15. After 93 ms of pedal resonance, only those two PCM loops remain.
  player.setInstrument(6);player.setPhrase(14);
  std::vector<int16_t> held(barFrames+frameAtTick(12)+4096+128);
  assert(player.renderScore(held.data(),held.size())==29+12);
  for(unsigned j=held.size()-128;j<held.size();++j)
    assert(held[j]==chordAt(6,{72,84},j));
  // During the intervening rest the released left-hand chord is still audible.
  const unsigned release=barFrames+frameAtTick(12);
  bool resonates=false;
  for(unsigned j=release;j<release+128;++j)
    resonates|=held[j]!=chordAt(6,{72,84},j);
  assert(resonates);

  // Direct seek into that tie starts both held keys at the sustain loop;
  // m16's four fresh left-hand notes are the only diagnosed attacks.
  player.setPhrase(15);
  assert(player.renderScore(pcm.data(),pcm.size(),&mask)==4 && mask==(1u<<6));
  for(unsigned j=128;j<pcm.size();++j){
    int sum=sampleAt(6,72,j,true)+sampleAt(6,84,j,true);
    for(unsigned pitch:{60,61,65,67})sum+=sampleAt(6,pitch,j);
    assert(pcm[j]==sum/6);
  }
}

int main(){
  checkPcm();
  constexpr unsigned barCounts[]={12,28,37,36,12,19,28,27,20,20,11,19,10,10,29,27,2};
  std::array<unsigned,816> starts{};
  for(const auto& note:wakanda::notes)++starts[note.start];
  for(unsigned bar=0;bar<17;++bar){
    unsigned count=0;
    for(unsigned i=0;i<48;++i)count+=starts[bar*48+i];
    assert(count==barCounts[bar]);
  }
  // The opening rhythm contains both eighth triplets and straight sixteenths.
  for(unsigned t=0;t<48;++t){
    const bool upper=t==4 || t==8 || t==16 || t==20 || t==24 || t==33 || t==36 || t==39;
    assert(starts[t]==(t==0 ? 4u : unsigned(upper)));
  }
  assert(starts[12*48+18]==1 && starts[12*48+20]==1 && starts[12*48+22]==1);
  assert(starts[16*48]==2 && frameAtTick(17*48)==pageFrames);
  SongPlayer player;
  player.beginScore(wakandaTrack);
  std::array<int16_t,2100> pcm{};
  unsigned total=0;
  uint32_t mask=0;
  for(unsigned tick=0;frameAtTick(tick)<deadline;++tick){
    const unsigned at=frameAtTick(tick),inPage=tick%816;
    assert(!player.finished() && player.currentBar()==inPage/48+1);
    assert(player.framesToBeat()==(quarter-at%quarter)%quarter);
    const unsigned hits=player.renderScore(pcm.data(),1,&mask);
    assert(hits==starts[inPage] && mask==(hits ? 1u<<6 : 0u));
    total+=hits;
    assert(player.framesToBeat()==(quarter-(at+1)%quarter)%quarter);
    const unsigned end=std::min(frameAtTick(tick+1),deadline);
    assert(player.renderScore(pcm.data()+1,end-at-1,&mask)==0 && !mask);
    for(unsigned i=0;i<end-at;++i)assert(pcm[i]>-32768 && pcm[i]<32767);
  }
  assert(total==1142 && player.currentBar()==4 && player.finished() && player.framesToBeat()==UINT32_MAX);
  assert(player.renderScore(pcm.data(),pcm.size(),&mask)==0 && !mask);
  assert(std::all_of(pcm.begin(),pcm.end(),[](int v){return !v;}));

  // A single DMA call can straddle the fermata's end or the exact game cutoff.
  player.beginScore(wakandaTrack);player.setPhrase(16);
  std::vector<int16_t> crossing(barFrames+128);
  assert(player.renderScore(crossing.data(),crossing.size(),&mask)==6 && mask==(1u<<6));
  assert(player.currentBar()==1 && player.framesToBeat()==quarter-128);
  player.setPhrase(54);
  const unsigned remaining=deadline-54*barFrames;
  assert(player.renderScore(crossing.data(),remaining+128,&mask)==24 && mask==(1u<<6));
  assert(player.finished() && std::all_of(crossing.begin()+remaining,crossing.begin()+remaining+128,[](int v){return !v;}));
  std::puts("PASS: Wakanda, 17 bars at 112 BPM, 347 attacks per pass, 1142 attacks in 117s, six-key chords, ties, pedal releases and nine timbres.");
}
