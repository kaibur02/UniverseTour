/** Collect the critics' JSON verdicts into one table: node tools/scores.mjs shots/panel/<name> */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const panel = {};
for (const c of readdirSync(dir)) {
  const file = join(dir, c, 'review.md');
  if (!existsSync(file)) continue;
  const text = readFileSync(file, 'utf8');
  const block = [...text.matchAll(/```json\s*([\s\S]*?)```/g)].pop()?.[1] ?? text.match(/\[\s*\{[\s\S]*\}\s*\]/)?.[0];
  if (!block) { console.log(`${c}: no verdict found`); continue; }
  panel[c] = Object.fromEntries(JSON.parse(block).map((v) => [v.shot, v]));
}
const names = Object.keys(panel);
const shots = ['dawn', 'ice', 'storm', 'frozen', 'sunrise', 'suns', 'furnace', 'nursery', 'maw', 'insignificance', 'between', 'pale'];
console.log(['shot'.padEnd(15), ...names.map((n) => n.padStart(7)), '  mean  spread'].join(''));
let sum = 0, count = 0, passing = 0;
for (const s of shots) {
  const v = names.map((n) => panel[n][s]?.score).filter((x) => x !== undefined);
  if (!v.length) continue;
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const spread = Math.max(...v) - Math.min(...v);
  const ok = Math.min(...v) >= 8 && spread <= 2;
  passing += ok ? 1 : 0; sum += mean; count++;
  console.log([s.padEnd(15), ...names.map((n) => String(panel[n][s]?.score ?? '-').padStart(7)), mean.toFixed(2).padStart(6), spread.toFixed(1).padStart(8), ok ? '  pass' : ''].join(''));
}
console.log(`average ${(sum / count).toFixed(2)}; ${passing} of ${count} shots pass (every critic 8 or more, spread 2 or less)`);
