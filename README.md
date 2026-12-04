# BeatBlocks

The ESP32 bench firmware is in `firmware/`. The Recorder and Song Challenge website is in [website/](website/README.md).

## Upload the bench firmware

Plug in the ESP32-S3. From the repo root:

```bash
./firmware/sound/flash.sh reed_bridge
```

That uploads the bench program for the reeds, playhead LEDs, tempo pot, and kick/snare audio. The serial monitor opens when the upload finishes. Press Ctrl-C to close it. For the firmware that pairs with the website, see [Run the website](#run-the-website).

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

## Run the website

Open the [team demo room](https://is.gd/BeatBlocks) for Song Challenge and Recorder. Saved recordings can be replayed while the board is offline. To record a new take or play a challenge, the room needs an online ESP32 running the [recorder and game firmware on the `website` branch](https://github.com/KenSu2003/BeatBlocks/tree/website/sound/reed_bridge).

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
