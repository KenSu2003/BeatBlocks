// Keep the original drum recordings and synthesize the remaining one-shots offline.
import {INSTRUMENTS,SOUND_SETS} from "../lib/sound-catalog.mjs";
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
const firmware=new URL('../../firmware/sound/reed_bridge/',import.meta.url);
const rate=44100;
function readDrum(id){
 const source=readFileSync(new URL(id+'_pcm.h',firmware),'utf8');
 return Int16Array.from(source.match(/PROGMEM = \{([\s\S]*?)\};/)[1].match(/-?\d+/g),Number);
}
const tau=2*Math.PI;

// Each closure holds the phase and filter history of a single note.
function traditionalVoice(id,duration){
 let phase=0;
 const advance=hz=>(phase+=tau*hz/rate);
 const release=(t,length)=>Math.min(1,(duration-t)/length);
 if(id==='guzheng')return (t,noise)=>{
  // D4. A left-hand press lifts the initial pluck and eases back into tune.
  const bend=Math.exp(-.5*((t-.235)/.070)**2);
  const angle=advance(293.665*(1+.032*bend));
  let string=0;
  for(let h=1;h<=11;h++){
   const pluck=Math.sin(h*Math.PI*.17)/(h**1.48);
   string+=pluck*Math.sin(angle*h)*Math.exp(-t*(3.6+.27*h*h));
  }
  const bridge=.10*Math.sin(tau*440*t)*Math.exp(-t*5.3)
    +.06*Math.sin(tau*589*t)*Math.exp(-t*3.8);
  return (string+bridge+.07*noise*Math.exp(-t*230))*release(t,.045);
 };
 if(id==='pipa')return (t,noise,high)=>{
  // A3. Picking close to the bridge excites high partials and a brief nail click.
  let string=0;
  for(let h=1;h<=16;h++){
   const pluck=Math.sin(.09*Math.PI*h)/(h**1.28);
   string+=pluck*Math.cos(tau*220*h*Math.sqrt(1+.00011*h*h)*t)
     *Math.exp(-t*(9.3+.25*h*h));
  }
  const body=.15*Math.sin(tau*512*t)*Math.exp(-t*30);
  return string+body+.12*high*Math.exp(-t*320);
 };
 if(id==='erhu')return (t,noise)=>{
  // A4. A bow stroke ramps up into a lightly nasal, vibrato-rich sustained note.
  const vibrato=(1-Math.exp(-t*10))*.009*Math.sin(tau*5.6*t);
  const angle=advance(440*(1-.026*Math.exp(-t*28)+vibrato));
  let string=0;
  for(let h=1;h<=12;h++){
   const formant=1+1.35*Math.exp(-.5*((440*h-1420)/490)**2);
   string+=formant*Math.sin(angle*h)/(h**1.23);
  }
  const bow=(1-Math.exp(-t*33))*release(t,.11);
  return bow*(string+.045*noise)*(.94+.06*Math.sin(tau*5.6*t));
 };
 if(id==='dizi'){
  // Air noise has its own resonance; the membrane adds brighter periodic harmonics.
  let previous=0,older=0;
  const r=.93,feedback=2*r*Math.cos(tau*2950/rate);
  return (t,noise)=>{
   const air=feedback*previous-r*r*older+(1-r)*noise;
   older=previous;previous=air;
   const angle=advance(587.33*(1-.010*Math.exp(-t*29)+.0028*Math.sin(tau*5.1*t)));
   const pressure=(1-Math.exp(-t*44))*release(t,.08);
   const pipe=Math.sin(angle)+.26*Math.sin(2*angle)+.15*Math.sin(3*angle);
   const membrane=(.10*Math.sin(5*angle)+.055*Math.sin(7*angle))*(.85+.15*Math.sin(tau*37*t));
   return pressure*(pipe+membrane*pressure+air*(.38+.75*Math.exp(-t*48)));
  };
 }
 if(id==='bianzhong')return (t,noise)=>{
  // One mallet impulse excites the lower bronze body mode and its shorter-lived modes.
  const angle=tau*196*t;
  const modes=Math.sin(angle)*Math.exp(-t*2.85)+.48*Math.sin(1.26*angle)*Math.exp(-t*4.9)
    +.28*Math.sin(2.39*angle)*Math.exp(-t*7.2)+.21*Math.sin(3.71*angle)*Math.exp(-t*12)
    +.10*Math.sin(5.26*angle)*Math.exp(-t*18);
  return (modes*(1-Math.exp(-t*240))+.065*noise*Math.exp(-t*170))*release(t,.055);
 };
 return null;
}
function synth(id,duration){
 const voice=traditionalVoice(id,duration);
 const out=new Float64Array(Math.ceil(rate*duration));let seed=17,previous=0,phase=0;
 for(let i=0;i<out.length;i++){
  const t=i/rate;seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const noise=seed/2147483648-1,high=noise-previous;previous=noise;
  let x=0;
  if(voice){
   x=voice(t,noise,high);
  }else if(id==='tom'){
   phase+=2*Math.PI*(110+100*Math.exp(-t*28))/rate;
   x=Math.sin(phase)*Math.exp(-t*18)+.18*Math.sin(phase*1.57)*Math.exp(-t*30);
  }else if(id==='clap'){
   for(const start of [0,.012,.024])if(t>=start)x+=high*Math.exp(-(t-start)*95)*.35;
   if(t>=.036)x+=high*Math.exp(-(t-.036)*35)*.5;
  }else if(id==='woodblock'){
   x=(Math.sin(2*Math.PI*740*t)+.55*Math.sin(2*Math.PI*1120*t))*Math.exp(-t*55);
  }else if(id==='claves'){
   x=(Math.sin(2*Math.PI*2100*t)+.25*Math.sin(2*Math.PI*3250*t))*Math.exp(-t*95);
  }else if(id==='piano'){
   // Two slightly detuned piano strings. Stretched upper partials die out first.
   for(let h=1;h<=7;h++){
    const f=261.626*h*Math.sqrt(1+.00024*h*h);
    const env=Math.exp(-t*(4.6+h*1.75))/Math.pow(h,1.18);
    x+=env*(Math.sin(2*Math.PI*f*t)+.6*Math.sin(2*Math.PI*f*1.0018*t));
   }
   x+=.14*noise*Math.exp(-t*190);
  }else if(id==='bass'){
   // A2, finger-plucked near the neck with a short initial pitch bend.
   const angle=2*Math.PI*(110*t+.06*(1-Math.exp(-t*60)));
   for(let h=1;h<=9;h++){
    x+=Math.sin(angle*h)*Math.sin(Math.PI*.24*h)/h*Math.exp(-t*(5+h*h*.52));
   }
   x=Math.tanh(1.25*x);
  }else if(id==='guitar'){
   // E3, triangular string displacement at the pick and bridge pickup position.
   for(let h=1;h<=17;h++){
    const angle=2*Math.PI*164.814*h*Math.sqrt(1+.00005*h*h)*t;
    const gain=Math.sin(.19*Math.PI*h)*Math.sin(.12*Math.PI*h)/(h*h);
    x+=gain*Math.cos(angle)*Math.exp(-t*(5+.36*h*h));
   }
   x+=.05*high*Math.exp(-t*160);
  }else if(id==='shaker'){
   // Seeds strike the shell in two overlapping bursts during one wrist stroke.
   const burst=(center,width)=>Math.exp(-.5*((t-center)/width)**2);
   x=high*(burst(.028,.013)+.66*burst(.075,.023))*(.82+.18*Math.sin(2*Math.PI*83*t));
  }else if(id==='bell'){
   const angle=2*Math.PI*523.251*t;
   x=Math.sin(angle)*Math.exp(-t*5.3)+.57*Math.sin(angle*2.71)*Math.exp(-t*8.6)
     +.26*Math.sin(angle*4.13)*Math.exp(-t*14)+.16*Math.sin(angle*5.43)*Math.exp(-t*21);
  }
  // Short attack and final fade avoid discontinuities at sample boundaries.
  out[i]=x*Math.min(1,t/.0015)*Math.min(1,(out.length-1-i)/(rate*.008));
 }
 const peak=out.reduce((m,x)=>Math.max(m,Math.abs(x)),.0001);
 return Int16Array.from(out,x=>Math.round(x/peak*.82*32767));
}
const duration={tom:.26,clap:.18,woodblock:.12,claves:.075,piano:.59,bass:.43,guitar:.47,shaker:.15,bell:.65,
 guzheng:.67,pipa:.38,erhu:.59,dizi:.51,bianzhong:.675};
