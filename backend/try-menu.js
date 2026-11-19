// Experiment file (not connected to index.js).
// Question: when the code adds "bun" to the array, does "bun" stay after a restart?
// Run: node try-menu.js   (run it TWO times and compare)

const menu = ['redis', 'docker'];

console.log('Menu at start:', menu);

menu.push('bun'); // the waiter "learns" bun

console.log('Menu after adding bun:', menu);
