# BeatBlocks performance recorder

Open the [BeatBlocks demo room](https://is.gd/BeatBlocks) to visit the team’s board and recordings. To use another board, open its room link or use the connection button on the [recorder website](https://beatblocks-studio.netlify.app/). The browser remembers the last room you opened.

**Pair a new board.** With the Arduino ESP32 board package installed and the ESP32-S3 connected, run `MONITOR=0 ./firmware/sound/flash.sh recorder` from the repository root. Open the connection form in desktop Chrome or Edge, choose the USB board and enter its Wi-Fi settings. The [board quickstart](../README.md#run-recorder-and-song-challenge-with-a-board) includes a command for running the website locally against the same hosted room.

## Recording a take

The live board follows the blocks, LEDs and physical tempo as soon as the room receives board updates. Choose **Start recording** with any arrangement, including an empty board. The ESP32 timestamps block moves, steps, sound-bank changes and drum hits from then until **Stop & save**. Removing all blocks leaves the recording running through the silence.

Choose **Replay** beside a saved take. Drag **Playback position** to seek through its recorded board movements and instrument audio. The live board above it continues to show the physical instrument. **Delete** removes the selected take from the room after confirmation.

Under **Row sounds**, choose an instrument for each row and select **Apply**. The ESP32 changes both sounds at the next loop start after receiving the request. Each row can play Kick, Snare, Tom, Clap, Woodblock, Claves, Piano, Electric bass, Plucked guitar, Shaker, Bell, Guzheng (古筝), Pipa (琵琶), Erhu (二胡), Dizi (笛子), or Bianzhong (编钟). The pitched instruments play a fixed note. A recording preserves instrument changes, and replay follows them when you seek. Independent row sounds require the updated board firmware.

Choose **Rename & comment** beside a saved take to give it a name or add comments for others in the room. Clearing the name restores its original time-based label. Names and comments are available even when the board is offline.

With the paired ESP32 plugged into this Mac by USB, BeatBlocks uses the Mac’s internet connection. Switch the Mac to a guest network or a personal hotspot and open the same room. Complete any guest Wi-Fi sign-in on the Mac. The board sends its sensor readings, recordings and game messages through the cable and receives the website’s commands in return. The helper starts at login. When the USB relay is unavailable, a powered board retries its own saved Wi-Fi.

To install the helper on a Mac, connect the board, build the page, and run `bash mac-usb/install.sh` from `website/`. The firmware and helper both need USB relay support. The local Mac recorder reports whether the USB cable is connected. On the public site, **Board online** and **Board offline** reflect how recently the room received an update. A saved take can be replayed while the board is offline.

The backend stores takes in the room’s D1 database. A recording already started continues when the website closes. Open the room again to stop it. The board buffers unacknowledged events in memory through a Wi-Fi outage and retries them. Power loss discards events still in board RAM. If the buffer fills, the recorder reports the loss and excludes incomplete takes from the library. A firmware reset in the middle of a take also leaves it incomplete.

## Song Challenge

Choose **Song Challenge** in your board room and have four blocks ready. The first pattern uses three blocks. Through pattern four, two blocks can stay in place and one moves to a new slot. Later patterns can introduce a fourth block or ask you to move two. The recorder’s live simulator shows the actual blocks, both rows, the tempo dial and all eight LEDs. Gold dashed outlines mark the requested slots, a check marks a correct placement, and a cross marks an extra block to lift. The sealed board’s bottom slot 6 is excluded from targets and scoring because its sensor is unreliable.

Each arrangement gets a full sweep from LED 1 through LED 8. The board samples the tempo knob at the start of each sweep. A freshly placed block in a requested slot makes a soft woodblock click. Completing both rows queues a 编钟 (bianzhong) accent on the next beat of the melody. The next arrangement appears and the sweep starts again at LED 1. An incomplete arrangement at the end of the sweep costs one heart. The simulator briefly lists the slots that were missing or extra when the sweep ended. The third miss stays visible beside the final score and silences the board immediately. Returning from a network or viewer interruption gives the player a fresh sweep while the music continues.

Choose a **Song** before starting. *Golden Hour* follows the supplied piano score by shawnshawnshawn (JVKE, measures 36–71). *茉莉花 · Jasmine Flower* follows measures 1–16 of Orson Yang’s violin and piano arrangement at 60 BPM. The board plays the upper line of the three-measure piano introduction, then the violin melody. The 64-second excerpt repeats while the game is running. Use **Melody instrument** before or during play to change its sound while the board keeps its place in the score.

*We Will Rock You* (Queen) plays the supplied *Drum Exercise* on kick, snare and hi-hat. Each of the five four-bar exercises repeats once, for 40 played bars across measures 1–20. The arrangement uses about 82 BPM to fit the two-minute game. The sheet gives no tempo marking. The kit is fixed, and the tempo knob controls the LED sweep. This song requires board firmware that advertises track 2.

*Theme from Ant-Man* by Christopher Beck follows the oboe part in Michael Brown’s arrangement. Measures 17–34 alternate between 4/4 and 3/4 at about 129 BPM and repeat during the run. Choose any of the nine sounds under **Melody instrument** before or during play. This song requires board firmware that advertises track 3 or higher.

*Wakanda* by Ludwig Göransson plays both staves of the supplied 17-measure piano score in 4/4 at the printed 112 BPM. The final bass chord lasts one bar before the opening returns. The selected instrument plays the chords and bass together. The tempo knob controls the block-placement sweep. This score requires board firmware that advertises track 4 or higher.

*Avengers: Endgame Main Theme* by Alan Silvestri plays measures 1–27 of Toms Mucenieks’ piano arrangement. The opening figure starts at 116 BPM, slows to 112 BPM in measure 9, and reaches 92 BPM in measure 13. Both staves repeat from the opening during the challenge. Choose any of the nine melody instruments. The board must advertise track 5 or higher.

Each run lasts up to two minutes, measured by the ESP32 from the start of the three-second count-in. The **Game** clock keeps counting during a pause or reconnection. At 0:00 the board freezes the score and silences the melody, even mid-phrase. Losing the third heart ends a run early. Choose **Play again** for a fresh two minutes or **Recorder** to resume free play.

## Hosting

The Netlify frontend serves `website/public/index.html`. Run `node scripts/sync-demo.mjs` from `website/` to rebuild it from `web/` and `lib/`. The ESP32 and frontend use the same hosted room API and D1 database. Server endpoints live in `app/api/sessions/`, and the schema migrations live in `drizzle/`.

The short-link launcher is a separate Netlify site. Its production redirect uses the following `_redirects` rule, with `ROOM_ID` replaced during deployment by the room's 64-character ID. The launcher also keeps the previous invite path as a redirect to the same destination.

```text
/ https://beatblocks-studio.netlify.app/?track=0&view=game#room=ROOM_ID 302!
```

## Development

From `website/`, use Node.js 22.13.0 or newer. Run `npm run install:ci` and `npm run build`, then initialize a fresh local D1 database before starting the server.

```sh
for migration in drizzle/0*.sql; do
  node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --config dist/server/wrangler.json --local --persist-to .wrangler/state --file "$migration"
done
npm start
```

Open the URL printed by Wrangler (normally `http://127.0.0.1:8787`). A fresh local database starts with no rooms or recordings. Apply each migration once. The website entry point is `web/main.mjs`.

Run the website tests from `website/`. The sample test compares the checked-in firmware samples with the audio used for browser replay.

```sh
node --test tests/*.test.mjs
```

Run `./firmware/sound/tests/run.sh` from the repository root for the recorder and game firmware checks (requires a C++17 compiler and Node.js). If you change the sound catalog or synthesis, regenerate the firmware and browser samples together with `node scripts/generate-sound-sets.mjs` from `website/`.
