// Runs tools/transcribe.py on finished sessions, one at a time.
import { spawn } from 'node:child_process';
import { constants, setPriority } from 'node:os';
import { join } from 'node:path';

export function transcribe({ python, root, folder, model, words, log = console.log }) {
  return new Promise((done, fail) => {
    const args = ['-u', join(root, 'tools', 'transcribe.py'), folder, '-o', join(folder, 'comms.json'), '--model', model, `--words=${words}`];
    const child = spawn(python, args, { env: { ...process.env, DISCORD_TOKEN: '', PYTHONIOENCODING: 'utf-8' }, windowsHide: true });
    // Below normal, so a game running at the same time keeps its frames.
    try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* It may have ended already. */ }
    let tail = '';
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => { tail = (tail + text).slice(-2000); log(text.trimEnd()); });
    child.once('error', fail);
    child.once('close', code => code === 0 ? done() : fail(new Error(tail.trim().split('\n').pop() || `Transcriber stopped with code ${code}`)));
  });
}

export function queue(work) {
  let last = Promise.resolve();
  return item => (last = last.then(() => work(item)).catch(e => console.error(e)));
}
