# BeatBlocks

The ESP32 holds one program. The last sketch you upload is the one that runs. Both sketches stay in this repo. Pin numbers are in [WIRING.md](WIRING.md).

## Online mode

Use this when the board should talk to the website: recording, Song Challenge, or a saved room. The sketch is `recorder`.

Plug in the ESP32-S3 and close any serial monitor. From the repo root:

```bash
MONITOR=0 ./firmware/sound/flash.sh recorder
```

Then open the site in desktop Chrome or Edge:

https://beatblocks-studio.netlify.app/

Or serve the copy in this repo:

```bash
python3 -m http.server 8765 --bind 127.0.0.1 --directory website/public
```

Open http://127.0.0.1:8765. In the connection settings, choose the USB board. A paired board opens its saved room. For a new board, enter a 2.4 GHz Wi-Fi network and save it. When the page shows **Ready**, place a block and choose **Start recording**, or switch to **Song Challenge**.

## Offline mode

Use this when the board runs on its own: reeds, playhead LEDs, tempo pot, kick, and snare, with the local grid. The sketch is `reed_bridge`.

```bash
MONITOR=0 ./firmware/sound/flash.sh reed_bridge
./firmware/sound/reed_sim/serve.sh
```

Open http://127.0.0.1:8765 in Chrome or Edge and choose **Connect ESP32**. Stop the other server first if it is already using that port.

`./run.sh` flashes `reed_bridge` and starts that same grid.

Leave `recorder` on the chip for normal use with the site. Flash `reed_bridge` when you want this local grid instead.

## If the upload fails

Hold BOOT, tap RESET, release BOOT, and run the flash command again.

Other sketches:

```bash
./firmware/reed/flash.sh full16          # reed map only, no audio
./firmware/lighting/flash.sh playhead    # LED chase only
```
