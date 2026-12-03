#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <vector>
#include "../reed_bridge/ReedLayout.h"
#include "../reed_bridge/SongPlayer.h"

using namespace beatblocks::song;

struct Board {
  Game game{};
  uint32_t now=0;
  uint16_t mask=0;
  void advance(uint32_t ms,bool contact=true){
    for(uint32_t i=0;i<ms;++i){
      game.tick(++now,mask);
      if(contact && now%200==0)heartbeat();
    }
  }
  void heartbeat(bool watched=true,bool postDeadline=true){
    game.command(game.rev,true,watched,now,game.seq,game.decision,postDeadline);
  }
  void start(uint32_t seed=19,uint8_t tempo=96){
    game.resetStream(seed);game.bpm=tempo;
    advance(51);
    game.command(1,true,true,now,game.seq,Result::None,false);
    assert(game.phase==Phase::Count && game.led(now)==1 && !game.musicPlaying);
    assert(game.target!=mask);
    assert(game.led(now+2625)==8);
    advance(countMs);
    assert(game.phase==Phase::Play && game.musicPlaying && game.round==1);
  }
  void match(){
    mask=game.target;
    advance(dwellMs+1);heartbeat();
  }
  void timeout(){
    mask=0;
    advance(game.due-now);heartbeat();
  }
};

