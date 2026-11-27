// Sandbox service: the ROOM MAKER (a cook). Phase 5.3a.
// Does what Sai did by hand in tmux:
//   1 start Firecracker   2 the 4 orders   3 wait until the room answers SSH   4 route inside the room
// Building setup (tap0, forwarding, NAT) must already be done: once per the host VM boot, NOT here.
// 5.3a = ONE fixed room (tap0, 172.16.0.2). No main() here: test with  node start.js

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const { runCommand } = require('./runCommand');

const FC_DIR = require('path').join(require('os').homedir(), 'fc');
const ROOM = 'r1';                           // 5.4: still ONE room, so the label is always r1 (numbers in 5.5)
const SOCKET = `/tmp/fc-${ROOM}.socket`;     // the label lives IN the door file name (single source of truth)
const ROOM_LOG = FC_DIR + '/room.log';   // the room's screen (serial console) is written here
const READY_LIMIT_MS = 30000;            // a normal boot takes a few seconds; 30 s = something is broken

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// One HTTP request to Firecracker through the socket file (same as curl --unix-socket)
function order(method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const req = http.request(
      {
        socketPath: SOCKET,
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
async function sendOrder(path, body) {
  const res = await order('PUT', path, body);
  if (res.status !== 204) {
    throw new Error(`Order ${path} failed (${res.status}): ${res.text}`);
  }
}

// Is a Firecracker already behind the socket file? (for example the room you started by hand)
async function roomAlreadyRunning() {
  if (!fs.existsSync(SOCKET)) return false;
  try {
    await order('GET', '/');
    return true;          // someone answered -> a room is alive
  } catch {
    return false;         // only an old leftover file, nobody behind it
  }
}

// Bad day: stop this room's Firecracker and free its RAM
function cleanUp(fc) {
  try {
    process.kill(fc.pid);
  } catch {
    // already gone
  }
  fs.rmSync(SOCKET, { force: true });
}

async function startMVM() {
  if (await roomAlreadyRunning()) {
    const err = new Error('A room is already running. Stop it first.');
    err.code = 'NO_FREE_ROOM';   // label for the door: we are busy -> 503
    throw err;
  }
  fs.rmSync(SOCKET, { force: true });

  // Step 1: start Firecracker (window 0 by hand). detached + unref = it keeps running after node exits.
  const log = fs.openSync(ROOM_LOG, 'w');
  const fc = spawn(FC_DIR + '/firecracker', ['--api-sock', SOCKET], {
    detached: true,
    stdio: ['ignore', log, log],
  });
  fc.unref();
  fs.closeSync(log);

  try {
    // wait until Firecracker has made its socket file (it takes a moment)
    for (let i = 0; i < 20 && !fs.existsSync(SOCKET); i++) await sleep(100);
    if (!fs.existsSync(SOCKET)) throw new Error('Firecracker did not start (no socket file)');

    // Step 2: the 4 orders (window 1 by hand)
    await sendOrder('/boot-source', {
      kernel_image_path: FC_DIR + '/vmlinux-6.18.62',
      boot_args: 'console=ttyS0 reboot=k panic=1',
    });
    await sendOrder('/drives/rootfs', {
      drive_id: 'rootfs',
      path_on_host: FC_DIR + '/ubuntu-24.04.ext4',
      is_root_device: true,
      is_read_only: false,
    });
    await sendOrder('/network-interfaces/net1', {
      iface_id: 'net1',
      guest_mac: '06:00:AC:10:00:02',
      host_dev_name: 'tap0',
    });
    await sendOrder('/actions', { action_type: 'InstanceStart' });

    // Step 3: knock "echo ok" every 1 s until the room answers, max 30 s
    const deadline = Date.now() + READY_LIMIT_MS;
    let knocks = 0;
    while (true) {
      knocks++;
      try {
        const r = await runCommand('echo ok');
        if (r.exitCode === 0) break;          // answered -> READY
      } catch {
        // not reachable yet -> room still booting
      }
      if (Date.now() > deadline) {
        throw new Error(`Room did not answer SSH within ${READY_LIMIT_MS / 1000} s (${knocks} knocks). See ${ROOM_LOG}`);
      }
      await sleep(1000);
    }

    // Step 4: route inside the room. "replace" = safe to run many times (idempotent), "add" is not.
    const route = await runCommand('ip route replace default via 172.16.0.1 dev eth0');
    if (route.exitCode !== 0) {
      throw new Error('Route failed: ' + route.output);
    }

    return { room: ROOM, knocks };   // the pid stays on the host VM (stopMVM finds it live with pgrep)
  } catch (err) {
    cleanUp(fc);
    console.log('Room start failed:', err.message);   // full reason for YOU, in the terminal
    throw new Error('Room did not start');             // short message for the caller
  }
}

module.exports = { startMVM };
