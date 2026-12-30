// A heart rate strap, or a watch that broadcasts, over Web Bluetooth.
/** Heart Rate Measurement (0x2A37) -> {bpm, contact: true|false|null when the device cannot tell, rr: [ms]} */
export function parseBeat(view) {
  if (view.byteLength < 2) return null;
  const flags = view.getUint8(0), wide = flags & 1;
  if (view.byteLength < (wide ? 3 : 2)) return null;
  const bpm = wide ? view.getUint16(1, true) : view.getUint8(1), rr = [];
  let at = wide ? 3 : 2;
  if (flags & 8) at += 2; // energy used, not needed
  if (flags & 16) for (; at + 2 <= view.byteLength; at += 2) rr.push(view.getUint16(at, true) / 1024 * 1000);
  return { bpm, contact: flags & 4 ? !!(flags & 2) : null, rr };
}

/**
 * onBeat({bpm, contact, rr, t}), onState('on'|'lost'|'off'), save(points): called about every 20 seconds.
 * onSave(null) after a save that worked, onSave(error) after one that did not. Beats that were not saved are tried again.
 * Saving hangs on the beats themselves and not on a timer, because browsers slow timers down in a hidden tab.
 */
export async function connectStrap({ bluetooth = navigator.bluetooth, onBeat, onState, onSave = () => {}, save, now = Date.now, wait = ms => new Promise(r => setTimeout(r, ms)), every = 20e3 }) {
  const device = await bluetooth.requestDevice({ filters: [{ services: ['heart_rate'] }] });
  let points = [], flushed = now(), stopped = false, saving = Promise.resolve();
  // One save at a time. Waiting for it means everything heard so far is either stored or reported.
  const flush = () => saving = saving.then(async () => {
    flushed = now(); if (!points.length) return;
    const mine = points; points = [];
    try { await save(mine); } catch (e) { points = [...mine, ...points]; onSave(e); return; }
    onSave(null);
  });
  const heard = e => {
    const b = parseBeat(e.target.value), t = now();
    if (!b || stopped) return;
    const ok = b.contact !== false && b.bpm >= 25 && b.bpm <= 250;
    if (ok && Math.round(t / 1000) !== points.at(-1)?.[0]) points.push([Math.round(t / 1000), b.bpm]);
    onBeat({ ...b, ok, t });
    if (t - flushed >= every) { flushed = t; flush(); }
  };
  let line = null;
  const listen = async () => {
    const server = await device.gatt.connect(), service = await server.getPrimaryService('heart_rate');
    line?.removeEventListener('characteristicvaluechanged', heard);
    line = await service.getCharacteristic('heart_rate_measurement');
    line.addEventListener('characteristicvaluechanged', heard);
    await line.startNotifications();
    if (stopped) device.gatt.disconnect(); else onState('on');
  };
  const lost = async () => {
    if (stopped) return;
    onState('lost'); await flush();
    for (let i = 0; i < 6 && !stopped; i++) { await wait(Math.min(30, 2 ** i) * 1000); if (stopped) return; try { return await listen(); } catch { /* out of range: try again */ } }
    if (!stopped) { stopped = true; await flush(); onState('off'); }
  };
  device.addEventListener('gattserverdisconnected', lost);
  try { await listen(); } catch (e) { stopped = true; device.gatt.disconnect(); throw e; }
  return { name: device.name || 'Heart rate strap', flush, async stop() { stopped = true; device.removeEventListener('gattserverdisconnected', lost); line?.removeEventListener('characteristicvaluechanged', heard); if (device.gatt.connected) device.gatt.disconnect(); await flush(); onState('off'); } };
}
