// Sandbox service: the HTTP DOOR (the waiter). Phase 5.2.
// Runs on the host VM (copy in ~/sandbox). Start: node server.js
// Listens on 127.0.0.1 only: only programs on the host VM can knock (no login yet).

const express = require('express');
const { runCommand } = require('./runCommand');
const { startMVM } = require('./startMVM');
const { stopMVM } = require('./stopMVM');

const app = express();
app.use(express.json());

app.post('/run', async (req, res) => {
  try {
    const result = await runCommand(req.body?.command);
    res.status(200).json(result);               // the command ran (any exitCode)
  } catch (err) {
    if (err.code === 'BAD_COMMAND') {
      return res.status(400).json({ error: err.message });   // client's mistake
    }
    console.log('Run failed:', err.message);    // full reason only in the terminal
    res.status(502).json({ error: 'Sandbox not reachable' }); // our side failed
  }
});

// Phase 5.3b: make a room. 5.3a = only ONE place exists.
app.post('/start', async (req, res) => {
  try {
    const room = await startMVM();
    res.status(200).json(room);                  // room is READY
  } catch (err) {
    if (err.code === 'NO_FREE_ROOM') {
      return res.status(503).json({ error: 'No free room, try again later' }); // we are busy
    }
    // the real reason was already logged inside startMVM
    res.status(502).json({ error: 'Room did not start' });                    // our side failed
  }
});

// Phase 5.4: remove a room by its LABEL (never by a pid from the caller)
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
