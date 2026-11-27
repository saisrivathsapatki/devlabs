// Sandbox service: the ROOM REMOVER (a cook). Phase 5.4.
// stopMVM(room): find the room's Firecracker LIVE (pgrep), kill it, delete its door file.
// Nothing is saved anywhere: the label lives in the door file name /tmp/fc-<room>.socket.
// Idempotent: stopping a room that is already gone is still a success.
// No main() here: test with  node stop.js r1

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs');
const run = promisify(execFile);

const KILL_WAIT_MS = 3000;   // time for Firecracker to stop after a polite kill

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function doorFile(room) {
  return `/tmp/fc-${room}.socket`;
}

// Ask the system (not a notepad): which running Firecracker uses this room's door file?
// Returns the pid, or null if no such room is running.
async function findRoomPid(room) {
  let text;
  try {
    const result = await run('pgrep', ['-a', 'firecracker']);
    text = result.stdout;
  } catch (err) {
    if (err.code === 1) return null;   // pgrep exit 1 = no Firecracker at all (not an error)
    throw err;                         // pgrep itself broke -> our side
  }

  // one line per process:  3887 /home/<user>/fc/firecracker --api-sock /tmp/fc-r1.socket
  for (const line of text.trim().split('\n')) {
    const parts = line.trim().split(/\s+/);
    const i = parts.indexOf('--api-sock');
    // exact match, so fc-r1.socket never matches fc-r10.socket
    if (i !== -1 && parts[i + 1] === doorFile(room)) {
      return Number(parts[0]);
    }
  }
  return null;
}

async function stopMVM(room) {
  // fail fast: only labels like r1, r2 ... (also stops tricks like "../etc/passwd" in the file name)
  if (typeof room !== 'string' || !/^r\d+$/.test(room)) {
    const err = new Error('room is required (like "r1")');
    err.code = 'BAD_ROOM';   // label for the door: client mistake -> 400
    throw err;
  }

  const pid = await findRoomPid(room);

  if (pid !== null) {
    // polite kill first (same as cleanUp in startMVM)
    try {
      process.kill(pid);
    } catch (err) {
      if (err.code !== 'ESRCH') throw err;   // ESRCH = already gone (fine); anything else = our side
    }

    // wait until it is really gone; ask the system again each time (pid reuse safe)
    const deadline = Date.now() + KILL_WAIT_MS;
    while ((await findRoomPid(room)) !== null) {
      if (Date.now() > deadline) {
        try {
          process.kill(pid, 'SIGKILL');      // not stopping politely -> force
        } catch {
          // already gone
        }
        break;
      }
      await sleep(100);
    }
  }

  // found or not: the door file must be gone (a crashed room leaves a leftover)
  fs.rmSync(doorFile(room), { force: true });

  return { stopped: room, wasRunning: pid !== null };
}

module.exports = { stopMVM };
