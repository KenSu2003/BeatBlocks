#include <algorithm>
#include <cassert>
#include <cstdio>
#include <vector>
#include "../reed_bridge/SampleMixer.h"
#include "../reed_bridge/SongPlayer.h"

using beatblocks::song::SongPlayer;

int main() {
  // Literal transcription in eighths. Each group of four written bars is repeated.
  constexpr const char* hats[]={"........","x...x...","xx..xx..","xxx.xxx.","xxxxxxxx"};
  constexpr uint8_t written[]={
    1,2,3,4,1,2,3,4, 5,6,7,8,5,6,7,8, 9,10,11,12,9,10,11,12,
    13,14,15,16,13,14,15,16, 17,18,19,20,17,18,19,20
  };
  // Forty 4/4 bars fit the 117 seconds between count-in and the game deadline.
  // At 44.1 kHz a written eighth rounds from 16,124.0625 frames to 16,124.
  constexpr unsigned offsets[]={0,16124,32248,48372,64496,80620,96744,112868,128992};
  static_assert(117*KICK_SAMPLE_RATE-40*offsets[8]==20,"Score must finish by the game deadline");
  constexpr char drums[]="KKS.KKS.";
  std::vector<int32_t> base(offsets[8]);
  for(unsigned step=0;step<8;++step) {
    if(drums[step]=='.')continue;
    const auto data=drums[step]=='K' ? KICK_PCM : SNARE_PCM;
    const auto length=drums[step]=='K' ? KICK_NUM_SAMPLES : SNARE_NUM_SAMPLES;
    for(size_t i=0;i<length;++i)base[offsets[step]+i]+=data[i];
  }
  SongPlayer player;
  player.setInstrument(14);
  player.beginScore(2);  // Rock drum track on the wire.
  beatblocks::SampleMixer isolatedHat;
  std::vector<int16_t> actual(offsets[1]),hat(actual.size());
  unsigned total=0,hatCount=0;
  int peak=0;
  for(unsigned bar=0;bar<sizeof(written);++bar){
    assert(player.currentBar()==written[bar] && !player.finished());
    for(unsigned step=0;step<8;++step){
      if(bar==15 && step==5)player.setInstrument(11);
      const bool hasHat=hats[bar/8][step]=='x';
      if(hasHat){isolatedHat.triggerHat();++hatCount;}
      const unsigned frames=offsets[step+1]-offsets[step];
      isolatedHat.render(hat.data(),frames);
      assert(player.framesToBeat()==(step%2 ? 16124u : 0u));
      uint32_t mask=UINT32_MAX;
      const unsigned started=player.renderScore(actual.data(),frames,&mask);
      assert(started==unsigned(drums[step]!='.')+unsigned(hasHat));
      assert(mask==((drums[step]=='K' ? 1u : drums[step]=='S' ? 2u : 0u) | (hasHat ? 1u<<16 : 0u)));
      total+=started;
      for(unsigned i=0;i<frames;++i){
        // Compare the complete I²S source waveform, including overlapping kick
        // tails, hats over kicks and snares, hat-only strokes and written rests.
        assert(actual[i]==(base[offsets[step]+i]+hat[i])/2);
        peak=std::max(peak,std::abs(int(actual[i])));
      }
    }
  }
  assert(total==400 && hatCount==160 && peak>14000 && peak<24000);
  assert(player.finished() && player.currentBar()==20 && player.framesToBeat()==UINT32_MAX);
  uint32_t mask=UINT32_MAX;
  assert(player.renderScore(actual.data(),128,&mask)==0 && mask==0);
  assert(std::all_of(actual.begin(),actual.begin()+128,[](int16_t pcm){return pcm==0;}));
  // A call spanning a barline can contain different instruments on both sides.
  // On the last bar of system 4, the last snare has a hat, then system 5
  // starts on kick and hat. Check the offset and union across this transition.
  player.beginScore(2);
  player.setPhrase(31);
  std::vector<int16_t> barBuffer(offsets[8]);
  assert(player.renderScore(barBuffer.data(),offsets[6]-4,&mask)==10);
  assert(player.framesToBeat()==4);
  assert(player.renderScore(barBuffer.data(),offsets[8]-offsets[6]+5,&mask)==4);
  assert(mask==((1u<<16)|3u) && player.currentBar()==17 && player.framesToBeat()==32247);
  for(uint8_t track:{beatblocks::song::goldenHourTrack,beatblocks::song::jasmineFlowerTrack}){
    player.beginScore(track);
    assert(player.renderScore(actual.data(),128,&mask)==1 && mask==(1u<<11));
    assert(!player.renderScore(actual.data(),128,&mask) && mask==0);
  }
  std::printf("PASS: all 40 rock drum bars, %u attacks, 117-second cutoff, written repeats, peak %d/32768.\n",total,peak);
}
