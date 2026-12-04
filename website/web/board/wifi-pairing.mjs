function roomFromInvite(value) {
  const room = new URLSearchParams(value.split('#').at(-1)).get('room');
  return /^[a-f0-9]{64}$/.test(room || '') ? room : null;
}

export function setupWifiPairing(sendLine) {
  const field = id => document.getElementById('wifi-' + id);
  let supported = false;
  let lastInvite = '';
  function updateInvite() {
    const current = roomFromInvite(location.hash);
    if (field('invite').value === lastInvite || !field('invite').value) {
      lastInvite = current ? 'https://beatblocks-playground.homerclare.chatgpt.site/#room=' + current : '';
      field('invite').value = lastInvite;
    }
  }
  field('form').addEventListener('submit', async event => {
    event.preventDefault();
    const room = roomFromInvite(field('invite').value.trim());
    if (!room) { field('state').textContent = 'Paste a valid Studio invite link.'; return; }
    const ssid = field('ssid').value, password = field('password').value;
    if (password && !ssid) { field('state').textContent = 'Enter the network name for this password.'; return; }
    try {
      await sendLine('WIFI:' + JSON.stringify(ssid ? {room,ssid,password} : {room}) + '\n');
      field('password').value = '';
    } catch (error) { field('state').textContent = error.message; }
  });
  field('off').addEventListener('click', () => sendLine('WIFI:OFF\n').catch(error => { field('state').textContent=error.message; }));
  return {
    updateInvite,
    open: () => supported && document.getElementById('wifi-settings').open,
    disconnect() {
      supported = false;
      field('pair').disabled = field('off').disabled = true;
      field('state').textContent = 'Connect the ESP32 with Wi-Fi firmware to pair it.';
      field('password').value = '';
    },
    receive(line) {
      if (!line.startsWith('NET ')) return false;
      supported = true;
      field('pair').disabled = field('off').disabled = false;
      field('state').textContent = line.slice(4).split(' HTTP=')[0];
      return true;
    }
  };
}
