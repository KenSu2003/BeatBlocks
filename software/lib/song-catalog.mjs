// Track IDs are also used by the ESP32 to select its score.
export const SONGS=Object.freeze([
 {id:0,title:'Golden Hour',credit:'JVKE · Piano score by shawnshawnshawn · Measures 36–71',firstBar:36,lastBar:71},
 {id:1,title:'茉莉花 · Jasmine Flower',credit:'Chinese folk song · Arr. Orson Yang · Measures 1–16',firstBar:1,lastBar:16},
 {id:2,title:'We Will Rock You',credit:'Queen · Drum Exercise · Measures 1–20',firstBar:1,lastBar:20,fixedKit:true,
  arrangement:'Listen for kick, snare and hi-hat. Each four-bar exercise plays twice at about 82 BPM. The tempo knob sets the pace of the LED sweep.'},
 {id:3,title:'Theme from Ant-Man',credit:'Christopher Beck · Arr. Michael Brown · Oboe · Measures 17–34',firstBar:17,lastBar:34,
  arrangement:'The oboe melody alternates between 4/4 and 3/4 at about 129 BPM. The passage repeats while you play.'},
 {id:4,title:'Wakanda',credit:'Ludwig Göransson · Piano score · Measures 1–17',firstBar:1,lastBar:17,
  arrangement:'Listen for the opening triplets over the bass and the sustained chords that follow. The score repeats at 112 BPM.'},
 {id:5,title:'Avengers: Endgame Main Theme',credit:'Alan Silvestri · Arr. Toms Mucenieks · Piano · Measures 1–27',firstBar:1,lastBar:27,
  arrangement:'The opening pulse slows from 116 to 112 BPM, then to 92 BPM as the theme enters. Both piano parts repeat while you play.'}
].map(Object.freeze));

// The original board played only Golden Hour. The next firmware added the
// track field for Golden Hour and Jasmine Flower, before maxTrack existed.
export function boardTrackLimit(song) {
 return song?.track===undefined ? 0 : song.maxTrack??1;
}
