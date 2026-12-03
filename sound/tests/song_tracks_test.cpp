#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <vector>
#include "../reed_bridge/SongPlayer.h"

using namespace beatblocks::song;

int main(){
  Game limited;
  limited.setLayout(0x0103); // Three usable sensors cannot generate distinct patterns.
  limited.command(1,true,true,0,0,Result::None,false,14,jasmineFlowerTrack);
  assert(limited.rev==1 && limited.track==jasmineFlowerTrack && limited.phase==Phase::Ready);
  assert(!limited.bar && !limited.round && !limited.ends && !limited.musicPlaying);
  limited.command(1,true,true,100,limited.seq,Result::None,false,14,goldenHourTrack);
  limited.command(2,false,true,200,limited.seq,Result::None,false,14,goldenHourTrack);
  assert(limited.track==jasmineFlowerTrack && limited.phase==Phase::Ready);
  limited.setLayout(0x0303);
  limited.command(3,true,true,300,limited.seq,Result::None,false);
  assert(limited.track==jasmineFlowerTrack && limited.phase==Phase::Count && limited.bar==1);

  Game game;
  assert(game.track==goldenHourTrack && game.bar==0);
  game.command(1,true,true,0,0,Result::None,false,14,jasmineFlowerTrack);
  assert(game.track==jasmineFlowerTrack && game.bar==1 && game.ends==120000);
  game.command(1,true,true,2000,game.seq,Result::None,false);
  game.tick(countMs,0);
  assert(game.phase==Phase::Play && game.musicPlaying);
  const auto ends=game.ends;
  game.command(1,true,true,3100,game.seq,Result::None,false,12,goldenHourTrack);
  assert(game.instrument==12 && game.track==jasmineFlowerTrack && game.ends==ends);

  // Run the real note-on scheduler for the 117 seconds of sounding time in a
  // surviving game. Check every written sixteenth, both sides of the 64s wrap,
  // an instrument change and the exact monotonic end time including count-in.
  SongPlayer player;
  player.setInstrument(14);player.beginScore(game.track);
  const size_t framesPerTick=KICK_SAMPLE_RATE/4;
  std::vector<int16_t> audio(framesPerTick);
  unsigned attacks=0;
  for(unsigned tick=0;tick<(runLimitMs-countMs)/250;++tick){
    const unsigned measure=(tick/16)%16,step=tick%16;
    assert(player.currentBar()==measure+1);
    if(tick==63)player.setInstrument(12);
    const auto pitch=jasmine::notes[measure][step];
    const unsigned started=player.renderScore(audio.data(),audio.size());
    assert(started==unsigned(pitch!=0));attacks+=started;
    if(pitch){
      const auto peak=*std::max_element(audio.begin(),audio.end());
      assert(peak>100);
    }
    if(tick==0){
      // First attack must use the selected dizi at the score's opening pitch.
      const auto patch=melodyInstruments[14];const auto sample=beatblocks::sampleFor(14);
      const uint32_t delta=uint32_t(65536*std::exp2((int(pitch)-patch.rootMidi)/12.)+.5);
      for(size_t j=0;j<32;++j){
        const auto pos=j*delta/65536;
        const int a=sample.data[pos],b=sample.data[pos+1];
        assert(audio[j]==a+(b-a)*int(((j*delta)>>8)&255)/256);
      }
    }
    game.audioProgress(game.rev,player.currentBar(),player.finished());
    const uint32_t now=countMs+250*(tick+1);
    // The physical player completes patterns throughout this run.
    const uint16_t target=game.target;
    game.tick(now-100,target);game.tick(now-49,target);
    game.command(game.rev,true,true,now-48,game.seq,game.decision,true);
    game.tick(now,0);
    assert(game.musicPlaying==(now<ends));
    assert(!player.finished());
  }
  assert(game.phase==Phase::Won && attacks>50 && game.bar==14);
  game.command(2,false,false,ends+100,game.seq,Result::None,false,6,goldenHourTrack);
  assert(game.phase==Phase::Ready && game.track==jasmineFlowerTrack && game.bar==0);
  game.command(3,true,true,ends+200,game.seq,Result::None,false);
  assert(game.phase==Phase::Count && game.track==jasmineFlowerTrack && game.bar==1);
  game.command(4,true,true,ends+300,game.seq,Result::None,false,6,goldenHourTrack);
  assert(game.track==goldenHourTrack && game.bar==36);
  game.command(3,true,true,ends+400,game.seq,Result::None,false,14,jasmineFlowerTrack);
  assert(game.track==goldenHourTrack && game.instrument==6);
  player.beginScore(game.track);assert(player.currentBar()==36);
  std::puts("PASS: two tracks, sixteen 4/4 bars at 60 BPM, every score onset, 64s repeat, instrument changes and 120s game cutoff.");
}
