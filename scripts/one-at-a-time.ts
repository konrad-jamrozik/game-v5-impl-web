/**
 * PLACE, Playing the game many times: lets only one command at a time play the game many times. Each keeps most of the
 * computer busy, so two at once would only slow each other down. A command waits until the one before it is done, and
 * says for which one it waits.
 *
 * The turn is a name that one process of the computer can hold at a time: that of a named pipe on Windows, and that of an
 * abstract socket on Linux. Whoever waits connects to it, is told who holds it, and hears the connection end with the
 * turn. So a command that was stopped leaves nothing behind for which another one would wait.
 */
import { connect, createServer, type Socket } from 'node:net';
import { basename } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

/** The name of the turn that all commands which play the game many times take. */
const TURN = 'game-v5-plays';

const addressOf = (turn: string): string =>
  process.platform === 'win32' ? `\\\\.\\pipe\\${turn}` : `\0${turn}`;

/** Set by a command that has its turn, for the processes that it starts: what they play is part of the same turn. */
const TAKEN = 'GAME_V5_TURN';

/** How long is waited before a turn is tried again, in milliseconds. */
const TRIED_AGAIN_AFTER = 100;

interface Holder {
  /** E.g. "npm run ai:test". */
  readonly command: string;
  readonly folder: string;
  readonly process: number;
  /** An ISO time. */
  readonly since: string;
}

/** Takes a turn, and gives what ends it; null where another one holds it. */
const taken = (turn: string, holder: Holder): Promise<(() => void) | null> =>
  new Promise((resolve, reject) => {
    const waiting = new Set<Socket>();
    const server = createServer((socket) => {
      waiting.add(socket);
      // Whoever waits may be stopped meanwhile, and keeps nobody from being done.
      socket.on('error', () => undefined);
      socket.once('close', () => waiting.delete(socket));
      socket.unref();
      socket.write(JSON.stringify(holder));
    });
    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') {
        resolve(null);
      } else {
        reject(error);
      }
    });
    server.listen(addressOf(turn), () => {
      server.unref();
      resolve(() => {
        server.close();
        for (const socket of waiting) {
          socket.destroy();
        }
      });
    });
  });

/** Waits until a turn is over; `tell` hears who holds it. */
const over = (turn: string, tell: (holder: Holder) => void): Promise<void> =>
  new Promise((resolve) => {
    const socket = connect(addressOf(turn));
    socket.once('data', (told) => {
      tell(JSON.parse(told.toString()) as Holder);
    });
    // It may be over before it could be asked for.
    socket.on('error', () => undefined);
    socket.once('close', () => resolve());
  });

/** Waits for a turn and takes it for a command. `say` is given a line on whoever holds it. The result ends the turn. */
export async function turnTaken(
  turn: string,
  command: string,
  say: (line: string) => void,
): Promise<() => void> {
  for (;;) {
    const since = new Date().toISOString();
    const end = await taken(turn, { command, folder: process.cwd(), process: process.pid, since });
    if (end !== null) {
      return end;
    }
    await over(turn, (holder) => {
      const begun = new Date(holder.since).toLocaleTimeString('en-US', { timeStyle: 'short' });
      say(
        `Waiting for ${holder.command}, which has played since ${begun} in ${holder.folder}, process ${holder.process}.`,
      );
    });
    await pause(TRIED_AGAIN_AFTER);
  }
}

/** This command, as whoever waits for it is told. */
function commandHere(): string {
  const script = process.env['npm_lifecycle_event'];
  return script === undefined ? `node ${basename(process.argv[1] ?? '')}` : `npm run ${script}`;
}

let own: Promise<void> | null = null;

/** Waits until it is the turn of this command, which then holds it until it ends. */
export function myTurn(): Promise<void> {
  own ??=
    process.env[TAKEN] === undefined
      ? turnTaken(TURN, commandHere(), console.error).then(
          () => {
            process.env[TAKEN] = String(process.pid);
          },
          (error: unknown) => {
            // E.g. macOS has no such socket. To play beside another command is better than not at all.
            console.error(
              `No turn could be taken: ${error instanceof Error ? error.message : String(error)}`,
            );
          },
        )
      : Promise.resolve();
  return own;
}
