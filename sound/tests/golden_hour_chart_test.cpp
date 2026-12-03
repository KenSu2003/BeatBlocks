#include <array>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include "../reed_bridge/GoldenHourChart.h"

using beatblocks::song::Cue;
using beatblocks::song::cueAt;
using beatblocks::song::cueCount;

static void expectNotes(const Cue& cue, const std::array<uint8_t, 12>& expected) {
  for (size_t tick = 0; tick < expected.size(); ++tick) {
    assert(cue.notes[tick] == expected[tick]);
  }
}

int main() {
  // Page 3 ends at 55. Page 4 opens with the last bar of the first ending.
  constexpr uint8_t writtenOrder[] = {
    36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,
    49,50,51,52,53,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71
  };
  static_assert(cueCount == sizeof(writtenOrder), "Both endings must be played once");
  static_assert(cueAt(0).bar == 36 && cueAt(cueCount - 1).bar == 71, "Score bounds");
  static_assert(cueAt(cueCount).bar == 0 && cueAt(UINT16_MAX).slot == 0, "End sentinel");
  constexpr uint8_t pitchClassBySlot[] = {0,4,6,8,9,11,1,3,4};
  uint16_t usedSlots = 0;
  for (uint16_t i = 0; i < cueCount; ++i) {
    const Cue cue = cueAt(i);
    assert(cue.bar == writtenOrder[i] && cue.slot <= 8);
    usedSlots |= 1u << cue.slot;
    bool hasPrimary = false;
    for (const uint8_t pitch : cue.notes) {
      assert(pitch == 0 || (pitch >= 64 && pitch <= 95));
      hasPrimary |= pitch && pitch % 12 == pitchClassBySlot[cue.slot];
    }
    assert(cue.slot == 0 || hasPrimary || cue.bar == 55);
  }
  unsigned dampers=0;
  for(uint8_t bar=36;bar<=71;++bar)
    for(uint8_t tick=0;tick<12;++tick)dampers+=beatblocks::song::dampAt(bar,tick);
  assert(dampers==5);
  for(auto bar:{41,43,45,46})assert(beatblocks::song::dampAt(bar,8));
  assert(beatblocks::song::dampAt(57,0));
  assert(!beatblocks::song::dampAt(54,0) && !beatblocks::song::dampAt(55,0) &&
         !beatblocks::song::dampAt(56,0));
  assert(usedSlots == 0x1ff);  // Release and all eight playable keys.

  for (uint16_t i = 0; i < 5; ++i) {
    const Cue first = cueAt(13 + i), second = cueAt(21 + i);
    assert(first.bar == second.bar && first.slot == second.slot);
    for (int tick = 0; tick < 12; ++tick) assert(first.notes[tick] == second.notes[tick]);
  }

  // The 8va in 36 gives the same sounding tremolo as the ledger lines in 63/71.
  constexpr std::array<uint8_t, 12> tremolo{88,95,88,95,88,95,90,93,90,93,90,93};
  expectNotes(cueAt(0), tremolo);
  expectNotes(cueAt(32), tremolo);
  expectNotes(cueAt(40), tremolo);
  expectNotes(cueAt(1), {92,76,78,80,78,76,75,76,78,80,78,76});
  expectNotes(cueAt(4), {74,76,78,80,78,76,74,76,78,80,78,76});  // Two D naturals.
  expectNotes(cueAt(5), {68,68,68,68,68,66,92,0,0,0,0,0});
  expectNotes(cueAt(6), {68,68,68,68,68,0,68,68,68,68,68,0});
  assert(cueAt(7).slot == 0 && cueAt(7).notes[6] == 92);  // Ending rests in 43.
  expectNotes(cueAt(9), {68,68,68,68,68,66,90,0,0,0,0,0});
  expectNotes(cueAt(12), {76,0,0,0,0,0,78,0,0,0,0,0});
  expectNotes(cueAt(13), {73,0,0,0,0,0,0,0,73,0,75,0});
  expectNotes(cueAt(17), {71,69,0,0,0,0,0,0,0,0,0,0});
  expectNotes(cueAt(18), {0,0,0,0,73,0,71,0,69,0,68,68});
  expectNotes(cueAt(19), {});  // All of 55 ties over from 54.
  assert(cueAt(19).slot == cueAt(18).slot);
  expectNotes(cueAt(20), {0,0,0,0,66,0,64,0,68,0,71,0});
  assert(cueAt(20).slot == 1);  // E4 returns on the second dotted beat.
  expectNotes(cueAt(26), {0,0,0,0,73,0,71,0,69,0,68,0});
  assert(cueAt(26).slot == 0);
  expectNotes(cueAt(29), {92,80,83,85,83,80,78,80,83,85,83,80});
  expectNotes(cueAt(35), {75,76,78,80,78,76,87,76,78,80,78,76});
  expectNotes(cueAt(36), {88,76,78,80,78,76,90,76,78,80,78,76});
  std::puts("PASS: 41 Golden Hour cues, both endings, octave, tremolos, ties and release cues.");
}
