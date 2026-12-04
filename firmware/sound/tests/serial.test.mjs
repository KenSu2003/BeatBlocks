import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const source=readFileSync(new URL('../recorder/recorder.ino',import.meta.url),'utf8');
function functionSource(name){
 const start=source.indexOf('static void '+name+'(')>=0?source.indexOf('static void '+name+'('):source.indexOf('void '+name+'(');
 if(start<0)return '';
 let cursor=source.indexOf('{',start),depth=1;
 for(cursor++;depth;cursor++){if(source[cursor]==='{')depth++;if(source[cursor]==='}')depth--;}
 return source.slice(start,cursor);
}
function run(body){
 const dir=mkdtempSync(join(tmpdir(),'beatblocks-serial-'));
 try{
  const cpp=join(dir,'test.cpp'),binary=join(dir,'test');writeFileSync(cpp,body);
  const built=spawnSync('c++',['-std=c++17','-I',fileURLToPath(new URL('./stubs/',import.meta.url)),'-I',fileURLToPath(new URL('../recorder/',import.meta.url)),cpp,'-o',binary],{encoding:'utf8'});
  assert.equal(built.status,0,built.stderr);
  const result=spawnSync(binary,[],{encoding:'utf8'});assert.equal(result.status,0,result.stderr||result.stdout);
 }finally{rmSync(dir,{recursive:true,force:true});}
}
test('actual serial framing discards the complete overlong or NUL-containing line',()=>{
 const globals=source.slice(source.indexOf('static char lineBuf'),source.indexOf('static int readBpmFromPot'));
 run(`#include <string>\n#include <vector>\n#include <cassert>\n#include <cstdio>\nusing namespace std;
 struct SerialFake { string input;size_t at=0;int available(){return at<input.size();}int read(){return input[at++];}void println(const char*){} } Serial;
 vector<string> commands;void handleLine(char* line){commands.emplace_back(line);}void serialLog(const char*){}
 ${globals}\n${functionSource('pollSerial')}
 int main(){
  Serial.input=string(sizeof(lineBuf),'x')+"KIT:wood\\n";pollSerial();assert(commands.empty());
  Serial.input=string("KIT:wood\\0junk\\n",14);Serial.at=0;pollSerial();assert(commands.empty());
  Serial.input="KIT:drums\\n";Serial.at=0;pollSerial();assert(commands.size()==1&&commands[0]=="KIT:drums");
 }
 `);
});
test('physical steps queue the confirmed instruments for each hit and switch partner hats at loop start',()=>{
 run(`#include "PerformanceCapture.h"\n#include <cassert>\n#include <cstdarg>\n#include <cstdio>\n#include <string>
 struct SerialFake{int free=0;std::string output;int availableForWrite(){return free;}void printf(const char* format,...){char text[128];va_list a;va_start(a,format);vsnprintf(text,sizeof(text),format,a);va_end(a);output+=text;}}Serial;
 beatblocks::SoundPair playingSounds;bool kitReportPending=false;
 constexpr int kNumSteps=8;int8_t uiKick[8]{1,1,1,1,1,1,1,1},uiSnare[8]{1,1,1,1,1,1,1,1},reedKick[8]{},reedSnare[8]{};bool audioReady=true;void* hitQueue=&audioReady;int column=-1,lap=0;unsigned hats=0;
 ${source.match(/struct AudioHit \{[^}]*\};/)[0]}
 void xQueueOverwrite(void*,const AudioHit* h){
    assert(h->top && h->bottom && h->sounds.top==(lap==0?4:6) && h->sounds.bottom==(lap==0?5:10));
    if(h->hat)hats|=1u<<column;
 }
 uint32_t millis(){return 100+(lap*8+column)*312;}
 uint8_t playingHat=0;
 namespace roomlink{
 roomlink::Capture capture;uint8_t received=0x81;
 beatblocks::SoundPair step(uint8_t led,uint8_t bpm,uint8_t hits,uint32_t litAt,bool& changed){
   assert(led==column && bpm==96 && litAt==millis());
   changed=capture.tick(litAt,led,bpm,hits);return capture.sounds.active;
 }
 uint8_t hatAtLoopStart(){return received;}}
 void setPlayhead(int i){column=i;if(i==3){roomlink::received=0x18;roomlink::capture.sounds.queueRemote(6,10,1);}}
 void pollSerial(){}void applyPendingIfAny(){}void scanReeds(){}void reportReedsIfChanged(){}bool serviceSong(){return false;}void delay(int){}int currentBpm(){return 96;}int stepDurationMs(int){return 1;}void waitStepMs(int){Serial.free=128;}
 ${functionSource('reportActiveSoundSet')}
 ${functionSource('loop')}
 int main(){roomlink::capture.sounds.queueCommand("KIT:wood");loop();assert(hats==0x81);hats=0;++lap;loop();assert(hats==0x18);assert(Serial.output.find("OK live KIT:wood")!=std::string::npos);assert(Serial.output.find("OK live SOUNDS:6,10")!=std::string::npos);}
 `);
});

