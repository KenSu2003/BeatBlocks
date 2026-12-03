// IDs are stored in recordings and sent to the board. Append new instruments at the end.
export const INSTRUMENTS = Object.freeze([
  {id:0, key:'kick', name:'Kick', hint:'Low thump'},
  {id:1, key:'snare', name:'Snare', hint:'Sharp snap'},
  {id:2, key:'tom', name:'Tom', hint:'Round drum'},
  {id:3, key:'clap', name:'Clap', hint:'Hand clap'},
  {id:4, key:'woodblock', name:'Woodblock', hint:'Hollow knock'},
  {id:5, key:'claves', name:'Claves', hint:'Bright click'},
  {id:6, key:'piano', name:'Piano', hint:'Hammered piano note'},
  {id:7, key:'bass', name:'Electric bass', hint:'Low plucked string'},
  {id:8, key:'guitar', name:'Plucked guitar', hint:'Bright picked string'},
  {id:9, key:'shaker', name:'Shaker', hint:'Short grainy swish'},
  {id:10, key:'bell', name:'Bell', hint:'Ringing metal chime'},
  {id:11, key:'guzheng', name:'Guzheng (古筝)', hint:'Ringing zither pluck with a gentle bend'},
  {id:12, key:'pipa', name:'Pipa (琵琶)', hint:'Bright, sharply picked lute string'},
  {id:13, key:'erhu', name:'Erhu (二胡)', hint:'Bowed string with a singing vibrato'},
  {id:14, key:'dizi', name:'Dizi (笛子)', hint:'Breathy bamboo flute with a buzzing edge'},
  {id:15, key:'bianzhong', name:'Bianzhong (编钟)', hint:'Deep, resonant bronze chime'},
].map(Object.freeze));

export const MELODY_INSTRUMENTS = Object.freeze([6,7,8,10,11,12,13,14,15].map(id=>INSTRUMENTS[id]));

function preset(label, top, bottom) {
  const pair = [INSTRUMENTS[top], INSTRUMENTS[bottom]];
  return {label, ids:[top,bottom], instruments:pair.map(i=>i.key), names:pair.map(i=>i.name), hints:pair.map(i=>i.hint)};
}

export const DEFAULT_SOUND_SET = 'drums';
export const SOUND_SETS = Object.freeze({
  drums:preset('Drums',0,1),
  percussion:preset('Percussion',2,3),
  wood:preset('Wood',4,5),
});
const legacyKits = Object.values(SOUND_SETS);

export function instrumentsFor(frame) {
  const top = frame?.topSound, bottom = frame?.bottomSound;
  if (Number.isInteger(top) && Number.isInteger(bottom) && INSTRUMENTS[top] && INSTRUMENTS[bottom]) {
    return [INSTRUMENTS[top], INSTRUMENTS[bottom]];
  }
  const index = frame?.kit;
  const kit = Number.isInteger(index) && index>=0 && index<legacyKits.length ? legacyKits[index] : legacyKits[0];
  return kit.ids.map(id => INSTRUMENTS[id]);
}
export function isSoundSet(id){return typeof id==='string'&&Object.hasOwn(SOUND_SETS,id);}
export function soundSetOrDefault(id){return isSoundSet(id)?id:DEFAULT_SOUND_SET;}
