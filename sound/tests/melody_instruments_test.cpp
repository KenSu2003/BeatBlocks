#include <algorithm>
#include <array>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <vector>
#include "../reed_bridge/SongPlayer.h"

using namespace beatblocks::song;
constexpr uint8_t ids[]={6,7,8,10,11,12,13,14,15};

static double pitchEnergy(const int16_t* audio,size_t count,double hz){
  double real=0,imag=0;
  for(size_t i=0;i<count;++i){
    const double phase=2*3.14159265358979323846*hz*i/KICK_SAMPLE_RATE;
    real+=audio[i]*std::cos(phase);imag+=audio[i]*std::sin(phase);
  }
  return real*real+imag*imag;
}

int main(){
  Game game;
  assert(game.instrument==pianoId);
  for(unsigned id=0;id<256;++id)
    assert(isMelodyInstrument(id)==(std::find(std::begin(ids),std::end(ids),id)!=std::end(ids)));
  game.command(0,false,false,0,0,Result::None,false,14);
  assert(game.phase==Phase::Ready && game.instrument==14 && game.seq==0 && game.musicSeq==1);
  game.command(1,true,true,100,0,Result::None,false,14);
  const auto deadline=game.ends,countEnd=game.due,countSeq=game.seq;
  game.command(1,true,true,110,game.seq,Result::None,false,8);
  assert(game.instrument==8 && game.ends==deadline && game.due==countEnd && game.seq==countSeq);
  game.command(1,true,true,2000,game.seq,Result::None,false);
  game.tick(3100,0);
  assert(game.phase==Phase::Play && game.musicPlaying);
  const auto sweepEnd=game.due,playSeq=game.seq,musicSeq=game.musicSeq;
  game.command(1,true,true,3200,game.seq,Result::None,false,11);
  assert(game.instrument==11 && game.musicSeq==musicSeq+1 && game.seq==playSeq &&
         game.ends==deadline && game.due==sweepEnd && game.musicPlaying);
  game.command(0,false,false,3250,0,Result::None,false,7);
  game.command(1,true,true,3300,game.seq,Result::None,false,9);
  game.command(1,true,true,3350,game.seq,Result::None,false,11);
  assert(game.instrument==11 && game.musicSeq==musicSeq+1);

  constexpr size_t tick=KICK_SAMPLE_RATE*measureMs/12000;
  std::vector<int16_t> held(tick*2);
  std::array<std::array<int16_t,256>,9> attacks{};
  unsigned index=0;
  for(auto id:ids){
    const auto patch=melodyInstruments[id];
    const auto src=beatblocks::sampleFor(id);
    assert(src.data && patch.loopStart+unsigned(patch.loopLength)<src.length);
    SongPlayer player;
    player.setInstrument(id);player.beginScore();
    assert(player.renderScore(attacks[index].data(),attacks[index].size())==1);
    // The first score note is E6. Compare the native catalog attack with the
    // transposed audio before the first envelope decrement at sample 32.
    const auto inc=uint32_t(65536*std::exp2((88.-patch.rootMidi)/12.)+.5);
    for(unsigned j=0;j<32;++j){
      const auto position=j*inc,pos=position/65536;
      const int a=src.data[pos],b=src.data[pos+1];
      assert(attacks[index][j]==a+(b-a)*int((position>>8)&255)/256);
    }
    for(unsigned earlier=0;earlier<index;++earlier)assert(attacks[earlier]!=attacks[index]);
    ++index;
    // Written bar 48 opens on a sustained E5. Its pitch must stay E5 on each
    // instrument, including after its source attack reaches the sustain loop.
    player.setPhrase(12);
    assert(cueAt(12).bar==48 && cueAt(12).notes[0]==76);
    assert(player.render(held.data(),held.size())==1);
    const auto frequency=440*std::exp2((76.-69)/12.);
    const auto power=pitchEnergy(held.data()+12000,8000,frequency);
    assert(power>1e10);
    assert(power>8*pitchEnergy(held.data()+12000,8000,frequency*std::exp2(1./12)));
    assert(power>8*pitchEnergy(held.data()+12000,8000,frequency*std::exp2(-1./12)));
  }
  // Change from piano to dizi inside a sustained key. The existing note
  // crosses over audibly and the next attack keeps its original sample index.
  SongPlayer moving,unchanged;
  moving.setPhrase(12);unchanged.setPhrase(12);
  std::vector<int16_t> first(9000),other(9000);
  assert(moving.render(first.data(),first.size())==1 && unchanged.render(other.data(),other.size())==1);
  assert(first==other);
  moving.setInstrument(14);moving.setInstrument(9); // Reject the non-melodic shaker.
  assert(moving.render(first.data(),first.size())==0 && unchanged.render(other.data(),other.size())==0);
  assert(!std::equal(first.begin()+2000,first.end(),other.begin()+2000));
  const size_t beforeAttack=6*tick-2*first.size();
  std::vector<int16_t> later(beforeAttack);
  assert(moving.render(later.data(),later.size())==0);
  assert(moving.currentBar()==48 && moving.render(later.data(),1)==1);
  std::puts("PASS: nine original instrument attacks, native pitch, distinct timbres, live sustained switch and unchanged game/score clocks.");
}
