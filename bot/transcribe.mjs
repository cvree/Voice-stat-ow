// Runs the Python tools on finished recordings, one at a time.
import { spawn } from 'node:child_process';
import { constants, setPriority } from 'node:os';
import { join } from 'node:path';

function run(python, args, report, log) {
  return new Promise((done, fail) => {
    const child = spawn(python, ['-u', ...args], { env: { ...process.env, DISCORD_TOKEN: '', PYTHONIOENCODING: 'utf-8' }, windowsHide: true });
    // Below normal, so a game running at the same time keeps its frames.
    try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* It may have ended already. */ }
    let tail = '', part = '';
    child.stderr.setEncoding('utf8').on('data', text => { tail = (tail + text).slice(-2000); log(text.trimEnd()); });
    child.stdout.setEncoding('utf8').on('data', text => {
      const lines = (part + text).split('\n');
      part = lines.pop();
      for (const line of lines) {
        let event = null;
        try { event = JSON.parse(line); } catch { /* A library printed something of its own. */ }
        if (!event?.type) { if (line.trim()) log(line.trimEnd()); }
        else if (event.type === 'note') log(event.text);
        else report(event);
      }
    });
    child.once('error', fail);
    child.once('close', code => code === 0 ? done() : fail(new Error(tail.trim().split('\n').pop() || `It stopped with code ${code}`)));
  });
}

// from and to: seconds into the recording, for one map. Without them the whole recording is written down.
export function transcribe({ python, root, folder, out = 'comms.json', from = 0, to = null, model, words, report = () => {}, log = console.log }) {
  const stretch = [...(from ? ['--from', String(from)] : []), ...(to === null ? [] : ['--to', String(to)])];
  return run(python, [join(root, 'tools', 'transcribe.py'), folder, '-o', join(folder, out), '--model', model, '--progress', ...stretch, `--words=${words}`], report, log);
}

// Turns one map's debrief into sound: the coach's voice, with the players' own clips in between.
export function speak({ python, root, folder, n, voice, models, report = () => {}, log = console.log }) {
  return run(python, [join(root, 'tools', 'speak.py'), folder, '--script', join(folder, `coach-${n}.json`), '-o', join(folder, `coach-${n}.ogg`), '--voice', voice, '--models', models, '--progress'], report, log);
}

export function queue(work) {
  let last = Promise.resolve();
  return item => (last = last.then(() => work(item)).catch(e => console.error(e)));
}
