/**
 * CORE, Game build ID: that of this very Game build; `build-info.ts` says what it is made of.
 */
import { gameBuildId, type BuildInfo } from './build-info.ts';

/**
 * The commit the Game build was made from. `vite.config.ts` replaces it with what git reports, for the web build and
 * the tests, and `scripts/name-build.ts` sets it for the commands that play for the Game designer. It is undeclared where
 * Node runs the source without that, e.g. the CLI.
 */
declare const __BUILD_INFO__: BuildInfo | null | undefined;

/** The commit this Game build was made from; null when it knew none. */
export const BUILD_INFO: BuildInfo | null = typeof __BUILD_INFO__ === 'undefined' ? null : __BUILD_INFO__;

/** This Game build's Game build ID. */
export const GAME_BUILD = gameBuildId(BUILD_INFO);
