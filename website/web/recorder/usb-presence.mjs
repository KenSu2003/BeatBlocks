export const companionOrigin = 'http://127.0.0.1:8766';
const nativeBoard = {usbVendorId:0x303a, usbProductId:0x1001};
const storageKey = 'beatblocks-usb-adapter';

function isAdapter(port, adapter) {
  const info = port?.getInfo();
  return info && info.usbVendorId === adapter.usbVendorId && info.usbProductId === adapter.usbProductId;
}

// The browser only exposes granted devices. A new origin needs a board selection
// before an empty port list can tell us that a particular board is unplugged.
export function observeSerial(serial, storage, show) {
  let adapter = nativeBoard;
  let paired = false;
  let selected = null;
  let generation = 0;
  try {
    const saved = JSON.parse(storage?.getItem(storageKey) || 'null');
    if (Number.isInteger(saved?.usbVendorId) && Number.isInteger(saved?.usbProductId)) {
      paired = true;
      adapter = saved;
    }
  } catch { /* storage is optional */ }
  function select(port) {
    const info = port.getInfo();
    if (!Number.isInteger(info.usbVendorId) || !Number.isInteger(info.usbProductId)) return;
    generation++;
    paired = true;
    selected = port;
    adapter = {usbVendorId:info.usbVendorId, usbProductId:info.usbProductId};
    try { storage?.setItem(storageKey, JSON.stringify(adapter)); } catch { /* private browsing */ }
    show(port.connected === false ? 'disconnected' : 'connected');
  }
  async function refresh() {
    const version = ++generation;
    try {
      const ports = await serial.getPorts();
      if (version !== generation) return;
      if (selected && ports.includes(selected) && selected.connected !== false) {
        show('connected');
        return;
      }
      // Browsers can supply a fresh SerialPort object after re-enumeration.
      const candidates = ports.filter(port => port.connected !== false && isAdapter(port, adapter));
      if (candidates.length === 1) select(candidates[0]);
      else show(candidates.length === 0 && paired ? 'disconnected' : 'unknown');
    } catch { if (version === generation) show('unknown'); }
  }
  serial.addEventListener('connect', event => {
    const port = event.port || event.target;
    if (port === selected) { generation++; show('connected'); }
    else if (isAdapter(port, adapter)) void refresh();
  });
  serial.addEventListener('disconnect', event => {
    const port = event.port || event.target;
    if (port === selected) { generation++; show('disconnected'); }
    else if (isAdapter(port, adapter)) void refresh();
  });
  void refresh();
  return {select, refresh};
}

export function observeCompanion(show) {
  let stream;
  function start() {
    if (stream) return;
    stream = new EventSource(companionOrigin + '/usb/events');
    stream.onmessage = event => {
      if (['connected','disconnected','unknown'].includes(event.data)) show(event.data);
    };
    stream.onerror = () => show('unknown');
  }
  function stop() {
    stream?.close();
    stream = null;
    show('unknown');
  }
  window.addEventListener('pagehide', stop);
  window.addEventListener('pageshow', start);
  start();
}