test('manual capture retains silent ticks, empty intervals, and all transitions until Stop',()=>{
 run(`#include "PerformanceCapture.h"
 #include <cassert>
 int main(){
  roomlink::Frame store[16],out[16];roomlink::Capture c;c.capacity=16;c.buffer=store;c.reset(true);
  c.sounds.queueRemote(7,9,1);c.tick(399,0,96,0);c.tick(400,2,96,4);c.observe(420,8,0);c.observe(430,0,0);assert(c.count==0);
  c.setRecording(500,true);c.setRecording(510,true);assert(c.take==1 && c.elapsed(530)==30);
  c.tick(550,3,88,0);c.observe(580,4,0);c.observe(581,4,0);c.observe(590,4,16);
  c.sounds.queueRemote(2,10,2);c.tick(650,0,120,6);c.observe(688,0,16);c.observe(700,0,0);c.tick(800,5,120,4);
  c.observe(850,64,0);c.sounds.queueCommand("KIT:wood");c.tick(900,0,110,1);c.observe(920,0,0);c.tick(990,7,110,0);
  c.setRecording(1000,false);c.setRecording(1001,false);c.tick(1020,0,110,0);
  assert(c.take==0 && c.elapsed(1030)==0 && c.copy(out,16)==13);
  for(int i=0;i<13;i++){assert(out[i].seq==i+1 && out[i].take==1 && out[i].end==(i==12));}
  assert(out[0].ms==0 && !out[0].top && !out[0].bottom && out[0].step==2 && !out[0].hits);
  assert(out[0].topSound==7 && out[0].bottomSound==9 && out[1].topSound==7 && out[1].bottomSound==9);
  assert(out[4].topSound==2 && out[4].bottomSound==10 && out[7].topSound==2 && out[7].bottomSound==10);
  assert(out[12].topSound==4 && out[12].bottomSound==5);
  assert(out[1].ms==50 && !out[1].top && out[1].step==3 && !out[1].hits);
  assert(out[2].ms==80 && out[2].top==4 && out[3].bottom==16);
  assert(out[4].step==0 && out[4].hits==6 && out[4].kit==1 && out[4].bpm==120);
  assert(!out[6].top && !out[6].bottom && !out[7].top && out[7].hits==4 && out[7].ms==300);
  assert(out[8].top==64 && out[9].hits==1 && !out[10].top);
  assert(out[11].ms==490 && out[11].step==7 && !out[11].hits);
  assert(out[12].ms==500 && out[12].step==7 && !out[12].hits);
  c.acknowledge(4);c.acknowledge(4);assert(c.copy(out,2)==2 && out[0].seq==5);
  c.acknowledge(13);assert(c.count==0);
 }`);
});

