// Reads faces off the page's own thread, so nothing on screen stutters. A plain worker, because the runtime loads itself with importScripts.
const ready = import('./engine.js').then(m => m.localReader());
ready.then(() => postMessage({ ready: true }), e => postMessage({ failed: String(e?.message || e) }));
onmessage = async ({ data }) => {
  const { id, frame, width, height, t } = data;
  try { postMessage({ id, sample: (await ready).read(frame, width, height, t) }); }
  catch (e) { postMessage({ id, error: String(e?.message || e) }); }
  finally { frame.close(); }
};
