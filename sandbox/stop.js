// Sai's TEST TOOL for stopMVM (same idea as start.js). On the host VM: node stop.js r1

const { stopMVM } = require('./stopMVM');

async function main() {
  try {
    const result = await stopMVM(process.argv[2]);
    console.log('Stopped:', result);
  } catch (err) {
    console.log('Stop failed:', err.message);
  }
}

main();