int main(){
  ReedLayout layout;
  assert(layout.set("012b456789a3cde-"));
  const uint16_t usable=layout.physical(UINT16_MAX)&~bottomSix;
  assert(!(usable&0x8000));
  Board b;b.game.setLayout(usable);b.mask=0x0103;b.start();
  uint16_t previous=0;
  bool three=false,four=false;
  for(unsigned i=0;i<100;++i){
    const auto target=b.game.target;
    assert(playablePattern(target) && !(target&~usable) && target!=previous);
    three|=__builtin_popcount(target)==3;four|=__builtin_popcount(target)==4;
    previous=target;
    b.mask=target|bottomSix; // Bottom slot 6 cannot add an extra block.
    b.advance(51);b.heartbeat();
    assert(b.game.hits==i+1 && b.game.lives==3 && b.game.round==i+2);
    assert(b.game.musicPlaying);
    const auto seq=b.game.seq;
    b.heartbeat();assert(b.game.seq==seq);
  }
  assert(three && four);
  b.game.audioProgress(0,71,true);assert(b.game.phase==Phase::Play);
  b.game.audioProgress(1,71,true);assert(b.game.phase==Phase::Play && !b.game.musicPlaying);
  b.game.command(2,false,false,b.now,b.game.seq,Result::None,false);
  assert(!b.game.active() && !b.game.musicPlaying && !b.game.target);

  Board other;other.start(91);
  Board first;first.start(19);assert(other.game.target!=first.game.target);
  Board clock;clock.start(19,50);
  assert(clock.game.windowMs==9600);
  for(unsigned j=0;j<8;++j)assert(clock.game.led(clock.now+1200*j)==j+1);
  clock.game.bpm=170;
  assert(clock.game.windowMs==9600);clock.match();assert(clock.game.windowMs==2816);
  for(unsigned j=0;j<8;++j)assert(clock.game.led(clock.now+352*j)==j+1);

  Board bad;bad.start();
  bad.mask=bad.game.target&255;bad.advance(500);assert(!bad.game.hits && bad.game.lives==3);
  bad.mask=bad.game.target|0x7fff;bad.advance(500);assert(!bad.game.hits && bad.game.lives==3);
  bad.mask=bad.game.target;bad.advance(35);bad.mask=0;bad.advance(100);
  assert(!bad.game.hits && bad.game.lives==3);
  for(unsigned life=3;life;--life){
    bad.timeout();assert(bad.game.lives==life-1 && bad.game.last==Result::Miss);
    assert(bad.game.musicPlaying==(life>1) && bad.game.ownsTransport());
  }
  assert(bad.game.phase==Phase::Lost && !bad.game.led(bad.now));
  assert(bad.game.missMissing==bad.game.target && bad.game.missExtra==0);
  // The old target and the debounced reeds at LED 8 describe the lost heart,
  // even when the player moves blocks between the deadline and the server ack.
  Board detail;detail.start();
  const uint16_t missed=detail.game.target & -detail.game.target;
  const uint16_t available=~(detail.game.target|bottomSix);
  const uint16_t extra=available & -available;
  detail.mask=(detail.game.target & ~missed)|extra|bottomSix;
  detail.advance(detail.game.due-detail.now-1200);
  detail.heartbeat();
  detail.advance(1200,false);
  assert(detail.game.decision==Result::Miss);
  detail.mask=detail.game.target;detail.advance(100,false);
  detail.heartbeat();
  assert(detail.game.lives==2 && detail.game.missMissing==missed && detail.game.missExtra==extra);
  detail.match();
  assert(detail.game.last==Result::Ok && !detail.game.missMissing && !detail.game.missExtra);
  detail.timeout();
  detail.game.command(2,false,false,detail.now,detail.game.seq,Result::None,false);
  assert(!detail.game.missMissing && !detail.game.missExtra);
  const auto frozen=bad.game.seq;bad.advance(20000);assert(bad.game.seq==frozen);
  const auto musicFrozen=bad.game.musicSeq;
  const auto finalBar=bad.game.bar;
  bad.game.audioProgress(1,finalBar+1,false);bad.game.audioProgress(1,71,true);
  bad.heartbeat();bad.advance(5000);
  assert(bad.game.phase==Phase::Lost && !bad.game.musicPlaying && bad.game.ownsTransport());
  assert(bad.game.bar==finalBar && bad.game.musicSeq==musicFrozen && bad.game.seq==frozen);
  bad.game.command(2,false,true,bad.now,frozen,Result::None,false);
  assert(!bad.game.active() && !bad.game.ownsTransport());

  Board off;off.start();const auto target=off.game.target,round=off.game.round;
  off.advance(off.game.due-off.now-1);off.advance(1,false);
  assert(off.game.decision==Result::Miss && off.game.lives==3);
  off.heartbeat(true,false);assert(off.game.lives==3);
  const auto seq=off.game.seq;
  off.advance(contactTimeoutMs+1,false);
  assert(off.game.phase==Phase::Paused && off.game.musicPlaying && off.game.decision==Result::None);
  off.game.command(1,true,true,off.now,seq,Result::Miss,true);
  assert(off.game.phase==Phase::Paused);
  off.heartbeat();assert(off.game.phase==Phase::Play && off.game.target==target && off.game.round==round);
  assert(off.game.due==off.now+off.game.windowMs && off.game.lives==3);
  off.mask=target;off.advance(51,false);off.heartbeat(true,false);
  assert(off.game.hits==1 && off.game.round==round+1);
  off.heartbeat(false);assert(off.game.phase==Phase::Paused && off.game.musicPlaying);
  off.game.audioProgress(1,71,true);assert(off.game.phase==Phase::Paused && !off.game.musicPlaying);
  off.advance(off.game.ends-off.now,false);
  assert(off.game.phase==Phase::Won && off.game.ownsTransport());

  // Start close to millis() rollover and run through wrap. Count-in, sweeps,
  // pauses, duplicate starts and pending matches must share one deadline.
  Board limit;limit.now=UINT32_MAX-10000;
  limit.start();
  const uint32_t end=limit.game.ends;
  assert(end-limit.now==runLimitMs-countMs);
  limit.match();limit.heartbeat(false);
  limit.advance(end-limit.now-1000,false);
  assert(limit.game.phase==Phase::Paused && limit.game.musicPlaying);
  limit.heartbeat();limit.advance(999);
  assert(limit.game.phase==Phase::Play && limit.game.musicPlaying && limit.game.ends==end);
  const auto savedHits=limit.game.hits;
  limit.advance(1,false);
  assert(limit.game.phase==Phase::Won && !limit.game.musicPlaying && !limit.game.led(limit.now));
  limit.game.audioProgress(limit.game.rev,71,true);limit.heartbeat();
  assert(limit.game.hits==savedHits && limit.game.ownsTransport());
  limit.game.command(2,true,true,limit.now,limit.game.seq,Result::None,false);
  assert(limit.game.phase==Phase::Count && limit.game.ends==limit.now+runLimitMs);
  Board late;late.start();
  late.game.command(1,true,true,late.game.ends,late.game.seq,Result::Ok,true);
  assert(late.game.phase==Phase::Won && !late.game.musicPlaying && late.game.hits==0);

  // Check the rendered pitches using moving windows over actual transposed piano samples.
  bool checkedPitch=false,checkedReleasePickup=false;
  SongPlayer player;
  for(unsigned i=0;i<cueCount;++i){
    const auto cue=cueAt(i);
    player.setPhrase(i);
    std::vector<int16_t> audio(KICK_SAMPLE_RATE*measureMs/1000);
    unsigned expected=0,total=0;
    for(auto n:cue.notes)expected+=n!=0;
    for(size_t first=0;first<audio.size();first+=128)
      total+=player.render(audio.data()+first,std::min<size_t>(128,audio.size()-first));
    assert(expected==total);
    if(expected && cue.slot==0)checkedReleasePickup=true;
    const size_t tickFrames=audio.size()/12;
    for(size_t n=0;!checkedPitch && n<12;++n){
      if(!cue.notes[n])continue;
      const double hz=440*std::exp2((int(cue.notes[n])-69)/12.0);
      const int period=static_cast<int>(std::round(KICK_SAMPLE_RATE/hz));
      const size_t start=n*tickFrames+900;
      double correlated=0,energy=0;
      for(size_t j=start;j<start+2048;++j){
        correlated+=double(audio[j])*audio[j+period];
        energy+=double(audio[j])*audio[j];
      }
      assert(energy>1000000 && correlated/energy>0.80);
      checkedPitch=true;
    }
  }
  assert(checkedPitch && checkedReleasePickup);
  // The held G# in measure 55 carries its piano resonance without another onset.
  uint16_t tie=0;while(cueAt(tie).bar!=55)++tie;
  std::vector<int16_t> measure(KICK_SAMPLE_RATE*measureMs/1000);
  player.setPhrase(tie-1);player.render(measure.data(),measure.size());
  player.setPhrase(tie);assert(player.render(measure.data(),measure.size())==0);
  int peak=0;
  for(size_t j=measure.size()-3000;j<measure.size();++j)peak=std::max(peak,std::abs(int(measure[j])));
  assert(peak>300);
  // Missing 54 clears the previous voice. Earning 55 must still produce the
  // printed G# sustain, with no new hammer attack or onset in the diagnostics.
  for(uint16_t index=tie-1;index<=tie+1;++index){
    player.setPhrase(-1);
    player.setPhrase(index);
    assert(player.render(measure.data(),2048)==0);
    assert(measure[0]==0);
    const int period=index==tie-1 ? 100 : 106; // A4 on 54, G#4 on 55 and 56.
    double energy=0,correlated=0;
    for(size_t j=256;j<1700;++j){
      energy+=double(measure[j])*measure[j];
      correlated+=double(measure[j])*measure[j+period];
    }
    assert(energy>1000000 && correlated/energy>0.90);
  }
  player.setPhrase(-1);
  int16_t silent[128];assert(player.render(silent,128)==0);
  for(auto x:silent)assert(x==0);
  // Drive the actual audio task's sample-clock entry point from first onset
  // through both written endings and through the natural final release.
  player.beginScore();
  unsigned actual=0,expected=0;
  for(uint16_t i=0;i<cueCount;++i){
    assert(!player.finished() && player.currentBar()==cueAt(i).bar);
    for(uint8_t pitch:cueAt(i).notes)expected+=pitch!=0;
    actual+=player.renderScore(measure.data(),measure.size());
  }
  assert(actual==expected && !player.finished() && player.currentBar()==71);
  player.renderScore(measure.data(),KICK_SAMPLE_RATE/5);
  assert(player.finished());
  assert(!player.renderScore(measure.data(),measure.size()));
  for(auto x:measure)assert(x==0);
  std::puts("PASS: calibrated random patterns, 8-step round clocks, early matches, 3 timeouts, viewer proof, uninterrupted single score and natural end.");
}
