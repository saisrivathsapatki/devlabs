// Sandbox service: the TEST DOOR. Only for testing runCommand by hand on the host VM.
// Test: node run.js "whoami"

const { runCommand } = require('./runCommand');

async function main() {
  try {
    console.log(await runCommand(process.argv[2]));
  } catch (err) {
    console.log('Refused:', err.message);
  }
}
main();
