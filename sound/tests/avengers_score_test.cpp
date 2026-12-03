#include <algorithm>
#include <array>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <initializer_list>
#include <vector>
#include "../reed_bridge/SongPlayer.h"

using namespace beatblocks::song;

constexpr unsigned pageTicks=27*48,deadline=117*KICK_SAMPLE_RATE;
// Independent exact rational clock. The three tempos give 55125/29,
// 7875/4 and 55125/23 PCM frames per tick at 44.1 kHz.
constexpr uint64_t denominator=29*4*23;
constexpr uint64_t timeInPass(unsigned tick){
  const auto first=std::min(tick,384u);
  const auto middle=std::min(tick-first,228u);
  return first*55125ull*(denominator/29)+middle*7875ull*(denominator/4)+
         (tick-first-middle)*55125ull*(denominator/23);
}
constexpr unsigned frameAt(unsigned tick){
  const uint64_t time=(tick/pageTicks)*timeInPass(pageTicks)+timeInPass(tick%pageTicks);
  return (time+denominator/2)/denominator;
}
static_assert(frameAt(384)==729931 && frameAt(612)==1178806 && frameAt(pageTicks)==2818176);

static int sampleAt(unsigned id,unsigned pitch,unsigned frame,bool sustained=false){
  const auto patch=melodyInstruments[id];
  const auto* data=beatblocks::sampleFor(id).data;
  const auto step=unsigned(65536*std::exp2((int(pitch)-patch.rootMidi)/12.)+.5);
  const uint64_t loop=uint64_t(patch.loopStart)*65536,length=uint64_t(patch.loopLength)*65536;
  uint64_t pos=uint64_t(frame)*step+(sustained ? loop : 0);
  if(pos>=loop+length)pos=loop+(pos-loop)%length;
  const auto index=pos/65536;
  return data[index]+(int(data[index+1])-data[index])*int((pos>>8)&255)/256;
}

// The opening of m5 sounds the G-minor harmony on both staves, across six keys.
static int fullChord(unsigned id,unsigned frame,bool sustained=false){
  int sum=0;
  for(unsigned pitch:{31,43,50,55,58,62})sum+=sampleAt(id,pitch,frame,sustained);
  return sum/6*166/256;
}
static void verifyInstruments(){
  constexpr std::array<unsigned,9> instruments{6,7,8,10,11,12,13,14,15};
  std::array<std::array<int16_t,256>,instruments.size()> openings{};
  for(unsigned i=0;i<instruments.size();++i){
    const auto id=instruments[i],replacement=instruments[(i+1)%instruments.size()];
    SongPlayer player;
    player.setInstrument(id);player.beginScore(avengersTrack);player.setPhrase(4);
    uint32_t mask=0;
    auto& pcm=openings[i];
    assert(player.renderScore(pcm.data(),pcm.size(),&mask)==6 && mask==(1u<<id));
    for(unsigned f=0;f<pcm.size();++f)assert(pcm[f]==fullChord(id,f));
    for(unsigned k=0;k<i;++k)assert(pcm!=openings[k]);
    player.setInstrument(replacement);
    std::array<int16_t,512> crossed{};
    assert(player.renderScore(crossed.data(),crossed.size(),&mask)==0 && !mask);
    assert(crossed[0]==fullChord(id,pcm.size()));
    for(unsigned f=128;f<crossed.size();++f)assert(crossed[f]==fullChord(replacement,f,true));
  }
}

static void verifyReleases(){
  SongPlayer player;
  player.beginScore(avengersTrack);
  std::array<int16_t,256> pcm{};
  // The gap after m1 beat one damps out after 1,024 frames with the pedal up.
  std::vector<int16_t> dry(frameAt(12)+1024);
  player.renderScore(dry.data(),dry.size());
  player.renderScore(pcm.data(),pcm.size());
  assert(std::all_of(pcm.begin(),pcm.end(),[](int sample){return sample==0;}));

  // Beat three in m4 has its own pedal mark. Listen in the rest half-way
  // through the 4,096-frame release of its E-flat bass and upper chord.
  constexpr unsigned bar=3*48;
  player.setPhrase(3);
  const unsigned release=frameAt(bar+30),age=release-frameAt(bar+24)+2048;
  std::vector<int16_t> pedalled(release-frameAt(bar)+2048);
  player.renderScore(pedalled.data(),pedalled.size());
  player.renderScore(pcm.data(),pcm.size());
  for(unsigned f=0;f<pcm.size();++f){
    int sum=0;
    for(unsigned pitch:{27,39,46,55,58})sum+=sampleAt(6,pitch,age+f);
    const int tailGain=(2048-f)*256/4096;
    assert(pcm[f]==sum*tailGain/(6*256)*166/256);
  }
}

