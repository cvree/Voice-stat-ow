import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as module from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const { registerHooks } = module;

test('one scrim from start to forget, against a made-up Discord', { skip: !registerHooks && 'needs Node 22.15' }, () => {
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('./flow/run.mjs', import.meta.url))], { encoding: 'utf8', timeout: 60_000 });
  assert.match(run.stdout, /The whole evening worked/, `${run.stdout}\n${run.stderr}`);
});
