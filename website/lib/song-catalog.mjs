// Track IDs are also used by the ESP32 to select its score.
export const SONGS=Object.freeze([
 {id:0,title:'Golden Hour',credit:'JVKE · Piano score by shawnshawnshawn · Measures 36–71',firstBar:36,lastBar:71},
 {id:1,title:'茉莉花 · Jasmine Flower',credit:'Chinese folk song · Arr. Orson Yang · Measures 1–16',firstBar:1,lastBar:16},
 {id:2,title:'We Will Rock You',credit:'Queen · Drum Exercise · Measures 1–20',firstBar:1,lastBar:20,fixedKit:true},
 {id:3,title:'Theme from Ant-Man',credit:'Christopher Beck · Arr. Michael Brown · Oboe · Measures 17–34',firstBar:17,lastBar:34},
 {id:4,title:'Wakanda',credit:'Ludwig Göransson · Piano score · Measures 1–17',firstBar:1,lastBar:17},
 {id:5,title:'Avengers: Endgame Main Theme',credit:'Alan Silvestri · Arr. Toms Mucenieks · Piano · Measures 1–27',firstBar:1,lastBar:27}
].map(Object.freeze));

// The original board played only Golden Hour. The next firmware added the
// track field for Golden Hour and Jasmine Flower, before maxTrack existed.
export function boardTrackLimit(song) {
 return song?.track===undefined ? 0 : song.maxTrack??1;
}
