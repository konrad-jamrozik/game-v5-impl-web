/**
 * CORE, Game build ID: that of the code of this checkout, by the commit that is checked out, as git tells it.
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { buildInfo, gameBuildId, type BuildInfo } from '../src/engine/build-info.ts';

const root = resolve(import.meta.dirname, '..');
const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).trim();

/** The commit that is checked out; null where git tells none, e.g. outside a clone. */
export function commitHere(): BuildInfo | null {
  try {
    return buildInfo(git('rev-parse', 'HEAD'), git('log', '--format=%cI', 'HEAD').split('\n'));
  } catch {
    return null;
  }
}

/**
 * All by which a Campaign or a Tactical combat goes as it does: the values of the game, its rules, and the Autopilot AIs.
 * Nothing but their simulator has Quick combats.
 */
const PLAYED_BY = [
  'content',
  ':(exclude)content/compendium',
  ':(exclude)content/quick-combat',
  ':(exclude)src/engine/mechanics/quick-combat',
  'src/kernel',
  'src/gdr',
  'src/engine',
  'src/ai',
];

/** The files by which a Campaign may now go otherwise than in an earlier Game build; null where git does not know that one. */
export function changedSince(gameBuild: string): readonly string[] | null {
  const [, commit] = / ([0-9a-f]{7,})$/.exec(gameBuild) ?? [];
  if (commit === undefined) {
    return null;
  }
  try {
    return git('diff', '--name-only', commit, '--', ...PLAYED_BY)
      .split('\n')
      .filter((file) => file !== '');
  } catch {
    return null;
  }
}

/** The Game build that this checkout makes, and whether its code differs from the commit that names it. */
export function buildHere(): { readonly name: string; readonly changed: boolean } {
  const commit = commitHere();
  return {
    name: gameBuildId(commit),
    changed: commit !== null && git('status', '--porcelain', '--', 'src', 'content') !== '',
  };
}