test('manual start and stop preserve occupied slots and stream changes return to idle',()=>{
 run(`#include "PerformanceCapture.h"
 #include <cassert>
 int main(){
  roomlink::Frame store[8],out[8];roomlink::Capture c;c.capacity=8;c.buffer=store;
  c.sounds.queueCommand("KIT:wood");c.tick(1,0,130,0);c.observe(1,4,16);c.tick(2,4,130,6);c.setRecording(3,true);assert(!c.take);
  c.reset(true);c.setRecording(8,true);c.setRecording(12,false);
  c.observe(13,2,4);c.setRecording(15,true);c.setRecording(26,false);
  assert(c.copy(out,8)==4);
  assert(out[0].take==1 && out[0].ms==0 && out[0].top==4 && out[0].bottom==16);
  assert(out[0].step==4 && out[0].bpm==130 && out[0].kit==2 && !out[0].hits && !out[0].end);
  assert(out[1].take==1 && out[1].ms==4 && out[1].top==4 && out[1].bottom==16 && !out[1].hits && out[1].end);
  assert(out[2].take==3 && out[2].ms==0 && out[2].top==2 && out[2].bottom==4);
  assert(out[3].take==3 && out[3].ms==11 && out[3].end);
  c.setRecording(27,true);c.reset(true);c.tick(28,7,120,4);assert(!c.take && !c.count && !c.sequence && c.top==2);
 }`);
});

test('a fresh recorder maps each physical slot to the same GPIO as the bench sketch', () => {
  const bench = readFileSync(new URL('../reed_bridge/reed_bridge.ino', import.meta.url), 'utf8');
  function reedPins(sketch) {
    return [...sketch.matchAll(/k(?:Kick|Snare)ReedPins\[kNumSteps\] = \{([^}]+)\}/g)]
      .flatMap(match => match[1].split(',').map(Number));
  }
  const rawPins = reedPins(source);
  const slotPins = reedPins(bench);
  assert.equal(new Set(rawPins).size, 16);
  assert.equal(new Set(slotPins).size, 16);
  const inputs = slotPins.map(pin => rawPins.indexOf(pin));
  assert.ok(inputs.every(index => index >= 0));
  run(`#include "ReedLayout.h"
    #include <cassert>
    int main() {
      ReedLayout layout;
      const int inputs[] = {${inputs.join(',')}};
      for (int slot = 0; slot < 16; ++slot)
        assert(layout.physical(1u << inputs[slot]) == (1u << slot));
    }`);
});

test('calibrated slots map across rows before sound and telemetry, and reject ambiguous layouts',()=>{
 run(`#include "ReedLayout.h"
 #include <cassert>
 int main(){
  ReedLayout layout;
  assert(layout.set("0123456789abcdef"));
  assert(layout.physical(0x2410)==0x2410);
  assert(layout.set("012b456789a3cde-"));
  assert(layout.physical((1<<1)|(1<<11)|(1<<3)|(1<<15))==((1<<1)|(1<<3)|(1<<11)));
  assert(!layout.set("012b456789a3cdeb"));
  assert(!layout.set("012b456789a3cdeX"));
  assert(!layout.set("012b45"));
  assert(layout.physical(1<<3)==(1<<11));
 }`);
});

test('audio diagnostics count each row only when its voice starts and I²S accepts the block',()=>{
 run(`#include "SampleMixer.h"
 #include "SongPlayer.h"
 #include "SongFeedback.h"
 #include "RoomLink.h"
 #include <cstring>
 namespace roomlink{void songAudioProgress(uint32_t,uint8_t,bool){}}
 void silenceSongDma(){}
 #include <atomic>
 #include <cassert>
 struct I2S {void setPins(int,int,int){}bool begin(int,int,int,int){return true;}} i2s;
 constexpr int I2S_BCLK=1,I2S_LRC=2,I2S_DIN=3,kMode=0,kSampleRate=44100,kBits=16,kSlot=2,pdTRUE=1;
 bool audioReady=false;void* hitQueue=nullptr;void* songQueue=&audioReady;
 int xQueueReceive(void*,roomlink::SongOutput*,int){return 0;}
 std::atomic<uint32_t> outputSongNotes{0},outputSongInstruments{0},outputPlacementTicks{0},outputMatchAccents{0};
 std::atomic<uint32_t> outputHats{0}, outputTopSounds{0}, outputBottomSounds{0};
 void vTaskDelay(int){}int pdMS_TO_TICKS(int n){return n;}void serialLog(const char*){}
 ${source.match(/struct AudioHit \{[^}]*\};/)[0]}
 int current=-1;
 int xQueueReceive(void*,AudioHit* hit,int){
   const beatblocks::SoundPair pairs[]={{13,14},{1,4},{15,11},{6,7},{9,10}};
   if(++current==5)throw 1;
   *hit={true,true,pairs[current],false};return pdTRUE;
 }
 bool writeStereoFrames(const int16_t*,size_t){return current!=1;}
 ${functionSource('audioTask')}
 int main(){
   try{audioTask(nullptr);} catch(int){}
   assert(outputTopSounds.load()==((1u<<13)|(1u<<15)|(1u<<6)));
   assert(outputBottomSounds.load()==((1u<<14)|(1u<<11)|(1u<<7)));
 }
 `);
});

