// Sai's TEST TOOL for startMVM (same idea as run.js). On the host VM: node start.js

const { startMVM } = require('./startMVM');

async function main() {
  console.log('Starting the room...');
  const t = Date.now();
  try {
    const room = await startMVM();
    console.log('Room READY:', room, `in ${Date.now() - t} ms`);
  } catch (err) {
    console.log('Start failed:', err.message);
  }
}

main();
