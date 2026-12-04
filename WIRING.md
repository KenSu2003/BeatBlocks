# BeatBlocks wiring

ESP32-S3 DevKitC-1. One common ground for the reeds, LEDs, tempo pot, and amp.

## Reed switches

16 normally-open reeds, two rows of eight. Each switch: GPIO ↔ reed ↔ GND. A magnet closes the switch and pulls the pin low.

| Step | Kick (top) | Snare (bottom) |
|------|------------|----------------|
| 0 | 4 | 15 |
| 1 | 5 | 16 |
| 2 | 6 | 17 |
| 3 | 7 | 18 |
| 4 | 10 | 8 |
| 5 | 11 | 3 |
| 6 | 12 | 46 |
| 7 | 13 | 9 |

Left to right: kick `4 5 6 7 10 11 12 13`, snare `15 16 17 18 8 3 46 9`.

GPIO 3 and GPIO 46 are strapping pins. They work as reeds after boot.

## Playhead LEDs

One LED per step, left to right. Each LED needs its own resistor on the anode. Cathodes share one ground.

GPIO → 220 Ω–1 kΩ → LED anode → LED cathode → GND

| Step | GPIO |
|------|------|
| 0 | 41 |
| 1 | 40 |
| 2 | 39 |
| 3 | 38 |
| 4 | 45 |
| 5 | 48 |
| 6 | 47 |
| 7 | 21 |

GPIO 45 is a strapping pin. If the board will not boot, disconnect that LED and reset.

## Tempo pot

10 kΩ pot. The wiper must stay on an ADC pin.

| Pot | ESP32-S3 |
|-----|----------|
| Outer | 3.3 V |
| Wiper | GPIO 14 |
| Outer | GND |

Use 3.3 V, not 5 V. If the tempo moves the wrong way, swap the two outer wires.

## Speaker

ESP32-S3 → MAX98357A → 4 Ω / 3 W speaker. The speaker connects only to the amp terminals.

| Amp | ESP32-S3 |
|-----|----------|
| BCLK | GPIO 2 |
| LRC | GPIO 42 |
| DIN | GPIO 1 |
| VIN | 5 V |
| GND | GND |

## Detail

- Reeds: `firmware/reed/WIRING.md`
- LEDs: `firmware/lighting/WIRING.md`
- Amp and tempo pot: `firmware/sound/WIRING.md`
