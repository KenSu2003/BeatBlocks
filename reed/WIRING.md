# BeatBlocks reed-switch wiring

Magnetic blocks over reed switches set kick/snare occupancy (len=8 each).
Target: feed the same `kick[]` / `snare[]` arrays used by `sound/reed_bridge`.

## Hardware (from parts list)

- 16× NO reed switches (2 rows × 8 steps)
- Magnets inside PLA tokens
- Direct GPIOs for the 16-switch smoke test (MCP23017 still an option later)
- `INPUT_PULLUP` for bench tests; prefer 10 kΩ pull-ups on the final board

## Do not reuse

| Function | GPIOs |
|----------|--------|
| I²S | **2** (BCLK), **42** (LRC), **1** (DIN) |
| Tempo pot | **14** |
| Playhead LEDs | **41, 40, 39, 38, 45, 48, 47, 21** |

## Default 16-reed wiring

Each reed: GPIO ↔ NO switch ↔ GND.

| Step | Kick GPIO | Snare GPIO |
|------|-----------|------------|
| 0 | 4 | 12 |
| 1 | 5 | 13 |
| 2 | 6 | 3 |
| 3 | 7 | 15 |
| 4 | 8 | 16 |
| 5 | 9 | 17 |
| 6 | 10 | 18 |
| 7 | 11 | 46 |

```bash
./reed/flash.sh full16
```

Serial prints `K[...]` / `S[...]` whenever occupancy changes.

## Assembled board calibration

The integrated sequencer reads a per-board layout from ESP32 preferences. This layout applies to local drum hits, USB row reports, Wi-Fi and new recordings. Each physical slot maps to one raw reed input. The first eight slots are the top row, read left to right, followed by the bottom row in the same order.

Send `RAW?` over USB to read the original 16 input bits while measuring the wiring. Send `LAYOUT?` to read the active slot order. On an empty board, `LAYOUT:<16 characters>` saves a measured order and applies it immediately. Digits `0` through `7` identify the eight default kick inputs in the table above. Characters `8` through `f` identify the default snare inputs. A dash marks a slot with no distinct reading. The default order is `0123456789abcdef`. Ordinary firmware updates retain the calibration.

### Bench board measured on 2 December 2026

The saved layout on this ESP32 is `01236789bcde4af5`. Each column below is a physical slot counted from the left, with the knob at the front.

| Row | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Top GPIO | 4 | 5 | 6 | 7 | 10 | 11 | 12 | 13 |
| Bottom GPIO | 15 | 16 | 17 | 18 | 8 | 3 | 46 | 9 |

Bottom slot 6 is sensitive to magnet placement. With the normal firmware, the switch on GPIO 3 stayed closed for 18 seconds with every other input open (USB raw mask `0x0400`). At 50 BPM the sequencer triggered four snare hits, all on step 6. Lifting the block ended the take. A WebKit replay of that take showed bottom 6 and played the snare sample four times.

On this enclosure the orange block missed the switch when centered in the sixth bottom pocket. It registered when shifted slightly toward slot 7, leaving a narrow strip of the pocket visible on the left. That placement held for 18.9 seconds. Marking the working edge on the lid makes it easier to place the block again.

In each kit the top and bottom rows play kick/snare, tom/clap, or woodblock/claves respectively. Previously saved takes retain the positions, instruments and hits the board reported at the time.

## Tempo pot (shared with sound)

Wiper → **GPIO 14** (3.3 V / GND on the outer pins).

## Smaller smoke tests

```bash
./reed/flash.sh single_reed   # GPIO 15 only
./reed/flash.sh triple_reed   # GPIO 4,5,6
```

## Rows

| Row | Steps | Maps to |
|-----|-------|---------|
| Kick (top) | 0–7 | `kick[8]` |
| Snare (bottom) | 0–7 | `snare[8]` |

## Build order

1. One reed + magnet smoke test
2. Triple reed + spacing check
3. Full 16 occupancy map
4. Merge occupancy into `reed_bridge` (audio + playhead)
