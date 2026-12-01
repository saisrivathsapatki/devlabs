// Sandbox service: the ROOM LIST (a helper, not a cook). Phase 5.5.
// Everything about room N is WORKED OUT from the number. Nothing is saved anywhere.
// The only "truth" about which rooms run = pgrep (the process table), asked live.

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const run = promisify(execFile);

const MAX_ROOMS = 4;   // 4 x 256 MB + headroom for node, sshd, Linux (the host VM has ~1.5 GB free)
const FC_DIR = require('path').join(require('os').homedir(), 'fc');
const MASTER_DISK = FC_DIR + '/ubuntu-24.04.ext4';   // never used by a room directly, only copied

// r1 -> tap0 .1/.2   r2 -> tap1 .5/.6   r3 -> tap2 .9/.10   r4 -> tap3 .13/.14
function roomInfo(n) {
  const base = 4 * (n - 1);    // each room has its own small network of 4 addresses (/30)
  const roomEnd = base + 2;
  return {
    room: `r${n}`,
    socket: `/tmp/fc-r${n}.socket`,          // door file (the label lives in the name)
    ready: `/tmp/fc-r${n}.ready`,            // ready file: made at READY, its time = moment B
    disk: `${FC_DIR}/r${n}.ext4`,            // this room's own disk copy
    log: `${FC_DIR}/room-r${n}.log`,         // this room's screen (serial console)
    tap: `tap${n - 1}`,                      // this room's cable (made by setup.sh, not here)
    hostIp: `172.16.0.${base + 1}`,          // the host VM's end of the cable = the room's gateway
    roomIp: `172.16.0.${roomEnd}`,           // the room's end (SSH goes here)
    // the room's helper (fcnet) reads its IP out of the MAC: last byte = last number of the IP
    mac: `06:00:AC:10:00:${roomEnd.toString(16).toUpperCase().padStart(2, '0')}`,
  };
}

// "r2" -> 2. Fail fast on anything else (also stops tricks like "../etc" in file names).
function parseRoom(room) {
  const n = typeof room === 'string' && /^r\d+$/.test(room) ? Number(room.slice(1)) : 0;
  if (n < 1 || n > MAX_ROOMS) {
    const err = new Error(`room is required (r1 to r${MAX_ROOMS})`);
    err.code = 'BAD_ROOM';   // label for the door: client mistake -> 400
    throw err;
  }
  return n;
}

// Ask the system: which running Firecracker uses this room's door file? -> pid or null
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
    if (i !== -1 && parts[i + 1] === `/tmp/fc-${room}.socket`) {
      return Number(parts[0]);
    }
  }
  return null;
}

// The "reserved" signs: rooms that a /start has taken but that pgrep cannot see yet
// (Firecracker not started yet). Lives in memory only: tiny, and gone when the program ends.
const reserved = new Set();

// The line at the desk (a LOCK): each pickFreeRoom waits until the one before it has
// finished its "look + write sign". Only this short part waits, NOT the whole room start.
let deskLine = Promise.resolve();

// Check-in desk: the first number of r1..r4 with no sign AND no room running -> put the sign up.
// Look + write sign happen as ONE step (atomic), so two /start can never take the same number.
function pickFreeRoom() {
  const myTurn = deskLine.then(async () => {
    for (let n = 1; n <= MAX_ROOMS; n++) {
      if (reserved.has(n)) continue;                      // someone is preparing this room
      if ((await findRoomPid(`r${n}`)) === null) {        // nothing running there
        reserved.add(n);                                  // put the sign up BEFORE leaving the desk
        return n;
      }
    }
    const err = new Error(`All ${MAX_ROOMS} rooms are in use`);
    err.code = 'NO_FREE_ROOM';   // label for the door: we are full -> 503
    throw err;
  });
  deskLine = myTurn.catch(() => {});   // the next one waits for my turn, even if mine failed
  return myTurn;
}

// Take the sign down. Call it on EVERY end of a start (READY or any failure) -> `finally`.
// After READY pgrep sees the room; after a failure the number is free again.
function releaseRoom(n) {
  reserved.delete(n);
}

// Is a /start working on this number right now? (used by /sync: never touch a room being made)
function isReserved(n) {
  return reserved.has(n);
}

module.exports = { MAX_ROOMS, MASTER_DISK, roomInfo, parseRoom, findRoomPid, pickFreeRoom, releaseRoom, isReserved };
