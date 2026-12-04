import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SOUND_PCM, SOUND_SAMPLE_RATE } from '../lib/sound-samples.mjs';
import * as catalog from '../lib/sound-catalog.mjs';

const keys = ['kick','snare','tom','clap','woodblock','claves','piano','bass','guitar','shaker','bell',
              'guzheng','pipa','erhu','dizi','bianzhong'];

test('permanent IDs play the same named PCM on both targets', () => {
  assert.equal(SOUND_SAMPLE_RATE, 44100);
  assert.deepEqual(catalog.INSTRUMENTS?.map(({id,key}) => [id,key]), keys.map((key,id) => [id,key]));
  const uniquePCM = new Set();
  for (const {key,name,hint} of catalog.INSTRUMENTS) {
    assert.ok(name && hint);
    const bytes = Buffer.from(SOUND_PCM[key], 'base64');
    const prefix = ['kick','snare'].includes(key) ? '' : 'generated/';
    const header = readFileSync(new URL('../../firmware/sound/reed_bridge/'+prefix+key+'_pcm.h',import.meta.url), 'utf8');
    const expected = header.match(/PROGMEM = \{([\s\S]*?)\};/)[1].match(/-?\d+/g).map(Number);
    assert.equal(bytes.length, expected.length*2, key);
    let energy=0;
    for (let i=0; i<expected.length; i++) {
      assert.equal(bytes.readInt16LE(i*2),expected[i],key);
      energy+=Math.abs(expected[i]);
    }
    assert.ok(energy>1000 && expected.length<=44100*.68, key);
    uniquePCM.add(SOUND_PCM[key]);
  }
  assert.equal(uniquePCM.size, keys.length);
});

test('either row accepts every instrument, including unison, and old kits retain their pair', () => {
  assert.equal(typeof catalog.instrumentsFor, 'function');
  for (const [top,t] of keys.entries()) for (const [bottom,b] of keys.entries()) {
    assert.deepEqual(catalog.instrumentsFor({kit:2,topSound:top,bottomSound:bottom}).map(i=>i.key), [t,b]);
  }
  for (const [kit,expected] of [['kick','snare'],['tom','clap'],['woodblock','claves']].entries()) {
    assert.deepEqual(catalog.instrumentsFor({kit,topSound:null,bottomSound:null}).map(i=>i.key),expected);
  }
  assert.deepEqual(catalog.instrumentsFor(null).map(i=>i.key),['kick','snare']);
  assert.deepEqual(catalog.instrumentsFor({kit:'constructor',topSound:42}).map(i=>i.key),['kick','snare']);
});

// Measure envelope and sinusoidal components from the exported PCM itself.
function windowSamples(key, from, to) {
  assert.ok(SOUND_PCM[key], 'missing PCM for '+key);
  const bytes=Buffer.from(SOUND_PCM[key], 'base64');
  return Array.from({length:Math.round((to-from)*SOUND_SAMPLE_RATE)}, (_,i)=>
    bytes.readInt16LE(2*(i+Math.round(from*SOUND_SAMPLE_RATE)))/32768);
}
function rms(samples) {
  return Math.sqrt(samples.reduce((sum,x)=>sum+x*x,0)/samples.length);
}
function toneLevel(samples, hz) {
  let real=0,imag=0;
  for(let i=0;i<samples.length;i++){
    const phase=2*Math.PI*i*hz/SOUND_SAMPLE_RATE;
    const sample=samples[i]*(1-Math.cos(2*Math.PI*i/samples.length));
    real+=sample*Math.cos(phase);imag+=sample*Math.sin(phase);
  }
  return 2*Math.hypot(real,imag)/samples.length;
}
function strongestPitch(samples, low, high) {
  let peak=0,pitch=low;
  for(let hz=low;hz<=high;hz++){
    const strength=toneLevel(samples,hz);
    if(strength>peak){peak=strength;pitch=hz;}
  }
  return pitch;
}

test('Guzheng has a bending, ringing pluck and Pipa has a sharper, shorter pluck', () => {
  const early=windowSamples('guzheng',.025,.100), bent=windowSamples('guzheng',.190,.265);
  const firstPitch=strongestPitch(early,285,312);
  assert.ok(firstPitch>=291 && firstPitch<=296,'Guzheng starts near D4');
  assert.ok(strongestPitch(bent,285,312)>=firstPitch+4,'audible upward bend');
  const pipa=windowSamples('pipa',.005,.04);
  assert.ok(toneLevel(pipa,220)>.08 && toneLevel(pipa,220*6)>.02,'bright A3 pluck');
  const pipaDecay=rms(windowSamples('pipa',.290,.33))/rms(pipa);
  assert.ok(pipaDecay<.28,'Pipa damps quickly');
  assert.ok(rms(windowSamples('guzheng',.290,.33))/rms(early)>2*pipaDecay,'Guzheng rings longer');
});

test('Erhu and Dizi swell into sustained, harmonically different notes', () => {
  for (const [key,note] of [['erhu',440],['dizi',587.33]]) {
    const body=windowSamples(key,.13,.23);
    assert.ok(rms(body)>1.6*rms(windowSamples(key,0,.012)), key+' attack');
    assert.ok(rms(windowSamples(key,.3,.38))>.55*rms(body), key+' sustain');
    assert.ok(toneLevel(body,note)>.10, key+' fundamental');
  }
  const bow=windowSamples('erhu',.13,.23),flute=windowSamples('dizi',.13,.23);
  assert.ok(toneLevel(bow,440*3)/toneLevel(bow,440)>.22,'bowed-string harmonics');
  assert.ok(toneLevel(flute,587.33*5)/toneLevel(flute,587.33)>.04,'flute membrane buzz');
});

test('Bianzhong strikes a low bronze body with a second resonance and a lingering tail', () => {
  const body=windowSamples('bianzhong',.07,.22),bell=windowSamples('bell',.07,.22);
  assert.ok(toneLevel(body,196)>.14 && toneLevel(body,196*1.26)>.06);
  assert.ok(toneLevel(bell,196)<.02 && toneLevel(bell,523)>.14);
  const decay=key=>rms(windowSamples(key,.49,.54))/rms(windowSamples(key,.05,.10));
  assert.ok(decay('bianzhong')>1.5*decay('bell'));
});
