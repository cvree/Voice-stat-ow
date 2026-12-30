// Fitbit and Pixel Watch, through the Google Health API, from this browser straight to Google.
// Sign-in is Google's own token model for pages without a server: no secret, a token for about an hour, held in memory only.
import { asSleep, beatsByDay, nights, record } from './nights.js';

export const SOURCE = 'Fitbit';
const AUTH = 'https://www.googleapis.com/auth/googlehealth.';
export const SCOPES = { sleep: `${AUTH}sleep.readonly`, heart: `${AUTH}health_metrics_and_measurements.readonly` };
const API = 'https://health.googleapis.com/v4/users/me/dataTypes/';
const plain = (message, extra = {}) => Object.assign(new Error(message), { plain: true, ...extra });

const seconds = duration => Number(String(duration ?? '0s').replace('s', '')) || 0;
const dayOf = d => d?.year ? `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}` : null;
const num = v => v === undefined || v === null || v === '' || !(Number(v) > 0) ? null : Number(v);

/** Every page of one kind of data. */
export async function pages(type, filter, { token, get = fetch, size, signal, wait = ms => new Promise(r => setTimeout(r, ms)), most = 60 }) {
  const out = []; let next = '';
  for (let page = 0; page < most; page++) {
    const url = new URL(`${API}${type}/dataPoints:reconcile`);
    url.searchParams.set('filter', filter); url.searchParams.set('pageSize', size); if (next) url.searchParams.set('pageToken', next);
    let r;
    for (let go = 0; ; go++) {
      try { r = await get(url.href, { headers: { Authorization: `Bearer ${token}` }, signal, cache: 'no-store', referrerPolicy: 'no-referrer' }); }
      catch (e) { if (signal?.aborted) throw e; throw plain('Google could not be reached. Check your connection and try again.'); }
      if ((r.status === 429 || r.status >= 500) && go < 2) { await wait(Math.min(30, Number(r.headers?.get?.('retry-after')) || 2 ** go) * 1000); continue; }
      break;
    }
    if (r.status === 401) throw plain('Your Google sign-in has run out. Connect again.', { signIn: true });
    if (r.status === 403) throw plain('Google did not allow this. Your account may not be on the test list yet.', { denied: true });
    if (!r.ok) throw plain(`Google answered with an error (${r.status}). Try again later.`);
    const body = await r.json();
    out.push(...body.dataPoints || []);
    if (!(next = body.nextPageToken || '')) return out;
  }
  throw plain('Google sent more than this page can read.');
}

export function sleepParts(points) {
  return points.map(p => p.sleep).filter(s => s?.interval?.startTime && s.interval.endTime && !s.metadata?.nap).map(s => {
    const asleep = (s.stages || []).filter(x => ['LIGHT', 'DEEP', 'REM', 'ASLEEP'].includes(x.type));
    const minutes = num(s.summary?.minutesAsleep) ?? (asleep.length ? asleep.reduce((n, x) => n + (Date.parse(x.endTime) - Date.parse(x.startTime)) / 60e3, 0) : null);
    return { source: SOURCE, start: Date.parse(s.interval.startTime), end: Date.parse(s.interval.endTime), offset: seconds(s.interval.startUtcOffset) / 60, endOffset: seconds(s.interval.endUtcOffset) / 60, minutes: minutes ?? undefined, staged: s.type === 'STAGES' };
  });
}
/** Answers from Google -> {ready, beats} */
export function shape({ sleep = [], resting = [], hrv = [], beats = [] }) {
  const slept = nights(sleepParts(sleep)), rest = new Map(), vary = new Map(), offsets = new Map();
  for (const { dailyRestingHeartRate: r } of resting) if (dayOf(r?.date) && num(r.beatsPerMinute)) rest.set(dayOf(r.date), num(r.beatsPerMinute));
  for (const { dailyHeartRateVariability: v } of hrv) if (dayOf(v?.date) && num(v.averageHeartRateVariabilityMilliseconds)) vary.set(dayOf(v.date), Math.round(num(v.averageHeartRateVariabilityMilliseconds) * 10) / 10);
  const points = beats.map(p => p.heartRate).filter(h => h?.sampleTime?.physicalTime && num(h.beatsPerMinute)).map(h => {
    const ms = Date.parse(h.sampleTime.physicalTime); offsets.set(Math.floor(ms / 36e5), seconds(h.sampleTime.utcOffset) / 60);
    return [ms / 1000, num(h.beatsPerMinute)];
  });
  const days = [...new Set([...slept.keys(), ...rest.keys(), ...vary.keys()])].sort();
  return {
    source: SOURCE,
    ready: days.map(day => record(day, SOURCE, { sleep: slept.has(day) ? asSleep(slept.get(day)) : null, resting: rest.get(day), hrv: vary.get(day) })),
    beats: beatsByDay(points, ms => offsets.get(Math.floor(ms / 36e5)) ?? 0)
  };
}

