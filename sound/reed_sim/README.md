# BeatBlocks recorder on the bench

This directory serves the same recorder interface as the published site. From the repository root:

```sh
MONITOR=0 ./sound/flash.sh reed_bridge
./sound/reed_sim/serve.sh
```

Open [the local recorder](http://127.0.0.1:8765/) in desktop Chrome or Edge. Choose **Connect board** to open the ESP32's room and configure Wi-Fi if needed. A take starts on the first physical placement and ends on the last removal. **Replay** plays the saved performance through the laptop and animates both rows.

The recorder and published version share the same room database. See [recorder setup](../../software/README.md) for pairing and local backend development.
