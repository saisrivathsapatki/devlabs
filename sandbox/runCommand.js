// Sandbox service: the COOK. Runs one command inside ONE room via SSH.
// Runs on the host VM (copy in ~/sandbox). Master copy lives here in the devlabs repo.
// Phase 5.5: the caller says WHICH room ("r2"); the IP is worked out from the number.
// No main() here: this file is only required by the doors (run.js, server.js) and by startMVM.

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { roomInfo, parseRoom, findRoomPid } = require('./rooms');
const run = promisify(execFile);

const KEY = require('path').join(require('os').homedir(), 'fc', 'ubuntu-24.04.id_rsa');

async function runCommand(room, command) {
  const n = parseRoom(room);   // bad label -> throws BAD_ROOM (400)

  // fail fast: an empty note never goes to the room
  if (typeof command !== 'string' || command.trim() === '') {
    const err = new Error('command is required');
    err.code = 'BAD_COMMAND';   // label for the door: client mistake -> 400
    throw err;
  }

  // Is the room alive at all? Ask the process table (single source of truth), BEFORE ssh.
  // Room gone (stopped, crashed, kernel panic) -> say so at once, no 5 s ssh wait.
  if ((await findRoomPid(`r${n}`)) === null) {
    const err = new Error(`Room r${n} is not running`);
    err.code = 'NO_ROOM';       // label for the door: thing asked for does not exist -> 404
    throw err;
  }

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
    command,
  ];

  try {
    const result = await run('ssh', args);
    return { output: result.stdout, exitCode: 0 };
  } catch (err) {
    // A: ssh itself failed (room down / not reachable / not started) -> our side -> throw
    if (err.code === 255) {
      throw new Error('Sandbox not reachable: ' + err.stderr.trim());
    }
    // B: the room ran the command and it failed -> learner's result -> return
    return { output: err.stdout + err.stderr, exitCode: err.code };
  }
}

module.exports = { runCommand };
