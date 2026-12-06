/**
 * `pnpm check` 的安靜版：每一步只印一行，失敗才印那一步最後幾十行。
 * 步驟直接讀 package.json 的 check，兩邊不會各寫各的。
 */
/* global process, URL */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const say = (line) => process.stdout.write(`${line}\n`);
const root = new URL('..', import.meta.url);
const { scripts } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
const steps = [...scripts.check.matchAll(/pnpm run (\S+)/g)].map((match) => match[1]);

for (const step of steps) {
  const started = Date.now();
  const run = spawnSync('pnpm', ['run', step], { cwd: root, encoding: 'utf8' });
  const output = `${run.stdout}${run.stderr}`;
  const seconds = Math.round((Date.now() - started) / 1000);
  const tests = [...output.matchAll(/Tests +(\d+) passed/g)].map((match) => match[1]);
  const detail = tests.length > 0 ? `，測試 ${tests.join('＋')}` : '';
  say(`${run.status === 0 ? '✓' : '✗'} ${step}（${seconds}s${detail}）`);
  if (run.status !== 0) {
    say(output.trimEnd().split('\n').slice(-40).join('\n'));
    process.exit(1);
  }
}