/** since: a day. maps: [{from, to}] in ms. Heart rate is asked for during those maps only, never for the whole day. */
export async function readFitbit({ token, scope, since, maps = [], onProgress = () => {}, ...rest }) {
  const may = name => !scope || scope.split(' ').includes(SCOPES[name]), ask = { token, ...rest }, got = {};
  if (!may('sleep') && !may('heart')) throw plain('Google did not get a yes for sleep or heart rate, so there is nothing to show.');
  if (may('sleep')) got.sleep = await pages('sleep', `sleep.interval.civil_end_time >= "${since}"`, { ...ask, size: 25 });
  onProgress(.4);
  if (may('heart')) {
    got.resting = await pages('daily-resting-heart-rate', `daily_resting_heart_rate.date >= "${since}"`, { ...ask, size: 1000 }); onProgress(.55);
    got.hrv = await pages('daily-heart-rate-variability', `daily_heart_rate_variability.date >= "${since}"`, { ...ask, size: 1000 }); onProgress(.7);
    got.beats = [];
    for (const [i, m] of maps.entries()) {
      got.beats.push(...await pages('heart-rate', `heart_rate.sample_time.physical_time >= "${new Date(m.from).toISOString()}" AND heart_rate.sample_time.physical_time < "${new Date(m.to).toISOString()}"`, { ...ask, size: 10000 }));
      onProgress(.7 + .3 * (i + 1) / maps.length);
    }
  }
  onProgress(1);
  return { ...shape(got), missing: [!may('sleep') && 'sleep', !may('heart') && 'heart rate'].filter(Boolean) };
}

/* ---------- Signing in ---------- */
let loading, held = null;
/** Google's own sign-in script. Asked for only after the player opens the Fitbit step. */
export function loadGoogle() {
  return loading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => resolve(window.google.accounts.oauth2);
    s.onerror = () => { loading = null; s.remove(); reject(plain('Google sign-in did not load. A blocker may be stopping it.')); };
    document.head.append(s);
  });
}
/** Call it straight from a press, so the browser lets the window open. */
export function signIn(oauth, clientId) {
  return new Promise((resolve, reject) => {
    oauth.initTokenClient({
      client_id: clientId, scope: Object.values(SCOPES).join(' '), include_granted_scopes: false,
      callback: r => {
        if (r.error || !r.access_token) return reject(plain(r.error === 'access_denied' ? 'You said no on the Google page. Nothing was read.' : 'Google did not finish the sign-in. Try again.'));
        held = { token: r.access_token, scope: r.scope, until: Date.now() + Number(r.expires_in || 3600) * 1000 - 60e3 };
        resolve(held);
      },
      error_callback: e => reject(plain(e?.type === 'popup_failed_to_open' ? 'Your browser stopped the Google window. Allow it and try again.' : 'The Google window was closed. Nothing was read.'))
    }).requestAccessToken();
  });
}
export const signedIn = () => held && held.until > Date.now() ? held : null;
/** True when Google confirmed. False when there is no live token to take back, or Google did not answer. */
export async function revoke() {
  const h = signedIn(); held = null;
  if (!h) return false;
  let late;
  try { const oauth = await loadGoogle(); return await Promise.race([new Promise(done => oauth.revoke(h.token, r => done(!!r?.successful))), new Promise(done => { late = setTimeout(done, 8000, false); })]); } catch { return false; } finally { clearTimeout(late); }
}
