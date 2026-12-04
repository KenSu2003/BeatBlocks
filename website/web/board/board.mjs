import { SOUND_SETS } from '../../lib/sound-catalog.mjs';
import { setupWifiPairing } from './wifi-pairing.mjs';
import { KitControl } from './kit-control.mjs';
import { createMatchPanel } from '../game/match-panel.mjs';

export function createBoard() {
  const matchPanel = createMatchPanel();
  let gameMode = false;
  let currentView;
  const STEPS = 8;
  const kick = [1, 0, 0, 0, 1, 0, 0, 0];
  const snare = [0, 0, 1, 0, 0, 0, 1, 0];

  let port = null;
  let writer = null;
  let reader = null;
  let readLoop = null;
  let writes = Promise.resolve();
  let connecting = false;
  const kit = new KitControl();
  const kitSelect = document.getElementById('usb-sound-set');
  function drawKit() {
    kitSelect.disabled = !writer || !kit.supported;
    kitSelect.value = kit.pending || kit.active;
    const names=SOUND_SETS[kit.active].names;
    document.getElementById('top-label').textContent=names[0];
    document.getElementById('bottom-label').textContent=names[1];
    document.querySelectorAll('.cell').forEach(cell=>cell.setAttribute('aria-label',names[Number(cell.dataset.row)]+' position '+(Number(cell.dataset.index)+1)));
    document.getElementById('kit-status').textContent = !writer ? 'Connect to read the board’s sound set.' : !kit.supported ? 'Reading sound set. Use the updated reed_bridge firmware.' : 'Active: '+SOUND_SETS[kit.active].label+(kit.pending?' · '+SOUND_SETS[kit.pending].label+' queued for the next loop':'');
  }
  async function sendLine(line) {
    if(!writer)throw new Error('Board disconnected.');
    const target=writer;
    writes=writes.then(()=>{if(target!==writer)throw new Error('Board disconnected.');return target.write(new TextEncoder().encode(line));});
    try { await writes; } catch(error) { writes=Promise.resolve();throw error; }
  }
  const wifi=setupWifiPairing(sendLine);
  function handleError(error) { setStatus(error.message||String(error)); }
  kitSelect.addEventListener('change',async()=>{
    try { await sendLine(kit.command(kitSelect.value));drawKit(); }
    catch(error){kit.pending=null;drawKit();handleError(error);}
  });

  const statusEl = document.getElementById("status");
  const connectBtn = document.getElementById("connect");
  const clearBtn = document.getElementById("usb-clear");

  function setStatus(text) {
    statusEl.textContent = text;
  }

  function buildRow(id, values, kind) {
    const row = document.getElementById(id);
    for (let i = 0; i < STEPS; i++) {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = `cell ${kind}` + (values[i] ? " on" : "");
      cell.setAttribute("aria-pressed", String(Boolean(values[i])));
      cell.dataset.index = String(i);
      cell.dataset.row = kind === "kick" ? "0" : "1";
      cell.addEventListener("click", () => {
        values[i] = values[i] ? 0 : 1;
        cell.setAttribute("aria-pressed", String(Boolean(values[i])));
        cell.classList.toggle("on", values[i] === 1);
        if (writer) sendPattern().catch(handleError);
      });
      row.appendChild(cell);
    }
  }

  function patternLine() {
    return `P:${kick.join(",")};${snare.join(",")}\n`;
  }

  async function sendPattern() {
    if (!writer) {
      setStatus("Not connected.");
      return;
    }
    const line = patternLine();
    await sendLine(line);
    setStatus(`Sent ${line.trim()}`);
  }

  const emptyPattern = 'P:0,0,0,0,0,0,0,0;0,0,0,0,0,0,0,0\n';
  let queryInFlight = false;
  async function queryBoard() {
    if (!port || !writer || queryInFlight || !gameMode) return;
    queryInFlight = true;
    try { await sendLine('Q\n'); } catch (error) { handleError(error); }
    finally { queryInFlight = false; }
  }

  function setView(view) {
    wifi.updateInvite();
    const nextGame = view === 'game';
    if (view === currentView) return;
    const wasGame = gameMode;
    gameMode = nextGame;
    currentView = view;
    document.getElementById('hardware-panel').hidden = view === 'studio';
    document.getElementById('challenge').hidden = !gameMode;
    document.getElementById('sequencer-panel').hidden = view !== 'board';
    if (wasGame !== nextGame) {
      matchPanel.reset(writer ? 'Reading the physical sensors…' : 'Connect your board to read the magnets.');
      if (writer) {
        sendLine(gameMode ? emptyPattern : patternLine()).catch(handleError);
        setStatus('Connected.');
        if (gameMode) queryBoard();
      }
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (gameMode && document.hidden) matchPanel.reset('Game stopped while the tab was hidden.');
  });
  setInterval(() => { if (!document.hidden && gameMode && writer) queryBoard(); }, 350);
  setInterval(() => { if (!document.hidden && writer && currentView==='board' && wifi.open())sendLine('NET?\n').catch(handleError); }, 2500);
  setInterval(() => { if (!document.hidden && gameMode && writer) matchPanel.tick(); }, 100);

  async function disconnect() {
    matchPanel.reset('Board disconnected. Connect your board to play.');
    const closingPort=port;port=null;
    try { if(reader)await reader.cancel(); }catch{}
    try { if(readLoop)await readLoop; }catch{}
    reader=null;readLoop=null;
    try { await writes; }catch{}
    try { if(writer)writer.releaseLock(); }catch{}
    writer=null;writes=Promise.resolve();
    try { if(closingPort)await closingPort.close(); }catch{}
    wifi.disconnect();kit.disconnected();drawKit();connectBtn.textContent='Connect ESP32';setStatus('Disconnected.');
  }

  async function connect() {
    if(connecting)return;
    if(!('serial' in navigator)){setStatus('For USB, open this site in desktop Chrome or Edge.');return;}
    connecting=true;connectBtn.disabled=true;
    try {
      if(port){await disconnect();return;}
      port=await navigator.serial.requestPort();await port.open({baudRate:115200});
      writer=port.writable.getWriter();reader=port.readable.getReader();
      const device=port,deviceReader=reader,decoder=new TextDecoder();
      readLoop=(async()=>{
        let buffer='';
        try {
          while(port===device){
            const {value,done}=await deviceReader.read();if(done)break;
            buffer+=decoder.decode(value,{stream:true});
            const lines=buffer.split('\n');buffer=lines.pop()||'';
            for (const line of lines) {
              if (port !== device) break;
              const text = line.trim();
              if (gameMode && !document.hidden) matchPanel.receive(text);
              if (wifi.receive(text)) continue;
              if (kit.receive(text)) drawKit();
              else if (text && (!gameMode || text.startsWith('ERR'))) setStatus(text);
            }
          }
        } finally {deviceReader.releaseLock();}
      })();
      readLoop.catch(handleError).finally(()=>{if(port===device)disconnect().catch(handleError);});
      connectBtn.textContent='Disconnect';setStatus('Connected.');drawKit();
      await sendLine('Q\n');
      await sendLine(gameMode ? emptyPattern : patternLine());
    }catch(error){await disconnect();setStatus('Connect failed: '+(error.message||error));}
    finally{connecting=false;connectBtn.disabled=false;}
  }

  buildRow("kick-row", kick, "kick");
  buildRow("snare-row", snare, "snare");
  drawKit();

  connectBtn.addEventListener("click", connect);
  clearBtn.addEventListener("click", () => {
    for (let i = 0; i < STEPS; i++) {
      kick[i] = 0;
      snare[i] = 0;
    }
    document.querySelectorAll(".cell").forEach((cell) => { cell.classList.remove("on"); cell.setAttribute("aria-pressed","false"); });
    if (writer) sendPattern().catch(handleError);
  });
  return { setView };
}
