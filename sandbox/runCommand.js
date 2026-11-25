// Sandbox service: the COOK. Runs one command inside the room via SSH.
// Runs on the host VM (copy in ~/sandbox). Master copy lives here in the devlabs repo.
// No main() here: this file is only required by the doors (run.js, server.js).

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const run = promisify(execFile);

const KEY = require('path').join(require('os').homedir(), 'fc', 'ubuntu-24.04.id_rsa');
const ROOM_IP = '172.16.0.2';

async function runCommand(command) {
  // fail fast: an empty note never goes to the room
  if (typeof command !== 'string' || command.trim() === '') {
    const err = new Error('command is required');
    err.code = 'BAD_COMMAND';   // label for the door: client mistake -> 400
    throw err;
  }

  const args = ['-i', KEY, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', `root@${ROOM_IP}`, command];

  try {
    const result = await run('ssh', args);
    return { output: result.stdout, exitCode: 0 };
  } catch (err) {
    // A: ssh itself failed (room down / not reachable) -> our fault -> throw
    if (err.code === 255) {
      throw new Error('Sandbox not reachable: ' + err.stderr.trim());
    }
    // B: the room ran the command and it failed -> learner's result -> return
    return { output: err.stdout + err.stderr, exitCode: err.code };
  }
}

module.exports = { runCommand };
