// Sandbox service: the ROOM MAKER (a cook). Phase 5.5: makes room number N.
//   0 room N must not run + delete leftovers   1 copy the master disk -> rN.ext4
//   2 start Firecracker (door file fc-rN)      3 the 4 orders (kernel, rN.ext4, tap(N-1) + MAC, START)
//   4 knock via SSH until the room answers     5 route inside the room + write the ready file
// Building setup (tap0..tap3, forwarding, NAT) must already be done: setup.sh, once per the host VM boot.
// Who picks N? The check-in desk (pickFreeRoom in rooms.js), called by server.js / start.js.

const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs');
const http = require('node:http');
const { runCommand } = require('./runCommand');
const { MASTER_DISK, roomInfo, findRoomPid } = require('./rooms');
const run = promisify(execFile);

const FC_DIR = require('path').join(require('os').homedir(), 'fc');
const READY_LIMIT_MS = 30000;            // a normal boot takes a few seconds; 30 s = something is broken
const START_LIMIT_MS = 60000;            // the WHOLE start (steps 1-5). Bigger than the knock's 30 s.

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// The timeout: a "timer that fails". After ms it throws, unless cancel() was called first.
function giveUpAfter(ms) {
  let timer;
  const promise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Start took longer than ${ms / 1000} s (a step hung)`)), ms);
  });
  return { promise, cancel: () => clearTimeout(timer) };
}

// One HTTP request to Firecracker through the room's socket file (same as curl --unix-socket)
function order(socket, method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const req = http.request(
      {
        socketPath: socket,
        method,
        path,
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
      },
      (res) => {
        let text = '';
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () => resolve({ status: res.statusCode, text }));
      }
    );
    req.on('error', reject);
    req.end(data);
  });
}

// Firecracker answers 204 (No Content) when an order is accepted
async function sendOrder(socket, path, body) {
  const res = await order(socket, 'PUT', path, body);
  if (res.status !== 204) {
    throw new Error(`Order ${path} failed (${res.status}): ${res.text}`);
  }
}

// Bad day: stop this room's Firecracker, free its RAM, remove its door file and disk copy
function cleanUp(fc, info) {
  try {
    if (fc) process.kill(fc.pid);
  } catch {
    // already gone
  }
  fs.rmSync(info.socket, { force: true });
  fs.rmSync(info.disk, { force: true });
  fs.rmSync(info.ready, { force: true });
}

async function startMVM(n) {
  const info = roomInfo(n);

  // Step 0: this number must be free (someone may have started it by hand)
  if ((await findRoomPid(info.room)) !== null) {
    const err = new Error(`${info.room} is already running`);
    err.code = 'NO_FREE_ROOM';   // label for the door: we are busy -> 503
    throw err;
  }
  fs.rmSync(info.socket, { force: true });   // leftover door file of a crashed room
  fs.rmSync(info.ready, { force: true });    // leftover ready file (its time would be wrong)

  let fc = null;
  let gaveUp = false;   // true after the timeout fired: the steps below must stop, not go on

  // a hung step may "wake up" after we gave up -> it must not go on (e.g. spawn a new Firecracker)
  function stillWanted() {
    if (gaveUp) throw new Error('given up');
  }

  // Steps 1-5 (the real work). Raced against the 60 s timer below.
  async function prepare() {
    // Step 1: this room's OWN disk = a fresh copy of the master (the master is never touched).
    // --sparse=always: only the used part takes real space (~350 MB, not the full 1 GB).
    // async (await run) = other requests (/run for other rooms) are not blocked while copying.
    await run('cp', ['--sparse=always', MASTER_DISK, info.disk]);
    stillWanted();

    // Step 2: start Firecracker. detached + unref = it keeps running after node exits.
    const log = fs.openSync(info.log, 'w');
    fc = spawn(FC_DIR + '/firecracker', ['--api-sock', info.socket], {
      detached: true,
      stdio: ['ignore', log, log],
    });
    fc.unref();
    fs.closeSync(log);

    // wait until Firecracker has made its socket file (it takes a moment)
    for (let i = 0; i < 20 && !fs.existsSync(info.socket); i++) await sleep(100);
    if (!fs.existsSync(info.socket)) throw new Error('Firecracker did not start (no socket file)');

    // Step 3: the 4 orders, now with THIS room's disk, cable and MAC
    await sendOrder(info.socket, '/boot-source', {
      kernel_image_path: FC_DIR + '/vmlinux-6.18.62',
      boot_args: 'console=ttyS0 reboot=k panic=1',
    });
    await sendOrder(info.socket, '/drives/rootfs', {
      drive_id: 'rootfs',
      path_on_host: info.disk,
      is_root_device: true,
      is_read_only: false,
    });
    await sendOrder(info.socket, '/network-interfaces/net1', {
      iface_id: 'net1',
      guest_mac: info.mac,
      host_dev_name: info.tap,
    });
    await sendOrder(info.socket, '/actions', { action_type: 'InstanceStart' });

    // Step 4: knock "echo ok" every 1 s until the room answers, max 30 s
    const deadline = Date.now() + READY_LIMIT_MS;
    let knocks = 0;
    while (true) {
      stillWanted();
      knocks++;
      try {
        const r = await runCommand(info.room, 'echo ok', 'check');   // our own short command -> 10 s limit
        if (r.exitCode === 0) break;          // answered -> READY
      } catch {
        // not reachable yet -> room still booting
      }
      if (Date.now() > deadline) {
        throw new Error(`Room did not answer SSH within ${READY_LIMIT_MS / 1000} s (${knocks} knocks). See ${info.log}`);
      }
      await sleep(1000);
    }

    // Step 5: route inside the room -> the host VM's end of THIS room's cable
    stillWanted();
    const route = await runCommand(info.room, `ip route replace default via ${info.hostIp} dev eth0`, 'check');
    if (route.exitCode !== 0) {
      throw new Error('Route failed: ' + route.output);
    }

    // READY. Write the ready file: an empty file on the host VM's disk. Linux saves its time
    // (mtime) by itself = moment B. It survives a server.js restart, so /sync can read it later.
    stillWanted();
    fs.writeFileSync(info.ready, '');

    return { room: info.room, knocks };   // the pid stays on the host VM (stopMVM finds it live with pgrep)
  }

  // Whichever ends first wins: the work (READY or a normal error, at once) or the 60 s timer (a HANG).
  const limit = giveUpAfter(START_LIMIT_MS);
  try {
    return await Promise.race([prepare(), limit.promise]);
  } catch (err) {
    gaveUp = true;                                                 // tell a hung step to stop if it wakes up
    cleanUp(fc, info);                                             // kill the (maybe stuck) Firecracker, delete files
    console.log(`Room ${info.room} start failed:`, err.message);   // full reason for YOU, in the terminal
    throw new Error('Room did not start');                         // short message for the caller
  } finally {
    limit.cancel();                                                // READY in time -> switch the timer off
  }
}

module.exports = { startMVM };
