// The Twitch broadcast of one fight, and the second it is on.
// Nothing is asked of Twitch until open() is called. Twitch does not allow anything drawn over its player.
const SCRIPT = 'https://player.twitch.tv/js/embed/v1.js';
let loading = null;

function script() {
  if (window.Twitch?.Player) return Promise.resolve();
  return loading ??= new Promise((ok, no) => {
    const s = document.createElement('script');
    const late = setTimeout(() => s.onerror(), 10000);
    s.src = SCRIPT;
    s.onload = () => { clearTimeout(late); window.Twitch?.Player ? ok() : no(new Error('Twitch did not start')); };
    s.onerror = () => { clearTimeout(late); s.remove(); loading = null; no(new Error('Twitch could not be reached')); };
    document.head.append(s);
  });
}

const stamp = t => `${Math.floor(t / 3600)}h${Math.floor(t / 60) % 60}m${Math.floor(t % 60)}s`;
export const link = (video, at) => `https://www.twitch.tv/videos/${video}?t=${stamp(at)}`;

/** Returns { time(), pause(), close() }. time() is the video's second, or null while it is not moving. */
export async function open(box, video, at) {
  await script();
  if (!box.isConnected) return null;
  const slot = document.createElement('div');
  slot.id = `twitch-${Math.random().toString(36).slice(2)}`;
  box.replaceChildren(slot);
  const player = new window.Twitch.Player(slot.id, { video: `v${video}`, time: stamp(at), parent: [location.hostname], width: '100%', height: '100%', autoplay: true, muted: true });
  let moving = false, last = 0, seen = 0, raw = null;
  const T = window.Twitch.Player;
  player.addEventListener(T.PLAYING, () => { moving = true; raw = null; });
  for (const stop of [T.PAUSE, T.ENDED]) player.addEventListener(stop, () => { moving = false; });
  return {
    time() {
      if (!moving) return null;
      const now = performance.now();
      if (now - seen > 200) {                 // Twitch updates its clock now and then: run on between readings
        const r = player.getCurrentTime();
        seen = now;
        if (r !== raw) { raw = r; last = now; }
      }
      // An advert or a buffering video leaves the clock where it was, or before the fight.
      return raw === null || raw < at - 5 ? null : raw + Math.min(2, (now - last) / 1000);
    },
    pause() { try { player.pause(); } catch { /* already gone */ } },
    close() { moving = false; try { player.destroy?.(); } catch { /* already gone */ } box.replaceChildren(); }
  };
}
