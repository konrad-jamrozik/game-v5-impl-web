/**
 * PLACE, Repository root of an Implementation: no file of the Implementation imports a path outside the
 * Implementation directory. Also checks the layer matrix of the source folders against resolved paths.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';

const root = resolve(import.meta.dirname, '..');

function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) {
      continue;
    }
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFiles(full));
    } else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function importsOf(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const found: string[] = [];
  const pattern = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;
  for (const match of text.matchAll(pattern)) {
    found.push(match[1]!);
  }
  return found;
}

const files = listFiles(root);

/** Which top-level source folders each source folder may import. */
const LAYERS: Record<string, readonly string[]> = {
  kernel: ['kernel'],
  gdr: ['gdr', 'kernel'],
  engine: ['engine', 'gdr', 'kernel'],
  ai: ['ai', 'engine'],
  simulators: ['simulators', 'engine', 'ai'],
  cli: ['cli', 'simulators', 'engine', 'ai'],
  web: ['web', 'simulators', 'engine', 'ai'],
};

/** The layers that must run in a browser as well as on Node, so that they use nothing of Node. */
const WITHOUT_NODE = ['kernel', 'gdr', 'engine', 'ai', 'simulators', 'web'];

describe('PLACE: Repository root of an Implementation', () => {
  it('imports no path outside the Implementation directory', () => {
    // The scan finds the source files, so that an empty scan cannot pass.
    expect(files.some((file) => file.startsWith(join(root, 'src') + sep))).toBe(true);
    const offenders: string[] = [];
    for (const file of files) {
      for (const specifier of importsOf(file)) {
        if (specifier.startsWith('.')) {
          const target = resolve(dirname(file), specifier);
          if (!target.startsWith(root + sep)) {
            offenders.push(`${relative(root, file)} -> ${specifier}`);
          }
        } else if (/^([a-zA-Z]:)?[\\/]/.test(specifier)) {
          offenders.push(`${relative(root, file)} -> ${specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('holds its own Git ignore rules', () => {
    expect(existsSync(join(root, '.gitignore'))).toBe(true);
  });

  it('holds its own copy of the GDR files', () => {
    expect(statSync(join(root, 'content')).isDirectory()).toBe(true);
  });
});

describe('DETERM: Scope of the guarantee', () => {
  it('takes no function of Math whose last digit each machine may round in its own way, nor Math.random', () => {
    // What every machine gives alike; `src/kernel/portable-math.ts` has the others, e.g. the sine.
    const alike =
      /^(abs|ceil|clz32|floor|imul|max|min|round|sign|sqrt|trunc|E|LN2|LN10|LOG2E|LOG10E|PI|SQRT1_2|SQRT2)$/;
    const offenders: string[] = [];
    for (const layer of ['kernel', 'gdr', 'engine', 'ai']) {
      const own = files.filter((file) => file.startsWith(join(root, 'src', layer) + sep));
      expect(own.length).toBeGreaterThan(0);
      for (const file of own) {
        const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
        for (const [use, name] of code.matchAll(/\bMath\.(\w+)/g)) {
          if (!alike.test(name!)) {
            offenders.push(`${relative(root, file)}: ${use}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('Layer boundaries', () => {
  const src = join(root, 'src');

  it('lets each layer import only the layers allowed for it', () => {
    const offenders: string[] = [];
    for (const file of files.filter((f) => f.startsWith(src + sep))) {
      const layer = relative(src, file).split(sep)[0]!;
      const allowed = LAYERS[layer];
      if (!allowed) {
        offenders.push(`${relative(root, file)}: unknown layer`);
        continue;
      }
      for (const specifier of importsOf(file)) {
        if (!specifier.startsWith('.')) {
          if (WITHOUT_NODE.includes(layer) && /^(node:|fs$|path$)/.test(specifier)) {
            offenders.push(`${relative(root, file)} -> ${specifier}`);
          }
          continue;
        }
        const target = resolve(dirname(file), specifier);
        if (!target.startsWith(src + sep)) {
          offenders.push(`${relative(root, file)} -> ${specifier} (outside src)`);
          continue;
        }
        const targetLayer = relative(src, target).split(sep)[0]!;
        if (!allowed.includes(targetLayer)) {
          offenders.push(`${relative(root, file)} -> ${specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('lets the Autopilot AI reach the engine only through the Player API types', () => {
    const offenders: string[] = [];
    const ai = join(src, 'ai');
    for (const file of files.filter((f) => f.startsWith(ai + sep))) {
      for (const specifier of importsOf(file)) {
        if (!specifier.startsWith('.')) {
          continue;
        }
        const target = resolve(dirname(file), specifier);
        if (
          target.startsWith(join(src, 'engine') + sep) &&
          !target.endsWith(join('engine', 'player-api.ts'))
        ) {
          offenders.push(`${relative(root, file)} -> ${specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('PLACE, A part that may be dropped: lets only two files reach the folder of the Turn-based Combat mode', () => {
    const rules = join(src, 'engine', 'mechanics', 'tactical-combat');
    const folder = join(rules, 'turn-based') + sep;
    const importers = files.filter(
      (file) =>
        file.startsWith(src + sep) &&
        !file.startsWith(folder) &&
        importsOf(file).some((specifier) => resolve(dirname(file), specifier).startsWith(folder)),
    );
    expect(importers.map((file) => relative(rules, file)).toSorted()).toEqual([
      'setup-seed.ts',
      'tactical-combat.ts',
    ]);
  });

  it('lets the simulators and the adapters reach the engine only through its public API', () => {
    const offenders: string[] = [];
    for (const layer of ['simulators', 'cli', 'web']) {
      const dir = join(src, layer);
      for (const file of files.filter((f) => f.startsWith(dir + sep))) {
        for (const specifier of importsOf(file)) {
          if (!specifier.startsWith('.')) {
            continue;
          }
          const target = resolve(dirname(file), specifier);
          const inEngine = target.startsWith(join(src, 'engine') + sep);
          const inAi = target.startsWith(join(src, 'ai') + sep);
          if (inEngine && !target.endsWith(join('engine', 'index.ts'))) {
            offenders.push(`${relative(root, file)} -> ${specifier}`);
          }
          if (inAi && !target.endsWith(join('ai', 'index.ts'))) {
            offenders.push(`${relative(root, file)} -> ${specifier}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
