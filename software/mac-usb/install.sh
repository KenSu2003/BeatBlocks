#!/bin/bash
# Install and pair the recorder's loopback USB observer for the current Mac user.
set -euo pipefail
cd "$(dirname "$0")"
support="$HOME/Library/Application Support/BeatBlocks USB"
label=org.beatblocks.usb-recorder
plist="$HOME/Library/LaunchAgents/$label.plist"
domain="gui/$(id -u)"
tempdir="$(mktemp -d)"
trap 'rm -rf "$tempdir"' EXIT
umask 077
node_bin="$(command -v node)"
/usr/bin/cc -Wall -Wextra -Werror -framework IOKit -framework CoreFoundation watch.c -o "$tempdir/usb-watch"
if [[ $# -gt 1 ]]; then echo 'Usage: install.sh [USB-serial-number]' >&2; exit 2; fi
serial="${1:-}"
if [[ -z "$serial" && -s "$support/paired-serial" ]]; then serial="$(cat "$support/paired-serial")"; fi
if [[ -z "$serial" ]]; then
  "$tempdir/usb-watch" --list > "$tempdir/devices"
  if [[ "$(wc -l < "$tempdir/devices")" -ne 1 ]]; then
    echo 'Connect one ESP32-S3 to pair it, or specify its USB serial number.' >&2
    exit 1
  fi
  serial="$(cat "$tempdir/devices")"
fi
mkdir -p "$support" "$(dirname "$plist")"
cp ../public/index.html "$tempdir/index.html"
cp server.mjs relay.py "$tempdir/"
printf '%s\n' "$serial" > "$tempdir/paired-serial"
/usr/bin/python3 - "$tempdir/agent.plist" "$label" "$node_bin" "$support/server.mjs" "$serial" <<'PY'
import plistlib, sys
path, label, *args = sys.argv[1:]
with open(path, 'wb') as dest:
    plistlib.dump(dict(Label=label, ProgramArguments=args, RunAtLoad=True, KeepAlive=True), dest)
PY
# Stage replacements next to their targets so an open page sees a complete file.
replace_file() {
  local source="$1" target="$2" mode="$3" staged
  staged="$(mktemp "$target.XXXXXX")"
  install -m "$mode" "$source" "$staged"
  mv -f "$staged" "$target"
}
runtime_changed=false
for file in usb-watch index.html server.mjs relay.py paired-serial; do
  if cmp -s "$tempdir/$file" "$support/$file"; then continue; fi
  mode=600
  if [[ "$file" = usb-watch ]]; then mode=700; fi
  replace_file "$tempdir/$file" "$support/$file" "$mode"
  if [[ "$file" != index.html ]]; then runtime_changed=true; fi
done

job="$domain/$label"
registered() { /bin/launchctl print "$job" >/dev/null 2>&1; }
if ! cmp -s "$tempdir/agent.plist" "$plist"; then
  replace_file "$tempdir/agent.plist" "$plist" 600
  if registered; then
    /bin/launchctl bootout "$job"
    for ((n=0; n<40; n++)); do
      if ! registered; then break; fi
      sleep 0.15
    done
    if registered; then echo 'Timed out unloading the previous USB observer.' >&2; exit 1; fi
  fi
fi
if ! registered; then
  # launchd may still be retiring the previous job after bootout has returned.
  loaded=false
  for ((n=0; n<32; n++)); do
    if /bin/launchctl bootstrap "$domain" "$plist" 2>"$tempdir/bootstrap-error"; then loaded=true; break; fi
    if registered; then loaded=true; break; fi
    sleep 0.2
  done
  if ! "$loaded"; then cat "$tempdir/bootstrap-error" >&2; exit 1; fi
elif "$runtime_changed"; then
  /bin/launchctl kickstart -k "$job"
fi
/usr/bin/python3 - <<'PYTHON'
import http.client, time
for attempt in range(30):
    conn = http.client.HTTPConnection('127.0.0.1', 8766, timeout=1)
    try:
        conn.request('GET', '/usb/events')
        response = conn.getresponse()
        if response.status == 200 and response.getheader('Content-Type') == 'text/event-stream':
            response.readline()  # SSE reconnect interval
            if response.readline().strip() in (b'data: connected', b'data: disconnected'):
                break
    except (OSError, http.client.HTTPException):
        pass
    finally:
        conn.close()
    time.sleep(0.15)
else:
    raise SystemExit('The USB observer did not return a board status on port 8766.')
PYTHON
echo 'BeatBlocks recorder installed at http://127.0.0.1:8766/'
