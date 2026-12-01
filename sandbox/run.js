// Sandbox service: the TEST DOOR. Only for testing runCommand by hand on the host VM.
// Test: node run.js r2 "whoami"            (kind = learner, 300 s)
//       node run.js r2 "sleep 20" check    (kind = check, 10 s)

const { runCommand } = require('./runCommand');

async function main() {
  try {
    console.log(await runCommand(process.argv[2], process.argv[3], process.argv[4]));
  } catch (err) {
    console.log('Refused:', err.message);
  }
}
main();
