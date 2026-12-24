/**
 * TBENCH, The benchmarks in pictures: draws every Tactical AI benchmark and every Normal map for the documentation in
 * the Spec repo, each with the ways that its Combatants went in one fight.
 *
 * Usage: npm run ai:benchmark:draw [-- --out <folder>]
 *
 * It writes two files to the folder, by default `../game-v5/docs`: the page `tactical-ai-benchmarks.html`, which needs no
 * other file and also tells what must come of each fight, and the picture `images/tactical-ai-benchmarks.svg` of all
 * the benchmarks at a glance. What they say is read from `benchmarks.ts`, so they are generated again whenever that
 * changes, and nobody edits them. The same code writes the same files.
 *
 * The page does not tell whether a benchmark is passed: that is what `ai-benchmark.ts` finds, and it is kept nowhere.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { COMBAT_MODE_NAMES, type CombatMode } from '../src/engine/index.ts';
import {
  BENCHMARK_SEEDS,
  BENCHMARK_TIERS,
  NONSENSE,
  NORMAL_MAPS,
  TACTICAL_AI_BENCHMARKS,
  expectationText,
  type NonsenseLimit,
  type NormalMap,
  type TacticalAiBenchmark,
} from '../src/web/tactics/benchmarks.ts';
import type { FightRecord, NonsenseKind } from '../src/web/tactics/fight-record.ts';
import { drillMap } from '../src/web/tactics/drills.ts';
import { DRAWING, DRAWING_STYLE, drawnFight } from './ai-benchmark-drawing.ts';
import { play } from './ai-benchmark-fight.ts';
import { openArena } from './ai-benchmark-record.ts';

/** The fights that are drawn: those of the Combat mode whose Tactical AI passes the benchmarks, on the first seed. */
const MODE: CombatMode = 'turnBased';
const SEED = BENCHMARK_SEEDS[0] as string;

const { values } = parseArgs({ options: { out: { type: 'string', default: '../game-v5/docs' } } });
const out = resolve(import.meta.dirname, '..', values.out);
const arena = await openArena();

const escaped = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

interface Drawn {
  readonly spec: TacticalAiBenchmark | NormalMap;
  readonly fight: FightRecord;
  readonly marks: string;
}

function drawn(spec: TacticalAiBenchmark | NormalMap): Drawn {
  const map =
    'tier' in spec
      ? drillMap(spec, arena.pieces, arena.maps)
      : arena.maps.find((each) => each.id === spec.map);
  if (map === null || map === undefined) {
    throw new Error(`${spec.id} has no Combat map.`);
  }
  const { fight } = play(arena, { id: spec.id, mode: MODE, seed: SEED });
  return { spec, fight, marks: drawnFight(map, arena.pieces, fight) };
}

/** How much of a kind of Nonsense is allowed, as the page names it. */
function limitText({ of }: NonsenseLimit, most: number): string {
  if (most === 0) {
    return 'Never';
  }
  return of === 'stops'
    ? `At most ${Math.round(100 * most)}% of the ends of a Phase`
    : `At most ${Math.round(most * BENCHMARK_SEEDS.length)} times in ${BENCHMARK_SEEDS.length} fights`;
}

const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

function figure({ spec, fight, marks }: Drawn): string {
  const of = (side: 'agents' | 'enemies'): number =>
    fight.combatants.filter((each) => each.side === side).length;
  const sides = `${counted(of('agents'), 'Agent', 'Agents')} against ${counted(of('enemies'), 'Enemy', 'Enemies')}, up to ${spec.rounds} Combat rounds`;
  const more = Object.entries(spec.allows ?? {}) as [NonsenseKind, number][];
  const lines = spec.expects
    .filter(({ mode }) => mode === undefined || mode === MODE)
    .map((expectation) => `<li>${escaped(expectationText(expectation))}</li>`);
  const allowed = more.map(
    ([kind, most]) =>
      `<li>${escaped(`${NONSENSE[kind].text}: ${limitText(NONSENSE[kind], most).toLowerCase()}`)}</li>`,
  );
  lines.push(
    `<li>In all ${BENCHMARK_SEEDS.length} fights together: no more <a href="#nonsense">Nonsense</a> than is allowed${
      allowed.length === 0 ? '' : `, with these higher limits here:\n<ul>\n${allowed.join('\n')}\n</ul>\n`
    }</li>`,
  );
  return `<figure id="${spec.id}">
<svg viewBox="0 0 ${DRAWING.width} ${DRAWING.height}" role="img" aria-label="${escaped(spec.name)}, seen from above">
${marks}
</svg>
<figcaption>
<h3>${escaped(spec.name)}</h3>
<div class="sides">${sides}</div>
${'shows' in spec ? `<p>${escaped(spec.shows)}</p>` : ''}
<h4>Passes when all of these hold, and fails otherwise:</h4>
<ul>
${lines.join('\n')}
</ul>
</figcaption>
</figure>`;
}

