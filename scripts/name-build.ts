/**
 * CORE, Game build ID: gives the code that Node runs from its source the name that a Game build of it has, so that what a
 * command plays for the Game designer says which Game build played it. The engine reads the name as it is loaded, so a
 * command, and the file of its worker threads, imports this before anything else.
 */
import { commitHere } from './build-here.ts';

(globalThis as { __BUILD_INFO__?: ReturnType<typeof commitHere> }).__BUILD_INFO__ = commitHere();
