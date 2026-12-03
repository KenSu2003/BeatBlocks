#include <cassert>
#include <cstdlib>
#include <cstdio>
#include <vector>
#include "../reed_bridge/SoundBank.h"
#include "../reed_bridge/SampleMixer.h"

int main() {
  using namespace beatblocks;
  SoundSetState state;
  assert(state.active.top == 0 && state.active.bottom == 1);
  assert(state.queueCommand("KIT:wood"));
  assert(!state.queueCommand("KIT:unknown"));
  assert(!state.queueCommand("KIT:woodjunk"));
  assert(!state.atStep(7));
  assert(state.active.top == 0 && state.active.bottom == 1);
  assert(state.atStep(0));
  assert(state.active.top == 4 && state.active.bottom == 5);
  assert(state.active.legacyKit()==2);
  assert(state.queueRemote(6,9,1));
  assert(!state.queueRemote(0,1,1));
  assert(!state.atStep(3) && state.revision==0);
  assert(state.atStep(0) && state.revision==1 && state.active.top==6 && state.active.bottom==9);
  assert(!state.queueRemote(2,3,1));
  assert(!state.queueRemote(2,16,2));
  assert(!state.queueRemote(16,3,2));
  assert(state.queueRemote(3,7,2));
  assert(state.queueCommand("KIT:percussion"));
  assert(!state.queueRemote(3,7,2));
  assert(state.atStep(0) && state.revision==2 && state.active.top==2 && state.active.bottom==3);
  assert(!state.queueRemote(3,7,2));
  assert(state.queueRemote(10,10,3));
  state.newStream();
  assert(!state.atStep(0) && state.revision==0 && state.active.top==2 && state.active.bottom==3);
  assert(state.queueRemote(10,10,1));
  assert(state.atStep(0) && state.active.top==10 && state.active.bottom==10);
  assert(state.queueCommand("SOUNDS:0,10"));
  assert(!state.queueCommand("SOUNDS:16,2"));
  assert(!state.queueCommand("SOUNDS:8,16"));
  assert(!state.queueCommand("SOUNDS:0,1junk"));
  assert(!state.queueCommand("SOUNDS:0,"));
  assert(!state.queueCommand("SOUNDS:,3"));
  assert(!state.queueCommand("SOUNDS:-1,3"));
  assert(!state.queueCommand("SOUNDS:9999999999999999999999,3"));
  assert(!state.atStep(4) && state.atStep(0));
  assert(state.active.top==0 && state.active.bottom==10 && state.revision==1);
  assert(state.queueRemote(11,15,2) && state.atStep(0));
  assert(state.active.top==11 && state.active.bottom==15);
  const int16_t* expected[]={KICK_PCM,SNARE_PCM,TOM_PCM,CLAP_PCM,WOODBLOCK_PCM,CLAVES_PCM,
                             PIANO_PCM,BASS_PCM,GUITAR_PCM,SHAKER_PCM,BELL_PCM,
                             GUZHENG_PCM,PIPA_PCM,ERHU_PCM,DIZI_PCM,BIANZHONG_PCM};
  for(uint8_t i=0;i<sizeof(expected)/sizeof(expected[0]);++i) assert(sampleFor(i).data==expected[i] && sampleFor(i).length>0);
  assert(sampleFor(255).length==0);
  assert((SoundPair{2,4}.legacyKit()==1));
  assert((SoundPair{10,5}.legacyKit()==2));
  assert((SoundPair{9,10}.legacyKit()==0));

  // A single original drum must render every sample exactly, without gain changes.
  for (int row=0; row<2; ++row) {
    SampleMixer mixer;
    Sample sample=sampleFor(row);
    assert(mixer.trigger(sample));
    std::vector<int16_t> output(sample.length+1);
    mixer.render(output.data(),output.size());
    for (size_t i=0;i<sample.length;++i) assert(output[i] == sample.data[i]);
    assert(output.back()==0);
  }
  SampleMixer percussion;
  std::vector<int16_t> hat(2500);percussion.triggerHat();percussion.render(hat.data(),hat.size());
  int energy=0;for(int i=0;i<2205;i++)energy+=std::abs(hat[i]);
  assert(energy>10000);for(size_t i=2205;i<hat.size();i++)assert(hat[i]==0);

  // A second hit starts while the preceding sample's tail continues.
  const int16_t a[]={1000,2000,3000,4000}, b[]={100,200};
  SampleMixer overlap;int16_t output[4];
  assert(overlap.trigger({a,4}));overlap.render(output,2);
  assert(output[0]==1000 && output[1]==2000);
  assert(overlap.trigger({b,2}));overlap.render(output,4);
  assert(output[0]==3100 && output[1]==4200 && output[2]==0);
  const int16_t loud[]={30000,-30000};SampleMixer bounded;
  assert(bounded.trigger({loud,2}));assert(bounded.trigger({loud,2}));
  bounded.render(output,2);assert(output[0]==32767 && output[1]==-32768);

  // Both rows on every step at the fastest tempo: no voice exhaustion / dropped triggers.
  SampleMixer dense;std::vector<int16_t> step(44100*30/170);
  Sample longest=sampleFor(0);
  for(uint8_t i=1;i<kInstrumentCount;++i)if(sampleFor(i).length>longest.length)longest=sampleFor(i);
  for (int i=0;i<80;++i) {
    assert(dense.trigger(longest));
    assert(dense.trigger(longest));
    dense.render(step.data(),step.size());
  }
  std::puts("PASS: kit commands, loop boundary, exact drums, overlapping tails, clipping, dense 170 BPM.");
}