const section = (id: string, heading: string, own: readonly Drawn[]): string => `<section id="${id}">
<h2>${escaped(heading)}</h2>
<div class="cards">
${own.map(figure).join('\n')}
</div>
</section>`;

const tiers = BENCHMARK_TIERS.map((asks, place) => ({
  heading: `Benchmark tier ${place + 1}: ${asks}`,
  own: TACTICAL_AI_BENCHMARKS.filter(({ tier }) => tier === place + 1).map(drawn),
}));

/** The form of the page with what it holds in place of its marks. */
const page = Object.entries({
  '/*DRAWING_STYLE*/': DRAWING_STYLE,
  '<!--MODE-->': COMBAT_MODE_NAMES[MODE],
  '<!--SEED-->': SEED,
  '<!--TIERS-->': [
    ...tiers.map(({ heading, own }, place) => section(`tier-${place + 1}`, heading, own)),
    section('normal-maps', 'Normal maps', NORMAL_MAPS.map(drawn)),
  ].join('\n'),
  '<!--NONSENSE-->': Object.values(NONSENSE)
    .map((limit) => `<tr><td>${escaped(limit.text)}</td><td>${limitText(limit, limit.most)}</td></tr>`)
    .join('\n'),
}).reduce(
  (text, [mark, content]) => text.replace(mark, () => content),
  readFileSync(join(import.meta.dirname, 'ai-benchmark-page.html'), 'utf8'),
);

/** All the benchmarks at a glance, a row for each Benchmark tier. */
function overview(): string {
  const gap = 16;
  const row = { heading: 34, name: 30, after: 14 };
  const widest = Math.max(...tiers.map(({ own }) => own.length));
  const width = 2 * gap + widest * DRAWING.width + (widest - 1) * gap;
  const high = row.heading + DRAWING.height + row.name + row.after;
  const rows = tiers.map(({ heading, own }, tier) => {
    const top = gap + tier * high;
    const cells = own.map(({ spec, marks }, place) => {
      const left = gap + place * (DRAWING.width + gap);
      return `<g transform="translate(${left} ${top + row.heading})">
<rect class="card" width="${DRAWING.width}" height="${DRAWING.height}" rx="6"/>
${marks}
<text class="name" y="${DRAWING.height + 21}">${escaped(spec.name)}</text>
</g>`;
    });
    return `<text class="heading" x="${gap}" y="${top + 20}">${escaped(heading)}</text>\n${cells.join('\n')}`;
  });
  const height = 2 * gap + tiers.length * high - row.after;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
<!-- Generated by \`npm run ai:benchmark:draw\` in the Implementation repo. Do not edit by hand. -->
<title>The Tactical AI benchmarks by Benchmark tier, each seen from above</title>
<style>${DRAWING_STYLE}
.page { fill: #17191c; }
.card { fill: #25282d; }
text { font-family: system-ui, 'Segoe UI', sans-serif; fill: #ededeb; }
.heading { font-size: 18px; font-weight: 600; }
.name { font-size: 17px; fill: #c9c9c6; }
</style>
<rect class="page" width="${width}" height="${height}" rx="8"/>
${rows.join('\n')}
</svg>
`;
}

for (const [file, content] of [
  ['tactical-ai-benchmarks.html', page],
  ['images/tactical-ai-benchmarks.svg', overview()],
] as const) {
  writeFileSync(join(out, file), content);
  console.log(`Wrote ${join(out, file)}`);
}
