// Sai's TEST TOOL for check-in (same steps as POST /start, without HTTP). On the host VM: node start.js

const { pickFreeRoom } = require('./rooms');
const { startMVM } = require('./startMVM');

async function main() {
  const t = Date.now();
  try {
    const n = await pickFreeRoom();
    console.log(`Starting room r${n}...`);
    const room = await startMVM(n);
    console.log('Room READY:', room, `in ${Date.now() - t} ms`);
  } catch (err) {
    console.log('Start failed:', err.message);
  }
}

main();
