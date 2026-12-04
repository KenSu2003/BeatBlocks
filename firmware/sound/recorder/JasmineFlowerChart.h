#pragma once
#include <stdint.h>

namespace beatblocks::song::jasmine {

enum : uint8_t {
  a3 = 57, b3 = 59, d4 = 62, e4 = 64, fs4 = 66, a4 = 69, b4 = 71,
  d5 = 74, e5 = 76, fs5 = 78, a5 = 81, b5 = 83, d6 = 86, fs6 = 90
};

// 茉莉花 (Jasmine Flower), arr. Orson Yang. The supplied page shows measures
// 1–16 in D major, common time, quarter = 60. Each group of four ticks is one
// beat (250 ms per tick). Zero sustains the preceding attack. The lead has no
// written rests. Bars 1–3 use the top attack of each piano treble chord while
// the violin rests. Bar 4 onward follows the violin, including repeated notes
// under slurs. In 9 the unslashed D5 grace takes the first sixteenth of beat 2.
inline constexpr uint8_t notes[16][16] = {
  {b5,0,d6,0,  d6,0,b5,0,  b5,0,d6,0,  d6,0,b5,0},  // 1
  {fs6,0,d6,0, a5,0,fs5,0, fs5,0,e5,0, b4,0,a4,0},   // 2
  {d5,0,0,0,   0,0,0,0,    0,0,0,0,    0,0,0,0},     // 3
  {fs4,0,0,0,  fs4,0,a4,0, b4,0,d5,0,  d5,0,b4,0},   // 4
  {a4,0,0,0,   a4,0,b4,0,  a4,0,0,0,   0,0,0,0},     // 5
  {fs4,0,0,0,  fs4,0,a4,0, b4,0,d5,0,  d5,0,b4,0},   // 6
  {a4,0,0,0,   a4,0,b4,0,  a4,0,0,0,   0,0,0,0},     // 7
  {a4,0,0,0,   a4,0,0,0,   a4,0,0,0,   fs4,0,a4,0},  // 8
  {b4,0,0,0,   d5,b4,0,0,  a4,0,0,0,   0,0,0,0},     // 9
  {fs4,0,0,0,  e4,0,fs4,0, a4,0,0,0,   fs4,0,e4,0},  // 10
  {d4,0,0,0,   d4,0,e4,0,  d4,0,0,0,   0,0,0,0},     // 11
  {fs4,0,e4,0, d4,0,fs4,0, e4,0,0,0,   0,0,fs4,0},   // 12
  {a4,0,0,0,   b4,0,d5,0,  a4,0,0,0,   0,0,0,0},     // 13
  {e4,0,0,0,   0,0,fs4,0,  d4,0,e4,0,  d4,0,b3,0},   // 14
  {a3,0,0,0,   0,0,0,0,    b3,0,0,0,   d4,0,0,0},    // 15
  {e4,0,0,0,   0,0,fs4,0,  d4,0,e4,0,  d4,0,b3,0},   // 16
};

}  // namespace beatblocks::song::jasmine
