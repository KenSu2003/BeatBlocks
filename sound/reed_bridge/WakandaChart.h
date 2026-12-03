#pragma once
#include "PolyphonicNote.h"

namespace beatblocks::song::wakanda {
// Wakanda, Ludwig Göransson. Both piano staves of the supplied 17-bar page.
inline constexpr unsigned bpm = 112;
inline constexpr unsigned ticksPerQuarter = 12;
inline constexpr unsigned ticksPerBar = 4 * ticksPerQuarter;
inline constexpr unsigned barsPerPass = 17;
inline constexpr unsigned ticksPerPass = barsPerPass * ticksPerBar;

using Note = PolyphonicNote;

namespace detail {
enum Pitch : uint8_t {
  F1 = 29, G1 = 31, Bb1 = 34, C2 = 36, Db2 = 37, D2 = 38,
  Eb2 = 39, F2 = 41, G2 = 43, A2 = 45, Bb2 = 46, C3 = 48,
  D3 = 50, Eb3 = 51, Ab3 = 56, A3 = 57, Bb3 = 58, C4 = 60,
  Db4 = 61, Eb4 = 63, E4 = 64, F4 = 65, G4 = 67, Ab4 = 68,
  A4 = 69, Bb4 = 70, C5 = 72, Db5 = 73, D5 = 74, Eb5 = 75,
  E5 = 76, F5 = 77, G5 = 79, Ab5 = 80, Bb5 = 82, C6 = 84,
};

constexpr Note at(unsigned bar, unsigned tick, uint8_t duration, Pitch pitch) {
  return {static_cast<uint16_t>((bar - 1) * ticksPerBar + tick), duration, pitch};
}

// Each line is one attack time. Eighth-note triplets last 4 ticks, straight
// sixteenths last 3, and the sixteenth-note triplet in bar 13 uses 2.
// The opening accompaniment is marked ff with pedal. Written key durations
// retain its gaps and let the held tones ring independently of the rhythm.
inline constexpr Note notes[] = {
  // 1. Three flats. Accented C octaves in the left hand and a sustained middle C.
  at(1, 0, 12, C2), at(1, 0, 12, C3), at(1, 0, 48, C4), at(1, 0, 4, C5),
  at(1, 4, 4, C5),
  at(1, 8, 4, C5),
  at(1, 16, 4, C5),
  at(1, 20, 4, C5),
  at(1, 24, 6, C5),
  at(1, 33, 3, C5),
  at(1, 36, 3, C5),
  at(1, 39, 3, C5),

  // 2. Left hand changes to treble clef and holds E-flat under the repeated chord.
  at(2, 0, 48, Eb4), at(2, 0, 4, G4), at(2, 0, 4, C5), at(2, 0, 4, Eb5),
  at(2, 4, 4, G4), at(2, 4, 4, C5), at(2, 4, 4, Eb5),
  at(2, 8, 4, G4), at(2, 8, 4, C5), at(2, 8, 4, Eb5),
  at(2, 16, 4, G4), at(2, 16, 4, C5), at(2, 16, 4, Eb5),
  at(2, 20, 4, G4), at(2, 20, 4, C5), at(2, 20, 4, Eb5),
  at(2, 24, 6, G4), at(2, 24, 6, C5), at(2, 24, 6, Eb5),
  at(2, 33, 3, G4), at(2, 33, 3, C5), at(2, 33, 3, Eb5),
  at(2, 36, 3, G4), at(2, 36, 3, C5), at(2, 36, 3, Eb5),
  at(2, 39, 3, G4), at(2, 39, 3, C5), at(2, 39, 3, Eb5),

  // 3. D-flat accidental in the four-note chord. The F below it ties through bar 4.
  at(3, 0, 96, F4), at(3, 0, 4, Ab4), at(3, 0, 4, C5), at(3, 0, 4, Db5), at(3, 0, 4, Eb5),
  at(3, 4, 4, Ab4), at(3, 4, 4, C5), at(3, 4, 4, Db5), at(3, 4, 4, Eb5),
  at(3, 8, 4, Ab4), at(3, 8, 4, C5), at(3, 8, 4, Db5), at(3, 8, 4, Eb5),
  at(3, 16, 4, Ab4), at(3, 16, 4, C5), at(3, 16, 4, Db5), at(3, 16, 4, Eb5),
  at(3, 20, 4, Ab4), at(3, 20, 4, C5), at(3, 20, 4, Db5), at(3, 20, 4, Eb5),
  at(3, 24, 6, Ab4), at(3, 24, 6, C5), at(3, 24, 6, Db5), at(3, 24, 6, Eb5),
  at(3, 33, 3, Ab4), at(3, 33, 3, C5), at(3, 33, 3, Db5), at(3, 33, 3, Eb5),
  at(3, 36, 3, Ab4), at(3, 36, 3, C5), at(3, 36, 3, Db5), at(3, 36, 3, Eb5),
  at(3, 39, 3, Ab4), at(3, 39, 3, C5), at(3, 39, 3, Db5), at(3, 39, 3, Eb5),

  // 4. Continue the four-note chord over the tied F.
  at(4, 0, 4, Ab4), at(4, 0, 4, C5), at(4, 0, 4, Db5), at(4, 0, 4, Eb5),
  at(4, 4, 4, Ab4), at(4, 4, 4, C5), at(4, 4, 4, Db5), at(4, 4, 4, Eb5),
  at(4, 8, 4, Ab4), at(4, 8, 4, C5), at(4, 8, 4, Db5), at(4, 8, 4, Eb5),
  at(4, 16, 4, Ab4), at(4, 16, 4, C5), at(4, 16, 4, Db5), at(4, 16, 4, Eb5),
  at(4, 20, 4, Ab4), at(4, 20, 4, C5), at(4, 20, 4, Db5), at(4, 20, 4, Eb5),
  at(4, 24, 6, Ab4), at(4, 24, 6, C5), at(4, 24, 6, Db5), at(4, 24, 6, Eb5),
  at(4, 33, 3, Ab4), at(4, 33, 3, C5), at(4, 33, 3, Db5), at(4, 33, 3, Eb5),
  at(4, 36, 3, Ab4), at(4, 36, 3, C5), at(4, 36, 3, Db5), at(4, 36, 3, Eb5),
  at(4, 39, 3, Ab4), at(4, 39, 3, C5), at(4, 39, 3, Db5), at(4, 39, 3, Eb5),

  // 5. Bass clef returns for the opening C figure.
  at(5, 0, 12, C2), at(5, 0, 12, C3), at(5, 0, 48, C4), at(5, 0, 4, C5),
  at(5, 4, 4, C5),
  at(5, 8, 4, C5),
  at(5, 16, 4, C5),
  at(5, 20, 4, C5),
  at(5, 24, 6, C5),
  at(5, 33, 3, C5),
  at(5, 36, 3, C5),
  at(5, 39, 3, C5),

  // 6. Left hand changes to treble clef for the sustained G.
  at(6, 0, 48, G4), at(6, 0, 4, C5), at(6, 0, 4, Eb5),
  at(6, 4, 4, C5), at(6, 4, 4, Eb5),
  at(6, 8, 4, C5), at(6, 8, 4, Eb5),
  at(6, 16, 4, C5), at(6, 16, 4, Eb5),
  at(6, 20, 4, C5), at(6, 20, 4, Eb5),
  at(6, 24, 6, C5), at(6, 24, 6, Eb5),
  at(6, 33, 3, C5), at(6, 33, 3, Eb5),
  at(6, 36, 3, C5), at(6, 36, 3, Eb5),
  at(6, 39, 3, C5), at(6, 39, 3, Eb5),

  // 7. A-flat in the left hand ties through bar 8.
  at(7, 0, 96, Ab4), at(7, 0, 4, C5), at(7, 0, 4, Db5), at(7, 0, 4, Eb5),
  at(7, 4, 4, C5), at(7, 4, 4, Db5), at(7, 4, 4, Eb5),
  at(7, 8, 4, C5), at(7, 8, 4, Db5), at(7, 8, 4, Eb5),
  at(7, 16, 4, C5), at(7, 16, 4, Db5), at(7, 16, 4, Eb5),
  at(7, 20, 4, C5), at(7, 20, 4, Db5), at(7, 20, 4, Eb5),
  at(7, 24, 6, C5), at(7, 24, 6, Db5), at(7, 24, 6, Eb5),
  at(7, 33, 3, C5), at(7, 33, 3, Db5), at(7, 33, 3, Eb5),
  at(7, 36, 3, C5), at(7, 36, 3, Db5), at(7, 36, 3, Eb5),
  at(7, 39, 3, C5), at(7, 39, 3, Db5), at(7, 39, 3, Eb5),

  // 8. Continue the three-note chords over the tied A-flat.
  at(8, 0, 4, C5), at(8, 0, 4, Db5), at(8, 0, 4, Eb5),
  at(8, 4, 4, C5), at(8, 4, 4, Db5), at(8, 4, 4, Eb5),
  at(8, 8, 4, C5), at(8, 8, 4, Db5), at(8, 8, 4, Eb5),
  at(8, 16, 4, C5), at(8, 16, 4, Db5), at(8, 16, 4, Eb5),
  at(8, 20, 4, C5), at(8, 20, 4, Db5), at(8, 20, 4, Eb5),
  at(8, 24, 6, C5), at(8, 24, 6, Db5), at(8, 24, 6, Eb5),
  at(8, 33, 3, C5), at(8, 33, 3, Db5), at(8, 33, 3, Eb5),
  at(8, 36, 3, C5), at(8, 36, 3, Db5), at(8, 36, 3, Eb5),
  at(8, 39, 3, C5), at(8, 39, 3, Db5), at(8, 39, 3, Eb5),

  // 9. One flat from here. Bass clef returns. The dotted-half C5 ties to the first triplet eighth of beat 4.
  at(9, 0, 33, Bb1), at(9, 0, 33, Bb2), at(9, 0, 4, C4), at(9, 0, 4, F4), at(9, 0, 40, C5),
  at(9, 4, 4, C4), at(9, 4, 4, F4),
  at(9, 8, 4, C4), at(9, 8, 4, F4),
  at(9, 16, 4, C4), at(9, 16, 4, F4),
  at(9, 20, 4, C4), at(9, 20, 4, F4),
  at(9, 24, 24, C4), at(9, 24, 24, F4),
  at(9, 33, 3, Bb2),
  at(9, 36, 3, F2),
  at(9, 39, 9, Bb1),
  at(9, 40, 4, Bb4),
  at(9, 44, 4, A4),

  // 10. The melody restrikes F4 at tick 40. The inner half note holds that key to the barline.
  at(10, 0, 33, G1), at(10, 0, 33, G2), at(10, 0, 4, Bb3), at(10, 0, 4, F4), at(10, 0, 40, G4),
  at(10, 4, 4, Bb3), at(10, 4, 4, F4),
  at(10, 8, 4, Bb3), at(10, 8, 4, F4),
  at(10, 16, 4, Bb3), at(10, 16, 4, F4),
  at(10, 20, 4, Bb3), at(10, 20, 4, F4),
  at(10, 24, 24, Bb3), at(10, 24, 16, F4),
  at(10, 33, 3, G2),
  at(10, 36, 3, D2),
  at(10, 39, 9, G1),
  at(10, 40, 8, F4),
  at(10, 44, 4, G4),

  // 11. The half and quarter on E5 share a piano key and onset. The half note sets the release.
  at(11, 0, 32, D2), at(11, 0, 32, D3), at(11, 0, 24, A3), at(11, 0, 24, E4), at(11, 0, 24, F4), at(11, 0, 24, A4),
  at(11, 24, 24, E4), at(11, 24, 24, E5),
  at(11, 32, 8, D3),
  at(11, 36, 12, C5),
  at(11, 40, 8, D2),

  // 12. The D5/F5 and inner F4/A4 dyads tie into beat 4 before the two octave attacks.
  at(12, 0, 33, D2), at(12, 0, 33, D3), at(12, 0, 16, F4), at(12, 0, 16, A4), at(12, 0, 40, D5), at(12, 0, 40, F5),
  at(12, 16, 4, F4), at(12, 16, 4, A4),
  at(12, 20, 4, F4), at(12, 20, 4, A4),
  at(12, 24, 16, F4), at(12, 24, 16, A4),
  at(12, 33, 3, D3),
  at(12, 36, 3, A2),
  at(12, 39, 9, D2),
  at(12, 40, 4, F4), at(12, 40, 4, F5),
  at(12, 44, 4, G4), at(12, 44, 4, G5),

  // 13. Five whole notes ring under the left-hand sixteenth-note triplet and two quarters.
  at(13, 0, 48, Eb2), at(13, 0, 48, Eb3), at(13, 0, 48, Ab4), at(13, 0, 48, Db5), at(13, 0, 48, Ab5),
  at(13, 18, 2, Ab3),
  at(13, 20, 2, Bb3),
  at(13, 22, 2, C4),
  at(13, 24, 12, Db4),
  at(13, 36, 12, Ab3),

  // 14. Sustained B-flat octaves above, E-flat octaves below, and a descending middle voice.
  at(14, 0, 48, Eb2), at(14, 0, 48, Eb3), at(14, 0, 18, Ab4), at(14, 0, 48, Bb4), at(14, 0, 48, Bb5),
  at(14, 18, 3, G4),
  at(14, 21, 3, F4),
  at(14, 24, 12, Eb4),
  at(14, 36, 3, Bb3),
  at(14, 39, 9, C4),

  // 15. The C5/C6 octave ties through bar 16 while the left hand plays four-note chords.
  at(15, 0, 4, C4), at(15, 0, 4, Db4), at(15, 0, 4, F4), at(15, 0, 4, G4), at(15, 0, 96, C5), at(15, 0, 96, C6),
  at(15, 4, 4, C4), at(15, 4, 4, Db4), at(15, 4, 4, F4), at(15, 4, 4, G4),
  at(15, 8, 4, C4), at(15, 8, 4, Db4), at(15, 8, 4, F4), at(15, 8, 4, G4),
  at(15, 16, 4, C4), at(15, 16, 4, Db4), at(15, 16, 4, F4), at(15, 16, 4, G4),
  at(15, 20, 4, C4), at(15, 20, 4, Db4), at(15, 20, 4, F4), at(15, 20, 4, G4),
  at(15, 24, 6, C4), at(15, 24, 6, Db4), at(15, 24, 6, F4), at(15, 24, 6, G4),
  at(15, 33, 3, C3),
  at(15, 36, 3, G2),
  at(15, 39, 3, Db2),

  // 16. Keep the right-hand octave sounding through the left-hand rests.
  at(16, 0, 4, C4), at(16, 0, 4, Db4), at(16, 0, 4, F4), at(16, 0, 4, G4),
  at(16, 4, 4, C4), at(16, 4, 4, Db4), at(16, 4, 4, F4), at(16, 4, 4, G4),
  at(16, 8, 4, C4), at(16, 8, 4, Db4), at(16, 8, 4, F4), at(16, 8, 4, G4),
  at(16, 16, 4, C4), at(16, 16, 4, Db4), at(16, 16, 4, F4), at(16, 16, 4, G4),
  at(16, 20, 4, C4), at(16, 20, 4, Db4), at(16, 20, 4, F4), at(16, 20, 4, G4),
  at(16, 24, 6, C4), at(16, 24, 6, Db4), at(16, 24, 6, F4), at(16, 24, 6, G4),
  at(16, 33, 3, C3),
  at(16, 36, 3, G2),
  at(16, 39, 3, Db2),

  // 17. F1/F2 octave and right-hand rest have fermatas. Hold for the full four beats at fixed tempo.
  at(17, 0, 48, F1), at(17, 0, 48, F2),
};
}  // namespace detail

using detail::notes;
inline constexpr unsigned noteCount = sizeof(notes) / sizeof(notes[0]);

constexpr bool validScore() {
  for (unsigned i = 0; i < noteCount; ++i) {
    const Note note = notes[i];
    if (note.duration == 0 || note.start + note.duration > ticksPerPass) return false;
    if (i > 0 && notes[i - 1].start > note.start) return false;
  }
  return true;
}
static_assert(noteCount == 347 && validScore(), "Wakanda page transcription");
}  // namespace beatblocks::song::wakanda
