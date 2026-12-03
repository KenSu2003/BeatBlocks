#include <array>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <initializer_list>
#include "../reed_bridge/JasmineFlowerChart.h"

using beatblocks::song::jasmine::notes;

struct Attack {
  uint8_t tick;
  uint8_t midi;
};

// Use written bar numbers and individual onsets so this also checks every hold.
static void expectBar(unsigned bar, std::initializer_list<Attack> attacks) {
  std::array<uint8_t, 16> expected{};
  for (const auto attack : attacks) expected.at(attack.tick) = attack.midi;
  for (unsigned tick = 0; tick < expected.size(); ++tick)
    assert(notes[bar - 1][tick] == expected[tick]);
}

int main() {
  static_assert(sizeof(notes) == 16 * 16 && sizeof(notes[0]) == 16);
  // Two groups of four eighths in each piano bar, then one whole-note chord.
  expectBar(1, {{0,83},{2,86},{4,86},{6,83},{8,83},{10,86},{12,86},{14,83}});
  expectBar(2, {{0,90},{2,86},{4,81},{6,78},{8,78},{10,76},{12,71},{14,69}});
  expectBar(3, {{0,74}});

  // The violin enters on the fourth measure and repeats its opening two bars.
  for (const unsigned bar : {4,6})
    expectBar(bar, {{0,66},{4,66},{6,69},{8,71},{10,74},{12,74},{14,71}});
  for (const unsigned bar : {5,7}) expectBar(bar, {{0,69},{4,69},{6,71},{8,69}});
  expectBar(8, {{0,69},{4,69},{8,69},{12,66},{14,69}});
  expectBar(9, {{0,71},{4,74},{5,71},{8,69}});  // D5 grace on the second beat.
  expectBar(10, {{0,66},{4,64},{6,66},{8,69},{12,66},{14,64}});
  expectBar(11, {{0,62},{4,62},{6,64},{8,62}});
  expectBar(12, {{0,66},{2,64},{4,62},{6,66},{8,64},{14,66}});
  expectBar(13, {{0,69},{4,71},{6,74},{8,69}});
  for (const unsigned bar : {14,16})
    expectBar(bar, {{0,64},{6,66},{8,62},{10,64},{12,62},{14,59}});
  expectBar(15, {{0,57},{8,59},{12,62}});
  std::puts("PASS: 16 Jasmine Flower measures, piano opening, violin lead, grace and written holds.");
}
