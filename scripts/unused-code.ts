/**
 * PLACE, Unused code: fails while a file of `src` or of `scripts` offers a name to the other files that none of them
 * needs. The compiler tells of what a file neither uses nor offers, so together the two tell of all code that nothing
 * uses. `npm run check` runs it.
 *
 * A name is needed when another file that is no test imports it, be it from the file that declares it or from one that
 * passes it on. A test needs a name too, but only one that its own file uses besides: what only tests use is no part of
 * the game, so it belongs to the tests, e.g. to `tests/helpers`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { parseSync } from 'vite';

const root = join(import.meta.dirname, '..');

/** The files that offer names, and those that only need them. */
const OFFERING = ['src', 'scripts'];
const NEEDING = ['tests', 'e2e'];

const isTest = (file: string): boolean => NEEDING.some((folder) => file.startsWith(`${folder}/`));

/** One name that a file offers: the one it declares, or the one of another file that it passes on. */
interface Offered {
  readonly line: number;
  /** Where it is passed on from, or null for one declared here; `name` is null for `export *`. */
  readonly from: { readonly file: string; readonly name: string | null } | null;
  readonly usedInside: boolean;
}

interface Module {
  readonly offered: ReadonlyMap<string, Offered>;
  /** The files all of whose names this one passes on, i.e. those of `export *`. */
  readonly passedOnWhole: readonly string[];
  /** The names it takes from other files; null for all names of a file, e.g. those of `import * as`. */
  readonly needs: readonly { readonly file: string; readonly name: string | null }[];
}

function filesOf(folder: string): string[] {
  return readdirSync(join(root, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts'))
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
}

/** The file of this repository that a file names as `request`, or null for a package or for what is no code. */
function fileNamed(from: string, request: string): string | null {
  return request.startsWith('.') && /\.tsx?$/.test(request)
    ? relative(root, join(root, dirname(from), request)).replaceAll('\\', '/')
    : null;
}

function moduleOf(file: string): Module {
  const text = readFileSync(join(root, file), 'utf8');
  const { module, comments, errors } = parseSync(file, text);
  if (errors.length > 0) {
    throw new Error(`${file} cannot be read: ${errors[0]?.message ?? ''}`);
  }
  let code = text;
  for (const { start, end } of comments) {
    code = code.slice(0, start) + ' '.repeat(end - start) + code.slice(end);
  }
  const needs: { file: string; name: string | null }[] = [];
  for (const { moduleRequest, entries } of module.staticImports) {
    const named = fileNamed(file, moduleRequest.value);
    if (named !== null) {
      for (const { importName } of entries) {
        needs.push({
          file: named,
          name:
            importName.kind === 'NamespaceObject'
              ? null
              : importName.kind === 'Default'
                ? 'default'
                : importName.name,
        });
      }
    }
  }
  // What a file loads only when it is needed, e.g. `await import('./x.ts')`, may be any name of it, and so may what a
  // type names by `import('./x.ts')`.
  for (const [, request] of code.matchAll(/\bimport\(\s*'([^']+)'\s*\)/g)) {
    const named = fileNamed(file, request!);
    if (named !== null) {
      needs.push({ file: named, name: null });
    }
  }
  const offered = new Map<string, Offered>();
  const passedOnWhole: string[] = [];
  for (const { entries } of module.staticExports) {
    for (const { start, moduleRequest, importName, exportName, localName } of entries) {
      const from = moduleRequest === null ? null : fileNamed(file, moduleRequest.value);
      if (moduleRequest !== null && from === null) {
        continue;
      }
      if (from !== null && importName.kind === 'AllButDefault') {
        passedOnWhole.push(from);
        continue;
      }
      const name = exportName.kind === 'Default' ? 'default' : exportName.name;
      if (name === null || name === undefined) {
        continue;
      }
      const local = localName.name ?? null;
      const mentions =
        local === null
          ? 0
          : (
              code.match(
                new RegExp(`(?<![\\w$]|(?<!\\.\\.)\\.)${local.replaceAll('$', '\\$')}(?![\\w$])`, 'g'),
              ) ?? []
            ).length;
      offered.set(name, {
        line: text.slice(0, start).split('\n').length,
        from:
          from === null
            ? null
            : { file: from, name: importName.kind === 'All' ? null : (importName.name ?? null) },
        usedInside: from === null && mentions > 1,
      });
    }
  }
  return { offered, passedOnWhole, needs };
}

const modules = new Map([...OFFERING, ...NEEDING].flatMap(filesOf).map((file) => [file, moduleOf(file)]));
// The files beside them, e.g. `vite.config.ts`, offer their one export to a tool, and need names of the game.
for (const name of readdirSync(root).filter((entry) => entry.endsWith('.ts'))) {
  modules.set(name, { ...moduleOf(name), offered: new Map(), passedOnWhole: [] });
}

/** Who needs each name, as `file name`: another file that is no test, or tests alone. */
const neededBy = new Map<string, 'game' | 'tests'>();

/** Marks a name of a file as needed, and with it what the file passes on under that name. */
function need(file: string, name: string | null, by: 'game' | 'tests'): void {
  const module = modules.get(file);
  if (module === undefined) {
    return;
  }
  if (name === null) {
    for (const every of module.offered.keys()) {
      need(file, every, by);
    }
    for (const whole of module.passedOnWhole) {
      need(whole, null, by);
    }
    return;
  }
  const key = `${file} ${name}`;
  const before = neededBy.get(key);
  if (before === 'game' || before === by) {
    return;
  }
  neededBy.set(key, by);
  const offered = module.offered.get(name);
  if (offered === undefined) {
    for (const whole of module.passedOnWhole) {
      need(whole, name, by);
    }
  } else if (offered.from !== null) {
    need(offered.from.file, offered.from.name, by);
  }
}
for (const [file, { needs }] of modules) {
  for (const { file: named, name } of needs) {
    need(named, name, isTest(file) ? 'tests' : 'game');
  }
}

const found: string[] = [];
for (const [file, { offered }] of modules) {
  if (isTest(file)) {
    continue;
  }
  for (const [name, { line, usedInside }] of offered) {
    const by = neededBy.get(`${file} ${name}`);
    if (by === undefined) {
      found.push(
        `${file}:${line} ${name}: ${usedInside ? 'only its own file uses it, so take its `export` away' : 'nothing uses it'}`,
      );
    } else if (by === 'tests' && !usedInside) {
      found.push(`${file}:${line} ${name}: only tests use it`);
    }
  }
}
if (found.length > 0) {
  console.error(`${found.join('\n')}\n${found.length} names are offered that no other file needs.`);
  process.exitCode = 1;
} else {
  console.log('Every name that a file offers is needed by another one.');
}
