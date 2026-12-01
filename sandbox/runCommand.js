// Sandbox service: the COOK. Runs one command inside ONE room via SSH.
// Runs on the host VM (copy in ~/sandbox). Master copy lives here in the devlabs repo.
// Phase 5.5: the caller says WHICH room ("r2"); the IP is worked out from the number.
// Phase 5.5 time limit: the caller says WHAT KIND of command it is; WE pick the limit.
// No main() here: this file is only required by the doors (run.js, server.js) and by startMVM.

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { roomInfo, parseRoom, findRoomPid } = require('./rooms');
const run = promisify(execFile);

const KEY = require('path').join(require('os').homedir(), 'fc', 'ubuntu-24.04.id_rsa');

// Time limits in seconds. The sandbox service OWNS these numbers; the caller only says the kind.
// check   = a checkCommand from MongoDB (only reads a file) -> short
// learner = whatever the learner typed (can be a real install) -> long
const LIMITS = { check: 10, learner: 300 };
const BACKUP_EXTRA_S = 15;   // backup timer on the host VM = limit + 15 s (only for a FROZEN room)

// Put text inside '...' for bash safely: every ' becomes '\'' (close, escaped quote, open)
function quote(text) {
  return `'${text.replace(/'/g, `'\\''`)}'`;
}

async function runCommand(room, command, kind) {
  const n = parseRoom(room);   // bad label -> throws BAD_ROOM (400)

  // fail fast: an empty note never goes to the room
  if (typeof command !== 'string' || command.trim() === '') {
    const err = new Error('command is required');
    err.code = 'BAD_COMMAND';   // label for the door: client mistake -> 400
    throw err;
  }

  // Missing or unknown kind -> the learner limit
  const limitS = LIMITS[kind] ?? LIMITS.learner;

  // Is the room alive at all? Ask the process table (single source of truth), BEFORE ssh.
  // Room gone (stopped, crashed, kernel panic) -> say so at once, no 5 s ssh wait.
  if ((await findRoomPid(`r${n}`)) === null) {
    const err = new Error(`Room r${n} is not running`);
    err.code = 'NO_ROOM';       // label for the door: thing asked for does not exist -> 404
    throw err;
  }

  // The MAIN timer lives INSIDE the room: Linux's `timeout` counts and kills there,
  // so it still works if server.js / ssh / index.js crash.
  //   -k 5 = if the command ignores the polite kill, force-kill it 5 s later
  //   exit 124 = timeout killed it politely, 137 = it had to force-kill
  const remote = `timeout -k 5 ${limitS} bash -c ${quote(command)}`;

  const { roomIp } = roomInfo(n);   // r2 -> 172.16.0.6
  // StrictHostKeyChecking=no + UserKnownHostsFile=/dev/null: no "known machines" notebook for rooms.
  // BatchMode cannot answer "yes" for a new room IP, and the same IP is a fresh room every time.
  // Safe here: the cables are private inside the host VM (no stranger can pretend to be a room).
  const args = [
    '-i', KEY,
    '-o', 'BatchMode=yes',
    '-o', 'ConnectTimeout=5',
    '-o', 'StrictHostKeyChecking=no',
    '-o', 'UserKnownHostsFile=/dev/null',
    '-o', 'LogLevel=ERROR',   // hide the "Permanently added ..." warning on every command
    `root@${roomIp}`,
    remote,
  ];

  // BACKUP timer on the host VM: only fires if the room itself is frozen (its `timeout` cannot run)
  const options = { timeout: (limitS + BACKUP_EXTRA_S) * 1000, killSignal: 'SIGKILL' };

  const startedAt = Date.now();
  try {
    const result = await run('ssh', args, options);
    return { output: result.stdout, exitCode: 0, timedOut: false };
  } catch (err) {
    // C: our backup timer killed ssh -> the room did not answer at all -> our side -> throw (502)
    if (err.killed) {
      throw new Error(`Sandbox not reachable: no answer within ${limitS + BACKUP_EXTRA_S} s (room frozen?)`);
    }
    // A: ssh itself failed (room down / not reachable / not started) -> our side -> throw
    if (err.code === 255) {
      throw new Error('Sandbox not reachable: ' + err.stderr.trim());
    }
    // B: the room ran the command and it failed -> learner's result -> return.
    // Timed out = exit 124/137 AND the full limit really passed
    // (so a learner's own `exit 124` that ends at once is NOT called a timeout).
    const ranFullLimit = Date.now() - startedAt >= limitS * 1000;
    const timedOut = (err.code === 124 || err.code === 137) && ranFullLimit;
    return { output: err.stdout + err.stderr, exitCode: err.code, timedOut };
  }
}

module.exports = { runCommand, LIMITS };
