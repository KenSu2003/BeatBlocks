# BeatBlocks

The `development` branch contains the [ESP32-S3 Recorder and Song Challenge firmware](firmware/sound/recorder/) and its [website](website/README.md). Open the [team demo room](https://is.gd/BeatBlocks) to explore either tab or replay saved takes.

## Run Recorder and Song Challenge with a board

1. Check out `development`. Install Arduino CLI or the macOS Arduino IDE, plus the **esp32 by Espressif Systems** board package (tested with version 3.3.2).
2. Connect the ESP32-S3 with a USB data cable, close any serial monitor, and run this from the repository root:

   ```sh
   MONITOR=0 ./firmware/sound/flash.sh recorder
   ```

3. Serve the included website with Python 3:

   ```sh
   python3 -m http.server 8765 --bind 127.0.0.1 --directory website/public
   ```

4. Open [the local website](http://127.0.0.1:8765/) in desktop Chrome or Edge. Open the connection settings and choose the USB board. A paired board opens its saved room. For a new board, enter a 2.4 GHz Wi-Fi network and save the settings. When Recorder shows **Ready**, place a block and choose **Start recording**, or switch to **Song Challenge**. The page uses the same online room service as the firmware.

You can also pair the board on the [hosted website](https://beatblocks-studio.netlify.app/) and skip the Python server. To check the firmware build without a board, run `COMPILE_ONLY=1 ./firmware/sound/flash.sh recorder`.

## Upload the bench firmware

Plug in the ESP32-S3. From the repo root:

```bash
./firmware/sound/flash.sh reed_bridge
```

That uploads the bench program for the reeds, playhead LEDs, tempo pot, and kick/snare audio. The serial monitor opens when the upload finishes. Press Ctrl-C to close it. For recording and games, use the `recorder` sketch above.

To upload without the monitor:

```bash
MONITOR=0 ./firmware/sound/flash.sh reed_bridge
```

If the upload fails, hold BOOT, tap RESET, release BOOT, and run the command again.

Other sketches:

```bash
./firmware/reed/flash.sh full16          # reed map only, no audio
./firmware/lighting/flash.sh playhead    # LED chase only
```

## Run the bench grid

This flashes `reed_bridge` and serves a local click-grid:

```bash
./run.sh
```

Open http://127.0.0.1:8765 in Chrome or Edge, then choose **Connect ESP32**. Leave the serial monitor closed so the page can use the port.

## Run a local website and database for development

To run a separate local copy, start at the repository root with Node.js 22.13.0 or newer.

```bash
cd website
npm run install:ci
npm run build
for migration in drizzle/0*.sql; do
  node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --config dist/server/wrangler.json --local --persist-to .wrangler/state --file "$migration"
done
npm start
```

Open the address printed by Wrangler (normally `http://127.0.0.1:8787`). This server has its own local database. Run the migration loop once per new database. On later starts, run `npm start` from `website/`. See the [website guide](website/README.md) for pairing, playback, and testing.