const samples={};
for(const [index,{id,key}] of INSTRUMENTS.entries()){
 if(id!==index)throw new Error('Instrument IDs must be contiguous and ordered.');
 if(key==='kick'||key==='snare')samples[key]=readDrum(key);
 else if(duration[key])samples[key]=synth(key,duration[key]);
 else throw new Error('Missing sample for '+key);
}
mkdirSync(new URL('generated/',firmware),{recursive:true});
for(const [id,pcm] of Object.entries(samples)){
 if(id==='kick'||id==='snare')continue;
 const name=id.toUpperCase();
 const lines=Array.from({length:Math.ceil(pcm.length/16)},(_,i)=>'  '+Array.from(pcm.slice(i*16,i*16+16)).join(', ')+',');
 writeFileSync(new URL(`generated/${id}_pcm.h`,firmware),`// Generated by website/scripts/generate-sound-sets.mjs\n#pragma once\n#include <Arduino.h>\nstatic const int ${name}_SAMPLE_RATE = ${rate};\nstatic const size_t ${name}_NUM_SAMPLES = ${pcm.length};\nstatic const int16_t ${name}_PCM[${pcm.length}] PROGMEM = {\n${lines.join('\n')}\n};\n`);
}
// Generate both firmware tables from the same stable IDs used by historical recordings.
const includes=INSTRUMENTS.map(({key})=>{
 const path=key==='kick'||key==='snare'?'../':'';
 return '#include "'+path+key+'_pcm.h"';
});
const entries=INSTRUMENTS.map(({key})=>{
 const symbol=key.toUpperCase();
 return '  {'+symbol+'_PCM,'+symbol+'_NUM_SAMPLES},';
});
const rates=INSTRUMENTS.map(({key})=>key.toUpperCase()+'_SAMPLE_RATE == '+rate);
const presetRows=Object.entries(SOUND_SETS).map(([name,{ids}])=>'  {"'+name+'",'+ids.join(',')+'},');
const notice='// Generated by website/scripts/generate-sound-sets.mjs\n#pragma once\n';
writeFileSync(new URL('generated/InstrumentSamples.h',firmware),notice+includes.join('\n')+'\nnamespace beatblocks {\n'
 +'static_assert('+rates.join(' &&\n              ')+', "Sample rate mismatch");\n'
 +'static constexpr Sample kSamples[] = {\n'+entries.join('\n')+'\n};\n}\n');
writeFileSync(new URL('generated/InstrumentLayout.h',firmware),notice+'#include <stdint.h>\nnamespace beatblocks {\n'
 +'constexpr unsigned kInstrumentCount = '+INSTRUMENTS.length+';\n'
 +'struct Preset { const char* name; uint8_t top, bottom; };\n'
 +'constexpr Preset kPresets[] = {\n'+presetRows.join('\n')+'\n};\n}\n');

const packed={};
for(const [id,pcm] of Object.entries(samples)){
 const bytes=Buffer.alloc(pcm.length*2);pcm.forEach((v,i)=>bytes.writeInt16LE(v,i*2));packed[id]=bytes.toString('base64');
}
writeFileSync(new URL('../lib/sound-samples.mjs',import.meta.url),`// Generated PCM shared with ESP32; signed 16-bit little-endian, mono.\nexport const SOUND_SAMPLE_RATE=${rate};\nexport const SOUND_PCM=${JSON.stringify(packed,null,1)};\n`);
console.log(`Generated ${Object.keys(samples).length} instruments (${Object.values(samples).reduce((n,p)=>n+p.byteLength,0)} PCM bytes).`);
