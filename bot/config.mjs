import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const here = dirname(fileURLToPath(import.meta.url));
export const root = resolve(here, '..');
export const envFile = join(here, '.env');
export const venv = join(here, '.venv');
export const python = process.platform === 'win32' ? join(venv, 'Scripts', 'python.exe') : join(venv, 'bin', 'python');

if (existsSync(envFile)) process.loadEnvFile(envFile);
const yes = name => /^(yes|true|1|on)$/i.test(process.env[name] || '');

function logFolder() {
  if (process.env.LOG_FOLDER) return process.env.LOG_FOLDER;
  const bases = [process.env.OneDrive && join(process.env.OneDrive, 'Documents'), join(homedir(), 'Documents')].filter(Boolean);
  return bases.map(b => join(b, 'Overwatch', 'Workshop')).find(existsSync) || null;
}

export const config = {
  token: process.env.DISCORD_TOKEN || '',
  data: process.env.DATA_FOLDER || join(here, 'data'),
  homeNetwork: yes('HOME_NETWORK'),
  postTranscript: yes('POST_TRANSCRIPT'),
  openBrowser: process.env.OPEN_BROWSER !== 'no',
  keepAudioDays: Number(process.env.KEEP_AUDIO_DAYS || 14),
  logFolder: logFolder(),
  model: process.env.MODEL || 'auto',
  words: process.env.TEAM_WORDS || '',
  coach: !/^(no|false|0|off)$/i.test(process.env.COACH || ''),
  coachVoice: process.env.COACH_VOICE || 'am_michael',
  port: Number(process.env.PORT || 4317)
};
