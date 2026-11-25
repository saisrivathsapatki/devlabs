// Sandbox service: the HTTP DOOR (the waiter). Phase 5.2.
// Runs on the host VM (copy in ~/sandbox). Start: node server.js
// Listens on 127.0.0.1 only: only programs on the host VM can knock (no login yet).

const express = require('express');
const { runCommand } = require('./runCommand');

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

app.listen(4000, '127.0.0.1', () => {
  console.log('Sandbox service listening on 127.0.0.1:4000');
});
