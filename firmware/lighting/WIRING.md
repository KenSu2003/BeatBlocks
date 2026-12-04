# BeatBlocks lighting wiring

## Playhead LEDs (8 steps)

One LED per step column. Light the current step while the sequencer runs.

Each LED: **GPIO → 220 Ω–1 kΩ resistor → LED anode → LED cathode → GND**

| Step | ESP32 GPIO |
|------|------------|
| 0 | 41 |
| 1 | 40 |
| 2 | 39 |
| 3 | 38 |
| 4 | 45 |
| 5 | 48 |
| 6 | 47 |
| 7 | 21 |

Chase order: **41 → 40 → 39 → 38 → 45 → 48 → 47 → 21**

Pins already used by sound (do not reuse):

- I²S: GPIO 2 (BCLK), 42 (LRC), 1 (DIN)
- Tempo pot: GPIO 14

Note: GPIO **45** is a strapping pin — OK after boot for an LED; if boot acts weird, leave that LED disconnected during reset.

## Flash playhead chase test

```bash
MONITOR=0 ./firmware/lighting/flash.sh playhead
```

## Combined with sound

Playhead LEDs are also driven by `firmware/sound/reed_bridge` while audio plays:

```bash
MONITOR=0 ./firmware/sound/flash.sh reed_bridge
./firmware/sound/reed_sim/serve.sh
```

## Occupancy LEDs (later)

Up to 16 LEDs under kick/snare slots — prefer MCP23017 with the reed grid.
