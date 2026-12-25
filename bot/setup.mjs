// First start: checks Python, installs the speech tools, asks for the bot token. Later starts skip what is done.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { envFile, python, root, venv } from './config.mjs';

const run = (file, args) => spawnSync(file, args, { stdio: 'inherit' }).status === 0;
const works = (file, args) => { try { return execFileSync(file, args, { stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch { return null; } };
function stop(message) { console.error(`\n${message}`); process.exit(1); }

const NO_PYTHON = 9; // start.bat installs Python when it sees this.
const wanted = [join(root, 'tools', 'requirements.txt')];
const gpu = process.platform === 'win32' && works('nvidia-smi', ['-L']);
if (gpu) wanted.push(join(root, 'bot', 'requirements-nvidia.txt'));
const stamp = wanted.map(f => readFileSync(f, 'utf8')).join('\n');
const done = join(venv, 'installed.txt');

if (!existsSync(python) || !existsSync(done) || readFileSync(done, 'utf8') !== stamp) {
  // The speech tools come ready-made for these versions only. A PC with a newer Python needs an older one beside it.
  const check = ['-c', 'import sys; assert (3, 10) <= sys.version_info[:2] <= (3, 14) and sys.maxsize > 2**32; print(sys.executable)'];
  const found = [...['3.13', '3.12', '3.14', '3.11', '3.10'].map(v => ['py', [`-${v}`]]), ['python3', []], ['python', []]].find(([file, first]) => works(file, [...first, ...check]));
  if (!found) {
    console.error('\nThe speech tools need 64-bit Python 3.13.');
    process.exit(NO_PYTHON);
  }
  console.log(`Installing the speech tools.${gpu ? ' NVIDIA card found, so this downloads about 1.3 GB.' : ''}`);
  if (!run(found[0], [...found[1], '-m', 'venv', venv])) stop('Could not set up Python.');
  if (!run(python, ['-m', 'pip', 'install', '--disable-pip-version-check', ...wanted.flatMap(f => ['-r', f])])) stop('Could not install the speech tools. Check your internet connection and start again.');
  writeFileSync(done, stamp);
}

if (!run(process.execPath, [join(root, 'scripts', 'build.mjs')])) stop('Could not build Fight Room.');

if (!process.env.DISCORD_TOKEN) {
  if (!process.stdin.isTTY) stop('No bot token. Put DISCORD_TOKEN in bot/.env.');
  console.log(`
Now connect it to Discord. This is free and only needed once.
1. Open https://discord.com/developers/applications and press New Application.
2. Open Bot on the left, press Reset Token, and copy the token.
3. Paste it here. Nobody else should ever see it.
`);
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  const token = (await ask.question('Token: ')).trim();
  ask.close();
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) stop('That does not look like a bot token. Start again and paste the whole thing.');
  const before = existsSync(envFile) ? readFileSync(envFile, 'utf8').replace(/^DISCORD_TOKEN=.*\r?\n?/m, '') : '';
  writeFileSync(envFile, `DISCORD_TOKEN=${token}\n${before}`, { mode: 0o600 });
}
