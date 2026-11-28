// Sandbox service: the TEST DOOR. Only for testing runCommand by hand on the host VM.
// Test: node run.js r2 "whoami"

const { runCommand } = require('./runCommand');

async function main() {
  try {
    console.log(await runCommand(process.argv[2], process.argv[3]));
  } catch (err) {
    console.log('Refused:', err.message);
  }
}
main();
