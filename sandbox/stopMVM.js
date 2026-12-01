// Sandbox service: the ROOM REMOVER (a cook). Phase 5.4, + disk copy delete in 5.5.
// stopMVM(room): find the room's Firecracker LIVE (pgrep), kill it, delete its door file and disk copy.
// Nothing is saved anywhere: the label lives in the door file name /tmp/fc-<room>.socket.
// Idempotent: stopping a room that is already gone is still a success.
// No main() here: test with  node stop.js r1

const fs = require('node:fs');
const { roomInfo, parseRoom, findRoomPid } = require('./rooms');

const KILL_WAIT_MS = 3000;   // time for Firecracker to stop after a polite kill

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function stopMVM(room) {
  const info = roomInfo(parseRoom(room));   // bad label -> throws BAD_ROOM (400)

  const pid = await findRoomPid(info.room);

  if (pid !== null) {
    // polite kill first (SIGTERM)
    try {
      process.kill(pid);
    } catch (err) {
      if (err.code !== 'ESRCH') throw err;   // ESRCH = already gone (fine); anything else = our side
    }

    // wait until it is really gone; ask the system again each time (pid reuse safe)
    const deadline = Date.now() + KILL_WAIT_MS;
    while ((await findRoomPid(info.room)) !== null) {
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

  // found or not: clean the room for the next guest
  fs.rmSync(info.socket, { force: true });   // door file (a crashed room leaves a leftover)
  fs.rmSync(info.disk, { force: true });     // this room's disk copy rN.ext4 (NEVER the master)
  fs.rmSync(info.ready, { force: true });    // ready file (no room = no READY time)

  return { stopped: info.room, wasRunning: pid !== null };
}

module.exports = { stopMVM };
