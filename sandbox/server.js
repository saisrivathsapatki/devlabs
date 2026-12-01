// Sandbox service: the HTTP DOOR (the waiter). Phase 5.5: many rooms.
// Runs on the host VM (copy in ~/sandbox). Start: node server.js
// Listens on 127.0.0.1 only: only programs on the host VM can knock (no login yet).

const express = require('express');
const { runCommand } = require('./runCommand');
const { startMVM } = require('./startMVM');
const { stopMVM } = require('./stopMVM');
const fs = require('node:fs');
const { MAX_ROOMS, roomInfo, parseRoom, findRoomPid, pickFreeRoom, releaseRoom, isReserved } = require('./rooms');

const GRACE_MS = 10000;   // a room READY less than 10 s ago may not be saved in MongoDB yet -> keep it

const app = express();
app.use(express.json());

// ROOM SERVICE: run one command in the caller's room.
// body { room: "r2", command: "ls", kind: "check" | "learner" }   (kind missing/unknown -> learner)
// kind picks the time limit (check 10 s, learner 300 s); the numbers live in runCommand.js, not in the caller.
app.post('/run', async (req, res) => {
  try {
    const result = await runCommand(req.body?.room, req.body?.command, req.body?.kind);
    res.status(200).json(result);               // the command ran (any exitCode, also timedOut: true)
  } catch (err) {
    if (err.code === 'BAD_ROOM' || err.code === 'BAD_COMMAND') {
      return res.status(400).json({ error: err.message });   // client's mistake
    }
    if (err.code === 'NO_ROOM') {
      return res.status(404).json({ error: err.message, code: 'NO_ROOM' }); // room gone: do not retry
    }
    console.log('Run failed:', err.message);    // full reason only in the terminal
    res.status(502).json({ error: 'Sandbox not reachable' }); // our side failed
  }
});

// CHECK-IN: pick the first free number, make that room, give back its label
app.post('/start', async (req, res) => {
  let n = null;                                  // stays null if no number was taken
  try {
    n = await pickFreeRoom();                    // look + sign "reserved: rN" (one at a time); full -> NO_FREE_ROOM
    const room = await startMVM(n);              // the long part: runs in parallel with other starts
    res.status(200).json(room);                  // room is READY: { room: "r2", knocks }
  } catch (err) {
    if (err.code === 'NO_FREE_ROOM') {
      return res.status(503).json({ error: 'No free room, try again later' }); // we are full
    }
    if (err.message !== 'Room did not start') console.log('Start failed:', err.message);
    res.status(502).json({ error: 'Room did not start' });                    // our side failed
  } finally {
    if (n !== null) releaseRoom(n);              // EVERY end (READY or any failure): sign down, no leak
  }
});

// CHECK-OUT: remove a room by its LABEL (never by a pid from the caller)
app.post('/stop', async (req, res) => {
  try {
    const result = await stopMVM(req.body?.room);
    res.status(200).json(result);                // room is not running now (also if it was already gone)
  } catch (err) {
    if (err.code === 'BAD_ROOM') {
      return res.status(400).json({ error: err.message });   // client's mistake
    }
    console.log('Stop failed:', err.message);    // full reason only in the terminal
    res.status(502).json({ error: 'Room did not stop' });   // our side failed
  }
});

// RECONCILIATION: the backend sends the rooms it owns (desired state). Every room that runs
// (actual state) but is not in that list is an ORPHAN -> stopMVM. Sent by index.js every ~1 min.
// body { rooms: ["r1", "r3"] }   ([] = the backend owns no room)
app.post('/sync', async (req, res) => {
  const list = req.body?.rooms;
  if (!Array.isArray(list)) {
    return res.status(400).json({ error: 'rooms must be a list, e.g. ["r1"]' });
  }

  try {
    const owned = new Set(list.map(parseRoom));   // a bad label -> BAD_ROOM -> 400 (fail fast, nothing stopped)
    const kept = [];
    const stopped = [];

    for (let n = 1; n <= MAX_ROOMS; n++) {
      const info = roomInfo(n);
      if ((await findRoomPid(info.room)) === null) continue;   // nothing running: nothing to judge
      if (owned.has(n)) { kept.push(info.room); continue; }    // the backend owns it
      if (isReserved(n)) { kept.push(info.room); continue; }   // a /start is making it right now

      // Not owned, not being made. How long ago was moment B (READY)?
      let readyAgeMs = null;                                    // null = no ready file = never got READY
      try {
        readyAgeMs = Date.now() - fs.statSync(info.ready).mtimeMs;
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;                   // ENOENT = file missing (expected case)
      }

      if (readyAgeMs !== null && readyAgeMs < GRACE_MS) {
        kept.push(info.room);                                   // just READY: the 200 may still be travelling
        continue;
      }

      // ORPHAN: READY long ago but nobody owns it, OR running without READY and without a sign
      // (server.js died in the middle of the start)
      await stopMVM(info.room);
      const why = readyAgeMs === null ? 'never READY' : `READY ${Math.round(readyAgeMs / 1000)} s ago`;
      console.log(`Sync: ${info.room} is an orphan (${why}, not owned) -> stopped`);
      stopped.push(info.room);
    }

    res.status(200).json({ kept, stopped });
  } catch (err) {
    if (err.code === 'BAD_ROOM') {
      return res.status(400).json({ error: err.message });   // client's mistake
    }
    console.log('Sync failed:', err.message);                 // full reason only in the terminal
    res.status(502).json({ error: 'Sync failed' });           // our side failed
  }
});

app.listen(4000, '127.0.0.1', () => {
  console.log('Sandbox service listening on 127.0.0.1:4000');
});