test('song notes count only accepted speaker blocks, mute normal hits and release the sequencer',()=>{
 run(`#include "SampleMixer.h"
 #include "SongPlayer.h"
 #include "SongFeedback.h"
 #include "RoomLink.h"
 #include <cstring>
 namespace roomlink{void songAudioProgress(uint32_t,uint8_t,bool){}}
 void silenceSongDma(){}
 #include <atomic>
 #include <cassert>
 struct I2S {void setPins(int,int,int){}bool begin(int,int,int,int){return true;}} i2s;
 constexpr int I2S_BCLK=1,I2S_LRC=2,I2S_DIN=3,kMode=0,kSampleRate=44100,kBits=16,kSlot=2,pdTRUE=1;
 bool audioReady=false;void* hitQueue=nullptr;void* songQueue=&audioReady;
 std::atomic<uint32_t> outputHats{0},outputSongNotes{0},outputSongInstruments{0},outputPlacementTicks{0},outputMatchAccents{0},outputTopSounds{0},outputBottomSounds{0};
 void vTaskDelay(int){}int pdMS_TO_TICKS(int n){return n;}void serialLog(const char*){}
 ${source.match(/struct AudioHit \{[^}]*\};/)[0]}
 int block=-1;
 int xQueueReceive(void*,roomlink::SongOutput* song,int){
   ++block;if(block==4)throw 1;
   // Two onsets, one rejected I2S write, then silence during pause and free play.
   *song={uint32_t(block+1),block<2,-1,block<3};
   return pdTRUE;
 }
 int xQueueReceive(void*,AudioHit* hit,int){*hit={true,true,{6,8},true};return pdTRUE;}
 bool writeStereoFrames(const int16_t* a,size_t n){
   bool sounded=false;for(size_t j=0;j<n;++j)sounded|=a[j]!=0;
   assert(sounded==(block!=2));
   if(block<=2)assert(!outputHats.load() && !outputTopSounds.load() && !outputBottomSounds.load());
   return block!=0;
 }
 ${functionSource('audioTask')}
 int main(){
   try{audioTask(nullptr);}catch(int){}
   assert(outputSongNotes.load()==1 && outputHats.load()==1);
   assert(outputTopSounds.load()==(1u<<6) && outputBottomSounds.load()==(1u<<8));
 }
 `);
});

