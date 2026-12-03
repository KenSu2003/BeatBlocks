#pragma once
#include <stdint.h>

namespace beatblocks::song {

struct Cue {
  uint8_t bar;        // Printed measure number on pages 3 and 4.
  uint8_t slot;       // 1..8: E F# G# A B C# D# E. 0 requests an empty row.
  uint8_t notes[12];  // Sounding MIDI onsets on a sixteenth-note grid. 0 = no attack.
};

namespace detail {
enum Pitch : uint8_t {
  e4 = 64, fs4 = 66, gs4 = 68, a4 = 69, b4 = 71, cs5 = 73, d5 = 74,
  ds5 = 75, e5 = 76, fs5 = 78, gs5 = 80, b5 = 83, cs6 = 85, ds6 = 87,
  e6 = 88, fs6 = 90, gs6 = 92, a6 = 93, b6 = 95
};

// Board-only, one-handed reduction of the supplied pages (36–71). Take the top
// attack of right-hand chords, then the exposed moving line. Leave out the left
// hand, held inner voices, rolls and pedal. The sixteenth grid halves the attack
// rate of the written 32nd-note tremolos in 36, 63 and 71. The 8va applies only
// to 36. Zeros also cover written rests and ties; a tied note has no new attack.
//
// One physical target represents a salient pitch per measure. Octave folding
// applies only to that target: E4 uses slot 1, higher Es use 8, all other pitch
// classes use slots 2–7. Identical successive targets can remain held. Bar 40
// targets the E5 that follows its D natural. Bar 43 targets the breath after its
// accent; 57 targets its opening rests. Both keep the sounded notes in the phrase.
inline constexpr Cue written[] = {
  {36, 8, {e6,b6,e6,b6,e6,b6, fs6,a6,fs6,a6,fs6,a6}},
  {37, 3, {gs6,e5,fs5,gs5,fs5,e5, ds5,e5,fs5,gs5,fs5,e5}},
  {38, 7, {ds5,e5,fs5,gs5,fs5,e5, ds5,e5,fs5,gs5,fs5,e5}},
  {39, 7, {ds5,e5,fs5,gs5,fs5,e5, ds5,e5,fs5,gs5,fs5,e5}},
  {40, 8, {d5,e5,fs5,gs5,fs5,e5, d5,e5,fs5,gs5,fs5,e5}},

  {41, 3, {gs4,gs4,gs4,gs4,gs4,fs4, gs6,0,0,0,0,0}},
  {42, 3, {gs4,gs4,gs4,gs4,gs4,0, gs4,gs4,gs4,gs4,gs4,0}},
  {43, 0, {gs4,gs4,gs4,gs4,gs4,fs4, gs6,0,0,0,0,0}},
  {44, 3, {gs4,gs4,gs4,gs4,gs4,0, gs4,gs4,gs4,gs4,gs4,0}},
  {45, 2, {gs4,gs4,gs4,gs4,gs4,fs4, fs6,0,0,0,0,0}},
  {46, 2, {gs4,gs4,gs4,gs4,gs4,fs4, fs6,0,0,0,0,0}},
  {47, 7, {gs4,gs4,gs4,gs4,gs4,0, ds5,0,0,0,0,0}},
  {48, 8, {e5,0,0,0,0,0, fs5,0,0,0,0,0}},

  {49, 6, {cs5,0,0,0,0,0, 0,0,cs5,0,ds5,0}},
  {50, 8, {e5,0,0,0,0,0, 0,0,e5,0,fs5,0}},
  {51, 5, {ds5,0,cs5,0,b4,0, b4,0,0,0,gs4,0}},
  {52, 7, {ds5,0,cs5,0,b4,0, ds5,0,cs5,0,b4,0}},
  {53, 4, {b4,a4,0,0,0,0, 0,0,0,0,0,0}},

  {54, 3, {0,0,0,0,cs5,0, b4,0,a4,0,gs4,gs4}},
  {55, 3, {}},  // Keep the G#4 from the end of 54 through this tied bar.
  {56, 1, {0,0,0,0,fs4,0, e4,0,gs4,0,b4,0}},
  {57, 0, {0,0,0,0,cs5,0, b4,0,a4,0,gs4,0}},
  {58, 3, {gs4,0,0,0,0,0, cs5,0,0,0,0,0}},
  {59, 8, {e5,0,0,0,0,0, fs5,0,0,0,0,0}},

  {60, 3, {gs6,gs5,b5,cs6,b5,gs5, fs5,gs5,b5,cs6,b5,gs5}},
  {61, 2, {fs5,gs5,b5,cs6,b5,gs5, fs5,gs5,b5,cs6,b5,gs5}},
  {62, 6, {cs6,0,0,0,0,0, ds6,0,0,0,0,0}},
  {63, 8, {e6,b6,e6,b6,e6,b6, fs6,a6,fs6,a6,fs6,a6}},
  {64, 3, {gs6,e5,fs5,gs5,fs5,e5, ds5,e5,fs5,gs5,fs5,e5}},
  {65, 7, {ds5,e5,fs5,gs5,fs5,e5, ds5,e5,fs5,gs5,fs5,e5}},
  {66, 7, {ds5,e5,fs5,gs5,fs5,e5, ds6,e5,fs5,gs5,fs5,e5}},
  {67, 8, {e6,e5,fs5,gs5,fs5,e5, fs6,e5,fs5,gs5,fs5,e5}},
  {68, 3, {gs6,gs5,b5,cs6,b5,gs5, fs5,gs5,b5,cs6,b5,gs5}},
  {69, 2, {fs5,gs5,b5,cs6,b5,gs5, fs5,gs5,b5,cs6,b5,gs5}},
  {70, 6, {cs6,0,0,0,0,0, ds6,0,0,0,0,0}},
  {71, 8, {e6,b6,e6,b6,e6,b6, fs6,a6,fs6,a6,fs6,a6}},
};
constexpr uint16_t writtenCount = sizeof(written) / sizeof(written[0]);
constexpr uint16_t firstPassCount = 56 - 36 + 1;
constexpr uint16_t repeatedCount = 53 - 49 + 1;
}  // namespace detail

// Page 3 opens mid-piece. Play 36–56, repeat 49–53, then play 57–71 and stop
// at the edge of the supplied material. The first ending spans the page turn.
constexpr uint16_t cueCount = detail::writtenCount + detail::repeatedCount;

// The pitch already sounding at the start of these tied bars can be restored
// when the preceding phrase was missed or a paused game resumes.
constexpr uint8_t tiedPitch(uint8_t writtenBar) {
  if (writtenBar == 54) return detail::a4;
  if (writtenBar == 55 || writtenBar == 56) return detail::gs4;
  return 0;
}

// A missing attack can be a tie or a rest. Only these five rest entrances lift
// the key; the first ending keeps its resonance across bars 54, 55 and 56.
constexpr bool dampAt(uint8_t writtenBar, uint8_t subdivision) {
  if (writtenBar == 57) return subdivision == 0;
  return subdivision == 8 &&
    (writtenBar == 41 || writtenBar == 43 || writtenBar == 45 || writtenBar == 46);
}

constexpr Cue cueAt(uint16_t zeroBased) {
  if (zeroBased >= cueCount) return {};
  if (zeroBased < detail::firstPassCount) return detail::written[zeroBased];
  const uint16_t secondPass = zeroBased - detail::firstPassCount;
  if (secondPass < detail::repeatedCount) return detail::written[49 - 36 + secondPass];
  return detail::written[zeroBased - detail::repeatedCount];
}

}  // namespace beatblocks::song
