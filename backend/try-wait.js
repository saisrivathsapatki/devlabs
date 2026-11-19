function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Fake Gemini: fails 2 times, then works
let calls = 0;
async function fakeShop() {
  calls = calls + 1;
  if (calls < 3) {
    return { ok: false, status: 503 };
  }
  return { ok: true, status: 200 };
}

async function main() {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const response = await fakeShop();
    console.log('try', attempt, '-> status', response.status);

    if (response.ok) {
      console.log('success, stop asking');
      return;
    }

     const canRetry = response.status === 503 || response.status === 429;

    if (!canRetry || attempt === 3) {
      console.log('give up, status', response.status);
      return;
    }

    console.log('waiting', attempt, 'second(s)...');
    await sleep(1000 * attempt);
  }

  
}

main();