test('third strike silences every score on the next audio block and held reeds stay silent',()=>{
 run(`#include "SampleMixer.h"
 #include "SongPlayer.h"
 #include "SongFeedback.h"
 #include "RoomLink.h"
 #include <atomic>
 #include <algorithm>
 #include <cassert>
 #include <cstring>
 struct I2S {
   void setPins(int,int,int){}bool begin(int,int,int,int){return true;}
   void* txChan(){return this;}
 } i2s;
 constexpr int I2S_BCLK=1,I2S_LRC=2,I2S_DIN=3,kMode=0,kSampleRate=44100,kBits=16,kSlot=2,pdTRUE=1,ESP_OK=0;
 bool audioReady=false;void* hitQueue=nullptr;void* songQueue=&audioReady;
 std::atomic<uint32_t> outputHats{0},outputSongNotes{0},outputSongInstruments{0},outputPlacementTicks{0},outputMatchAccents{0},outputTopSounds{0},outputBottomSounds{0};
 void vTaskDelay(int){}int pdMS_TO_TICKS(int n){return n;}void serialLog(const char*){}
 namespace roomlink{void songAudioProgress(uint32_t,uint8_t,bool){}}
 ${source.match(/struct AudioHit \{[^}]*\};/)[0]}
 int block=-1,flushBlock=-1;bool clockEnabled=true;uint8_t songTrack=0;
 unsigned char dma[6*240*4];size_t offset=0;
 int i2s_channel_disable(void*){assert(clockEnabled);clockEnabled=false;flushBlock=block;offset=0;return ESP_OK;}
 int i2s_channel_preload_data(void*,const void* data,size_t size,size_t* loaded){
   assert(!clockEnabled);*loaded=std::min(size,sizeof(dma)-offset);
   std::memcpy(dma+offset,data,*loaded);offset+=*loaded;return ESP_OK;
 }
 int i2s_channel_enable(void*){
   assert(!clockEnabled && offset==sizeof(dma));
   for(auto x:dma)assert(x==0);clockEnabled=true;return ESP_OK;
 }
 ${functionSource('silenceSongDma')}
 int xQueueReceive(void*,roomlink::SongOutput* song,int){
   if(++block==25)throw 1;
   if(block!=0 && block!=3)return 0;
   *song={1,block==0,-1,true,6,songTrack};return pdTRUE;
 }
 int xQueueReceive(void*,AudioHit* hit,int){*hit={true,true,{6,8},true};return pdTRUE;}
 bool writeStereoFrames(const int16_t* a,size_t n){
   assert(clockEnabled);
   bool sounded=false;for(size_t j=0;j<n;++j)sounded|=a[j]!=0;
   assert(sounded==(block<3));
   if(block>=3)assert(flushBlock==3);
   return true;
 }
 ${functionSource('audioTask')}
 int main(){
   for(songTrack=0;songTrack<=beatblocks::song::maxSongTrack;++songTrack){
     block=flushBlock=-1;outputSongNotes=0;outputSongInstruments=0;
     std::memset(dma,123,sizeof(dma));
     try{audioTask(nullptr);}catch(int){}
     constexpr unsigned openingAttacks[]={1,1,1,1,4,3};
     static_assert(sizeof(openingAttacks)/sizeof(openingAttacks[0])==beatblocks::song::maxSongTrack+1);
     assert(outputSongNotes.load()==openingAttacks[songTrack] && !outputHats.load() && !outputTopSounds.load() && !outputBottomSounds.load());
     assert(outputSongInstruments.load()==(songTrack==beatblocks::song::rockDrumTrack ? 1u : 1u<<6));
   }
 }
 `);
});

test('an acknowledged live melody instrument change reaches I²S without restarting the measure',()=>{
 run(`#include "SampleMixer.h"
 #include "SongPlayer.h"
 #include "SongFeedback.h"
 #include "RoomLink.h"
 #include <atomic>
 #include <cassert>
 #include <cstring>
 struct I2S {void setPins(int,int,int){}bool begin(int,int,int,int){return true;}} i2s;
 constexpr int I2S_BCLK=1,I2S_LRC=2,I2S_DIN=3,kMode=0,kSampleRate=44100,kBits=16,kSlot=2,pdTRUE=1;
 bool audioReady=false;void* hitQueue=nullptr;void* songQueue=&audioReady;
 std::atomic<uint32_t> outputHats{0},outputSongNotes{0},outputSongInstruments{0},outputPlacementTicks{0},outputMatchAccents{0},outputTopSounds{0},outputBottomSounds{0};
 void vTaskDelay(int){}int pdMS_TO_TICKS(int n){return n;}void serialLog(const char*){}
 void silenceSongDma(){assert(false);}
 namespace roomlink{void songAudioProgress(uint32_t rev,uint8_t bar,bool end){assert(rev==1 && bar==36 && !end);}}
 ${source.match(/struct AudioHit \{[^}]*\};/)[0]}
 int block=-1;
 int xQueueReceive(void*,roomlink::SongOutput* song,int){
   ++block;if(block==100)throw 1;
   if(block!=0 && block!=42)return 0;
   *song={1,true,-1,true,uint8_t(block==0 ? 6 : 14)};return pdTRUE;
 }
 int xQueueReceive(void*,AudioHit*,int){return 0;}
 bool writeStereoFrames(const int16_t*,size_t){
   // Window subdivision 1 starts at frame 11025 = block 86 + 17 samples.
   if(block>=1 && block<=86)assert(outputSongNotes.load()==1);
   if(block==87)assert(outputSongNotes.load()==2);
   return true;
 }
 ${functionSource('audioTask')}
 int main(){
   try{audioTask(nullptr);}catch(int){}
   assert(outputSongNotes.load()==2 && outputSongInstruments.load()==((1u<<6)|(1u<<14)));
 }
 `);
});

