# BeatBlocks

Two parts: the ESP32 firmware in `firmware/`, and the recorder site in `website/`.

## Upload the firmware

Plug in the ESP32-S3. From the repo root:

```bash
./firmware/sound/flash.sh reed_bridge
```

That uploads the full board program: reeds, playhead LEDs, tempo pot, and kick/snare audio. The serial monitor opens when the upload finishes. Press Ctrl-C to close it.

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

From `website/`, with Node 22 or newer:

```bash
npm run install:ci
npm run build
for migration in drizzle/0*.sql; do
  node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --config dist/server/wrangler.json --local --persist-to .wrangler/state --file "$migration"
done
npm start
```

Run the migration loop once for a new local database. The site is the recorder and Song Challenge. The published copy is https://beatblocks-studio.netlify.app/.
