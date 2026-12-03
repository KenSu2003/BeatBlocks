#include <algorithm>
#include <array>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <initializer_list>
#include <vector>
#include "../reed_bridge/SongPlayer.h"

using namespace beatblocks::song;
constexpr unsigned quarter=20475, ticksPerPair=28, ticksPerPass=252;
constexpr unsigned frame(unsigned tick){return (tick*quarter+2)/4;}
static_assert(4*frame(ticksPerPass)==117*KICK_SAMPLE_RATE);

struct Note {unsigned onset,gate; uint8_t pitch;};
struct Tick {uint8_t attack=0,held=0;};
static std::array<Tick,ticksPerPass> expectedScore(){
  std::array<Tick,ticksPerPass> ticks{};
  auto pair=[&](unsigned index,std::initializer_list<Note> notes){
    for(const auto n:notes){
      assert(n.onset+n.gate<=ticksPerPair);
      const unsigned start=index*ticksPerPair+n.onset;
      ticks[start].attack=n.pitch;
      for(unsigned t=start;t<start+n.gate;++t){
        assert(!ticks[t].held);
        ticks[t].held=n.pitch;
      }
    }
  };
  // Written 4/4 + 3/4 pairs. Durations are sounding sixteenths, with the
  // m18 breath, the ties across barlines, and the rests accounted for.
  pair(0,{{0,14,68},{14,9,65},{24,2,73},{26,2,72}});
  pair(1,{{0,14,68},{14,6,65},{22,2,65},{24,2,68},{26,2,72}});
  for(unsigned i:{2,3})pair(i,{{0,14,76},{14,6,77},{22,2,65},{24,2,68},{26,2,72}});
  pair(4,{{0,24,70}});
  constexpr uint8_t upper[]{80,76,82,76},tenuto[]{80,77,82,77};
  for(unsigned i=0;i<4;++i){
    pair(5+i,{{0,2,77},{4,2,77},{8,2,77},{10,1,77},{14,1,upper[i]},
              {18,1,upper[i]},{22,2,tenuto[i]},{24,2,upper[i]}});
  }
  return ticks;
}
static void checkTimbres(){
  std::array<std::array<int16_t,256>,9> attacks{};
  unsigned i=0;
  for(uint8_t id:{6,7,8,10,11,12,13,14,15}){
    SongPlayer player;
    player.setInstrument(id);player.beginScore(3);
    uint32_t mask=0;
    assert(player.renderScore(attacks[i].data(),attacks[i].size(),&mask)==1 && mask==(1u<<id));
    const auto patch=melodyInstruments[id];
    const auto* data=beatblocks::sampleFor(id).data;
    const auto increment=uint32_t(65536*std::exp2((68.-patch.rootMidi)/12.)+.5);
    for(unsigned j=0;j<attacks[i].size();++j){
      const auto pos=j*increment,idx=pos/65536;
      const int pcm=data[idx]+(int(data[idx+1])-data[idx])*int((pos>>8)&255)/256;
      assert(attacks[i][j]==pcm*(65536*3/5)/65536);
    }
    for(unsigned j=0;j<i;++j)assert(attacks[i]!=attacks[j]);
    ++i;
  }
}
int main(){
  checkTimbres();
  const auto expected=expectedScore();
  SongPlayer player;
  uint8_t instrument=6;
  player.beginScore(3);
  unsigned totalStarts=0;
  uint8_t sounding=0;
  std::array<int16_t,(quarter+3)/4> audio{};
  double preCrescendo=0;
  for(unsigned tick=0;tick<4*ticksPerPass;++tick){
    const unsigned local=tick%ticksPerPass,pos=local%ticksPerPair;
    const unsigned bar=17+local/ticksPerPair*2+(pos>=16);
    assert(player.currentBar()==bar && !player.finished());
    const auto& b=antman::score[bar-17];
    if(pos==0 || pos==16)assert(b.tiedPitch==(expected[local].attack ? 0 : expected[local].held));
    const auto event=b.ticks[pos>=16 ? pos-16 : pos];
    const uint8_t attack=event>1 ? event : 0;
    if(event)sounding=attack;
    assert(attack==expected[local].attack && sounding==expected[local].held);
    if(tick==17){instrument=14;player.setInstrument(instrument);} // Inside the m17→18 tie.
    if(tick==24){instrument=6;player.setInstrument(instrument);}  // After the breath.
    const unsigned at=frame(tick),count=frame(tick+1)-at;
    assert(player.framesToBeat()==(quarter-at%quarter)%quarter);
    uint32_t mask=UINT32_MAX;
    const unsigned starts=player.renderScore(audio.data(),1,&mask);
    assert(starts==unsigned(attack!=0) && mask==(attack ? 1u<<instrument : 0u));
    totalStarts+=starts;
    assert(player.framesToBeat()==(quarter-(at+1)%quarter)%quarter);
    assert(player.renderScore(audio.data()+1,count-1,&mask)==0 && !mask);
    // A full sixteenth is enough for the released PCM to become silent.
    // This checks every staccato gap, breath, rest, tie and repeated entrance.
    double energy=0;
    for(unsigned j=count-256;j<count;++j)energy+=double(audio[j])*audio[j];
    if(expected[local].held)assert(energy>100);
    else assert(energy==0);
    if(tick==4*ticksPerPair+7)preCrescendo=energy;
    if(tick==4*ticksPerPair+23)assert(energy>preCrescendo*2);
  }
  assert(totalStarts==208 && player.finished() && player.currentBar()==34);
  uint32_t mask=UINT32_MAX;
  assert(player.framesToBeat()==UINT32_MAX && player.renderScore(audio.data(),128,&mask)==0 && !mask);
  assert(std::all_of(audio.begin(),audio.begin()+128,[](int16_t value){return value==0;}));
  // A direct seek into m18 should sound the tied F4 without replaying its attack.
  player.beginScore(3);player.setPhrase(1);
  assert(player.renderScore(audio.data(),audio.size(),&mask)==0 && !mask);
  assert(*std::max_element(audio.begin(),audio.end())>100);
  // Real DMA buffers straddle a repeat. A single call that extends past the
  // fourth pass must leave the board silent at the deadline.
  player.beginScore(3);
  player.setPhrase(17);
  std::vector<int16_t> crossing(3*quarter+128);
  assert(player.renderScore(crossing.data(),crossing.size(),&mask)==4 && mask==(1u<<6));
  assert(player.currentBar()==17 && player.framesToBeat()==quarter-128);
  player.setPhrase(71);
  assert(player.renderScore(crossing.data(),crossing.size(),&mask)==3 && mask==(1u<<6));
  assert(player.finished() && player.currentBar()==34);
  assert(std::all_of(crossing.end()-128,crossing.end(),[](int16_t value){return value==0;}));
  std::puts("PASS: Ant-Man m17–34, 208 attacks, ties, breath, staccato, crescendo, nine timbres and exact 117-second cutoff.");
}