static void verifyExpression(){
  SongPlayer player;
  player.beginScore(avengersTrack);
  // Enter m20 in the middle of the D5 tie. D6 and G3 are fresh attacks.
  player.setPhrase(19);
  std::array<int16_t,512> pcm{};
  uint32_t mask=0;
  assert(player.renderScore(pcm.data(),pcm.size(),&mask)==2 && mask==(1u<<6));
  for(unsigned f=128;f<pcm.size();++f){
    const int sum=sampleAt(6,74,f,true)+sampleAt(6,86,f)+sampleAt(6,55,f);
    assert(pcm[f]==sum/6*166/256);
  }

  // Inside the diminuendo in m13 and the crescendo in m21, verify the gain on
  // an already ringing note, after the previous key's pedal tail has died away.
  for(unsigned bar:{13,21}){
    const unsigned base=(bar-1)*48;
    player.setPhrase(bar-1);
    const unsigned first=frameAt(base+35)-frameAt(base)+512;
    std::vector<int16_t> lead(first);
    player.renderScore(lead.data(),lead.size());
    assert(player.renderScore(pcm.data(),pcm.size(),&mask)==0 && !mask);
    const unsigned age=first-(frameAt(base+33)-frameAt(base));
    const int gain=bar==13 ? 222-56*11/24 : 166+56*11/24;
    const unsigned pitch=bar==13 ? 69 : 55;
    for(unsigned f=0;f<pcm.size();++f)
      assert(pcm[f]==sampleAt(6,pitch,age+f)/6*gain/256);
  }
}

static void verifyRun(){
  std::array<unsigned,pageTicks> starts{};
  for(const auto& n:avengers::notes)++starts[n.start];
  SongPlayer player;
  player.beginScore(avengersTrack);
  std::array<int16_t,2500> pcm{};
  unsigned total=0;
  uint32_t mask=0;
  for(unsigned tick=0;frameAt(tick)<deadline;++tick){
    const unsigned frame=frameAt(tick),within=tick%pageTicks,nextBeat=(tick/12+1)*12;
    assert(!player.finished() && player.currentBar()==within/48+1);
    assert(player.framesToBeat()==(tick%12 ? frameAt(nextBeat)-frame : 0));
    const auto hits=player.renderScore(pcm.data(),1,&mask);
    assert(hits==starts[within] && mask==(hits ? 1u<<6 : 0u));
    total+=hits;
    assert(player.framesToBeat()==frameAt(nextBeat)-frame-1);
    const unsigned count=std::min(deadline,frameAt(tick+1))-frame;
    assert(count<=pcm.size());
    assert(player.renderScore(pcm.data()+1,count-1,&mask)==0 && !mask);
  }
  assert(avengers::noteCount==781 && total==1451);
  assert(player.finished() && player.currentBar()==23 && player.framesToBeat()==UINT32_MAX);
  assert(player.renderScore(pcm.data(),pcm.size(),&mask)==0 && !mask);
  assert(std::all_of(pcm.begin(),pcm.end(),[](int sample){return sample==0;}));

  // Exercise the final partially played measure and a single buffer spanning
  // the score cutoff, using the same zero-based bar seeks as the firmware.
  constexpr unsigned lastBar=27+22;
  const unsigned remaining=deadline-frameAt(lastBar*48);
  player.setPhrase(lastBar);
  std::vector<int16_t> final(remaining+128);
  player.renderScore(final.data(),final.size());
  assert(player.finished() && std::all_of(final.end()-128,final.end(),[](int sample){return sample==0;}));
  std::printf("PASS: Avengers, %u attacks per 27-bar page, %u attacks in 117 s, three tempos, dynamics, ties and nine instruments.\n",
              avengers::noteCount,total);
}

int main(){
  verifyInstruments();
  verifyExpression();
  verifyReleases();
  verifyRun();
}