test('speaker writes each placement tap and queued beat accent, and cuts feedback on loss or count-in stop',()=>{
 run(`#include "SampleMixer.h"
 #include "SongPlayer.h"
 #include "SongFeedback.h"
 #include "RoomLink.h"
 #include <atomic>
 #include <cassert>
 #include <cstring>
 struct I2S {void setPins(int,int,int){}bool begin(int,int,int,int){return true;}} i2s;
 constexpr int I2S_BCLK=1,I2S_LRC=2,I2S_DIN=3,kMode=0,kSampleRate=44100,kBits=16,kSlot=2,pdTRUE=1;
 bool audioReady=false;void* hitQueue=nullptr;void* songQueue=&audioReady;
 std::atomic<uint32_t> outputHats{0},outputSongNotes{0},outputSongInstruments{0},outputTopSounds{0},outputBottomSounds{0};
 std::atomic<uint32_t> outputPlacementTicks{0},outputMatchAccents{0};
 int block=-1,flushes=0;
 void vTaskDelay(int){}int pdMS_TO_TICKS(int n){return n;}void serialLog(const char*){}
 void silenceSongDma(){assert(block==19 || block==24);++flushes;}
 namespace roomlink{void songAudioProgress(uint32_t,uint8_t,bool){}}
 ${source.match(/struct AudioHit \{[^}]*\};/)[0]}
 int xQueueReceive(void*,roomlink::SongOutput* song,int){
   ++block;
   switch(block){
     case 0:*song={1,false,-1,true,6,1,true,0,0};break;
     case 1:*song={1,false,-1,true,6,1,true,2,0};break;
     case 13:*song={1,true,-1,true,6,1,true,2,1};break;
     case 18:*song={1,true,-1,true,6,1,true,2,2};break;
     case 19:*song={1,false,-1,true,6,1,false,2,2};break;
     case 22:*song={2,false,-1,false,6,1,false,0,0};break;
     case 23:*song={3,false,-1,true,6,1,true,1,0};break;
     case 24:*song={4,false,-1,false,6,1,false,0,0};break;
     case 30:throw 1;
     default:return 0;
   }
   return pdTRUE;
 }
 int xQueueReceive(void*,AudioHit*,int){return 0;}
 bool writeStereoFrames(const int16_t* out,size_t n){
   bool sounded=false;for(size_t i=0;i<n;++i)sounded|=out[i]!=0;
   if(block==0 || (block>=19 && block!=23))assert(!sounded);
   if(block==1 || block==13 || block==23)assert(sounded);
   if(block==13)assert(outputPlacementTicks.load()==2 && !outputMatchAccents.load());
   if(block==14)assert(outputMatchAccents.load()==1 && outputSongNotes.load()==1);
   return block!=23; // This tap never reached I2S, so the diagnostic must exclude it.
 }
 ${functionSource('audioTask')}
 int main(){
   try{audioTask(nullptr);}catch(int){}
   assert(flushes==2 && outputPlacementTicks.load()==2 && outputMatchAccents.load()==1);
   assert(outputSongNotes.load()==1 && !outputHats.load() && !outputTopSounds.load() && !outputBottomSounds.load());
 }
 `);
});
