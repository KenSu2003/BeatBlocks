#pragma once
#include <stdint.h>

namespace beatblocks::song::antman {
// Theme from Ant-Man, Christopher Beck, arr. Michael Brown, oboe part.
// Each group of four sixteenths is one quarter. A zero continues the
// current sound (or silence). A release ends it, including at written rests.
constexpr uint8_t release=1, F4=65, Ab4=68, Bb4=70, C5=72, Db5=73,
                  E5=76, F5=77, Ab5=80, Bb5=82;
constexpr unsigned firstBar=17, barsPerPass=18, quartersPerPass=63, passes=4;
struct Bar {
  uint8_t tiedPitch;  // Already sounding at the barline, also used when seeking.
  uint8_t ticks[16];
};

constexpr Bar longPhrase(uint8_t first,uint8_t last) {
  // Dotted half tied to an eighth, then an eighth tied into the next bar.
  return {0,{first,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,last,0}};
}
constexpr Bar pickup(uint8_t tied) {
  return {tied,{0,0,0,0, release,0,F4,0, Ab4,0,C5,0}};
}
constexpr Bar forteFour(uint8_t last) {
  // Staccato quarters, tenuto eighth, staccato eighth, rest and staccato pickup.
  return {0,{F5,0,release,0, F5,0,release,0, F5,0,F5,release, release,0,last,release}};
}
constexpr Bar forteThree(uint8_t pitch,uint8_t tenuto) {
  return {0,{release,0,pitch,release, release,0,tenuto,0, pitch,0,release,0}};
}
constexpr Bar score[]={
  longPhrase(Ab4,F4),                                          // 17, mp
  {F4,{0,0,0,0, 0,0,0,release, Db5,0,C5,0}},                  // 18, breath before Db5
  longPhrase(Ab4,F4), pickup(F4),                              // 19–20
  longPhrase(E5,F5), pickup(F5),                               // 21–22 (E natural)
  longPhrase(E5,F5), pickup(F5),                               // 23–24
  {0,{Bb4}}, {Bb4,{0,0,0,0, 0,0,0,0, release,0,0,0}},         // 25–26, crescendo
  forteFour(Ab5), forteThree(Ab5,Ab5),                         // 27–28, f
  forteFour(E5),  forteThree(E5,F5),                           // 29–30 (E natural)
  forteFour(Bb5), forteThree(Bb5,Bb5),                         // 31–32
  forteFour(E5),  forteThree(E5,F5)                            // 33–34 (E natural)
};
static_assert(sizeof(score)/sizeof(score[0])==barsPerPass,"Ant-Man written measures");
constexpr unsigned ticksInBar(unsigned index){return index%2 ? 12 : 16;}
}
