#include <algorithm>
#include <cassert>
#include <cstdio>
#include <vector>
#include "../reed_bridge/SongFeedback.h"
#include "../reed_bridge/SongPlayer.h"

using namespace beatblocks::song;

int main(){
  Game game;
  uint32_t now=0;
  uint16_t physical=UINT16_MAX;
  auto wait=[&](unsigned ms){
    for(unsigned i=0;i<ms;++i){
      game.tick(++now,physical);
      if(now%400==0)game.command(game.rev,true,true,now,game.seq,Result::None,false);
    }
  };
  // The board begins with magnets still debouncing, including future targets.
  wait(5);
  game.command(1,true,true,now,game.seq,Result::None,false);
  wait(70);assert(game.phase==Phase::Count && game.placementTicks==0 && !game.matchedPatterns);
  const uint16_t target=game.target,first=target & -target;
  const uint16_t others=~(target|bottomSix),wrong=others & -others;
  physical=0;wait(55);
  physical=first;wait(15);physical=0;wait(60);
  assert(game.placementTicks==0); // contact bounce
  physical=wrong;wait(55);assert(game.placementTicks==0);
  physical|=first;wait(55);assert(game.placementTicks==1);
  wait(80);assert(game.placementTicks==1);
  physical=target|wrong;wait(55);
  const uint16_t count=__builtin_popcount(target);
  assert(game.placementTicks==count && !game.matchedPatterns);
  physical=target;wait(55);
  assert(game.placementTicks==count && !game.matchedPatterns);
  wait(game.due-now);
  assert(game.phase==Phase::Play && game.decision==Result::Ok);
  assert(game.matchedPatterns==1 && game.hits==0); // local before any room acknowledgement
  wait(200);assert(game.placementTicks==count && game.matchedPatterns==1);
  game.pause();wait(5);
  game.command(game.rev,true,true,now,game.seq,Result::None,false);
  wait(2);
  assert(game.matchedPatterns==1 && game.placementTicks==count);
  game.command(game.rev,true,true,now,game.seq,game.decision,true);
  wait(70);
  assert(game.round==2 && game.placementTicks==count); // a new target doesn't strike held pads
  const uint16_t missing=game.target & ~physical;
  physical=game.target;wait(55);
  assert(game.placementTicks==count+__builtin_popcount(missing) && game.matchedPatterns==2);
  game.command(2,false,true,now,game.seq,Result::None,false);
  physical=0;wait(60);physical=target;wait(60);
  assert(!game.placementTicks && !game.matchedPatterns);

  SongFeedback taps;
  taps.queue(3,false);
  std::vector<int16_t> pcm(KICK_SAMPLE_RATE/4);
  const auto played=taps.mix(pcm.data(),pcm.size(),UINT32_MAX);
  assert(played.ticks==3 && !played.accents);
  assert(*std::max_element(pcm.begin(),pcm.end())>100);
  for(auto value:pcm)assert(value<5400 && value> -5400);
  assert(pcm.back()==0);

  for(const auto track:{goldenHourTrack,jasmineFlowerTrack,rockDrumTrack}){
    SongPlayer player;
    player.beginScore(track);
    std::vector<int16_t> lead(128),mixed(128);
    SongFeedback effects;
    const uint32_t beat=track==rockDrumTrack ? 32248 :
                        KICK_SAMPLE_RATE*(track==goldenHourTrack ? 3 : 2)/2;
    assert(player.framesToBeat()==0);
    unsigned accents=0;
    for(uint32_t frame=0;frame<beat+2048;frame+=128){
      if(frame==128)effects.queue(0,true);
      const uint32_t until=player.framesToBeat();
      player.renderScore(lead.data(),lead.size());
      mixed=lead;
      const auto starts=effects.mix(mixed.data(),mixed.size(),until);
      accents+=starts.accents;
      if(frame+128<=beat){assert(!accents && mixed==lead);continue;}
      if(frame<=beat && frame+128>beat){
        const uint32_t offset=beat-frame;
        assert(starts.accents==1 && until==offset);
        for(unsigned i=0;i<offset;++i)assert(mixed[i]==lead[i]);
        // On the beat use the actual Bianzhong recording at 1/8 amplitude.
        for(unsigned i=offset;i<128;++i)
          assert(mixed[i]==std::clamp<int>(lead[i]+BIANZHONG_PCM[i-offset]/8,-32768,32767));
      }
      assert(accents==1);
    }
  }
  std::puts("PASS: fresh local placements, retained pads, count-in, stable full matches, separate quiet ticks and sample-aligned score accents.");
}
