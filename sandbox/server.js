// Sandbox service: the HTTP DOOR (the waiter). Phase 5.5: many rooms.
// Runs on the host VM (copy in ~/sandbox). Start: node server.js
// Listens on 127.0.0.1 only: only programs on the host VM can knock (no login yet).

const express = require('express');
const { runCommand } = require('./runCommand');
const { startMVM } = require('./startMVM');
const { stopMVM } = require('./stopMVM');
const { pickFreeRoom, releaseRoom } = require('./rooms');

const app = express();
app.use(express.json());

// ROOM SERVICE: run one command in the caller's room.  body { room: "r2", command: "ls" }
app.post('/run', async (req, res) => {
  try {
    const result = await runCommand(req.body?.room, req.body?.command);
    res.status(200).json(result);               // the command ran (any exitCode)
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

app.listen(4000, '127.0.0.1', () => {
  console.log('Sandbox service listening on 127.0.0.1:4000');
});
