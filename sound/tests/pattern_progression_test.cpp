#include <cassert>
#include <cstdint>
#include <cstdio>
#include <initializer_list>
#include "../reed_bridge/SongChallenge.h"

using namespace beatblocks::song;
static unsigned count(uint16_t mask) { return __builtin_popcount(mask); }

struct Run {
  Game game;
  uint16_t physical = 0;
  uint32_t now = 0;

  void sample(uint32_t ms) { now += ms; game.tick(now, physical); }
  void reply(Result verdict = Result::None) {
    game.command(game.rev, true, true, now, game.seq, verdict, true);
  }
  void waitToDeadline() {
    while (game.due - now > 1000) { sample(1000); reply(); }
    sample(game.due - now);
  }
  void start(uint16_t layout, uint32_t seed, uint16_t occupied) {
    game.setLayout(layout);
    game.resetStream(seed);
    physical = occupied;
    sample(1); sample(dwellMs);
    game.command(1, true, true, now, game.seq, Result::None, false);
    assert(game.phase == Phase::Count && count(game.target) == 3);
    assert(game.target != (physical & layout & ~bottomSix));
    waitToDeadline(); reply();
    assert(game.phase == Phase::Play && game.round == 1);
  }
  void settle(uint16_t mask) { physical = mask; sample(1); sample(dwellMs); }
};

static void checkProgression(uint16_t layout, uint32_t seed, unsigned rounds) {
  Run run;
  run.start(layout, seed, uint16_t(seed));
  const uint16_t usable = layout & ~bottomSix;
  bool addedFourth = false, movedTwo = false;
  for (unsigned n = 2; n <= rounds; ++n) {
    const uint16_t previous = run.game.target;
    run.settle(previous | bottomSix);
    assert(run.game.decision == Result::Ok);
    run.reply(Result::Ok);
    const uint16_t next = run.game.target;
    assert(run.game.round == n && run.game.hits == n - 1);
    assert(playablePattern(next) && !(next & ~usable) && next != previous);
    const unsigned removed = count(previous & ~next), added = count(next & ~previous);
    if (n <= 4) {
      assert(count(next) == 3 && removed == 1 && added == 1);
    } else {
      assert(removed <= 2 && added <= 2);
      addedFourth |= removed == 0 && added == 1;
      movedTwo |= removed == 2 && added == 2;
      if (count(usable) >= 6) {
        const bool threeToFour = count(previous) == 3 && removed == 0 && added == 1;
        const bool fourToThree = count(previous) == 4 && removed == 2 && added == 1;
        assert(threeToFour || fourToThree || (removed == 2 && added == 2));
      }
    }
  }
  if (rounds >= 100) assert(addedFourth && movedTwo);
}

int main() {
  // Include every four-sensor calibration across both rows and both row extremes.
  for (unsigned mask = 1; mask <= UINT16_MAX; ++mask) {
    if ((mask & bottomSix) || !(mask & 255) || !(mask >> 8) || count(mask) != 4) continue;
    checkProgression(mask | bottomSix, mask, 16);
  }
  for (uint32_t seed = 1; seed <= 128; ++seed) {
    checkProgression(UINT16_MAX, seed, 110);
    checkProgression(0x010f, seed, 20);
    checkProgression(0x1f01, seed, 20);
    checkProgression(0x80ff, seed, 20);

    // Retry a run with the first draw of a cloned RNG already on the board.
    Run original;
    original.start(UINT16_MAX, seed, 0);
    const uint16_t predicted = original.game.target;
    Run occupied;
    occupied.start(UINT16_MAX, seed, predicted);
    assert(occupied.game.target != predicted);
    occupied.game.command(2, true, true, occupied.now, occupied.game.seq, Result::None, false);
    assert(occupied.game.target != predicted && count(occupied.game.target) == 3);
  }

  // Only three legal triples exist on this calibration. At a missed deadline
  // the old target, settled reeds, and still-moving reeds can be all different.
  Run edge;
  constexpr uint16_t layout = 0x0107;
  edge.start(layout, 29, 0);
  const uint16_t old = edge.game.target;
  uint16_t alternatives[2]{};
  unsigned used = 0;
  for (const uint16_t triple : {0x0103,0x0105,0x0106})
    if (triple != old) alternatives[used++] = triple;
  assert(used == 2);
  edge.settle(alternatives[0]);
  edge.waitToDeadline();
  assert(edge.game.decision == Result::Miss);
  edge.physical = alternatives[1];
  edge.sample(1);  // Move after the frozen deadline but before its acknowledgement.
  edge.reply(Result::Miss);
  assert(edge.game.target == alternatives[0]);
  edge.sample(1);
  assert(edge.game.decision == Result::None);
  edge.sample(dwellMs);
  assert(edge.game.decision == Result::None && edge.game.lives == 2);
  std::puts("PASS: gradual pattern difficulty, sparse calibration, occupied starts and moving retries.");
}
