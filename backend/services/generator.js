// generator.js = the COOK. All talking to the AI (Gemini) happens only in this file.
//
// generateWorkshop(topic) does 3 jobs:
//   Step 2: TOPIC CHECK  - a small AI question: "is this a real learning topic?"  (junk -> error NOT_A_TOPIC)
//   Main  : MAKE         - Gemini makes the whole workshop
//   Step 3: QUALITY      - (a) FREE check in plain code: no empty boxes, correctIndex is valid
//                          (b) AI REVIEW: are the checks and answers really correct?
//                          bad -> write a NOTE about what is wrong -> make it again (max 3, no wait)

const MODEL = 'gemini-3.5-flash-lite';
const QUALITY_TRIES = 3;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// askGemini(prompt, schema): ONE question to Gemini, the answer comes back as an object.
// This is the old retry loop (503 / 429 / network error -> wait 1 s, 2 s -> try again).
// It is now shared by all 3 AI questions (topic check, make, review), so it is written once.
// ---------------------------------------------------------------------------
async function askGemini(prompt, schema) {
  let response;
  let data;

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': process.env.GEMINI_API_KEY,
          'Api-Revision': '2026-05-20',
        },
        body: JSON.stringify({
          model: MODEL,
          input: prompt,
          response_format: { type: 'text', mime_type: 'application/json', schema },
        }),
      });
      data = await response.json();
    } catch (error) {
      // Cannot reach Gemini (network problem)
      if (attempt === 3) {
        throw new Error('Network error talking to Gemini: ' + error.message);
      }
      console.log('Network error - try', attempt, 'failed, waiting...');
      await sleep(1000 * attempt);
      continue;
    }

    if (response.ok) break; // good answer

    // Not a temporary error, or this was the last try: stop
    const canRetry = response.status === 503 || response.status === 429;
    if (!canRetry || attempt === 3) break;

    console.log('Gemini status', response.status, '- try', attempt, 'failed, waiting...');
    await sleep(1000 * attempt);
  }

  if (!response.ok) {
    throw new Error('Gemini error (status ' + response.status + '): ' + data.error?.message);
  }

  const output = data.steps?.find((step) => step.type === 'model_output');
  if (!output) {
    throw new Error('Gemini reply has no model_output step');
  }

  try {
    return JSON.parse(output.content[0].text);
  } catch (error) {
    throw new Error('AI did not return valid JSON: ' + error.message);
  }
}

// ---------------------------------------------------------------------------
// STEP 2: TOPIC CHECK (small question, small answer = cheap)
// ---------------------------------------------------------------------------
const topicCheckSchema = {
  type: 'object',
  properties: {
    isRealTopic: { type: 'boolean' },
    reason: { type: 'string' },
  },
  required: ['isRealTopic', 'reason'],
};

async function checkTopic(topic) {
  const prompt = `A learner typed this topic on a platform that makes hands-on technical workshops: "${topic}".
Is it a real topic that someone can learn (a technology, tool, programming concept, or computer science idea)?
Answer isRealTopic = false for random letters, nonsense, or text that is not a learning topic.
Give a short reason (one sentence).`;
  return askGemini(prompt, topicCheckSchema);
}

// ---------------------------------------------------------------------------
// MAIN: MAKE THE WORKSHOP
// ---------------------------------------------------------------------------
const workshopSchema = {
  type: 'object',
  properties: {
    topic: { type: 'string' },
    title: { type: 'string' },
    subtopics: {
      type: 'array',
      minItems: 2,
      maxItems: 2,
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          explanation: { type: 'string' },
          mcqs: {
            type: 'array',
            minItems: 2,
            maxItems: 2,
            items: {
              type: 'object',
              properties: {
                question: { type: 'string' },
                options: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'string' } },
                correctIndex: { type: 'integer' },
              },
              required: ['question', 'options', 'correctIndex'],
            },
          },
          practical: {
            type: 'object',
            properties: {
              instruction: { type: 'string' },
              image: { type: 'string' },
              checkCommand: { type: 'string' },
              expectedOutput: { type: 'string' },
              hints: { type: 'array', minItems: 1, items: { type: 'string' } },
            },
            required: ['instruction', 'image', 'checkCommand', 'expectedOutput', 'hints'],
          },
        },
        required: ['title', 'explanation', 'mcqs', 'practical'],
      },
    },
  },
  required: ['topic', 'title', 'subtopics'],
};

// note = what was wrong last time ('' on the first try). It goes into the prompt like ${topic}.
function makeWorkshopPrompt(topic, note) {
  let prompt = `Create a hands-on workshop about "${topic}".
Make 2 subtopics. Each subtopic has 2 mcqs. Each mcq has 4 options, and correctIndex is the index (0-3) of the correct option.
Each subtopic has one practical task that the learner does in a terminal inside the Docker image you name.
Rules for the practical task:
- checkCommand must CHECK THE RESULT of the learner's work (for example a file, a key, a config, a running process).
  It must NOT do the work itself, and it must NOT just print a fixed text with echo. If the learner did nothing, the check must fail.
- expectedOutput is the exact output of checkCommand when the work is correct. It must never be empty.
- expectedOutput must not contain version numbers or other values that change over time.`;

  if (note) {
    prompt += `

IMPORTANT: your last attempt was rejected for these reasons. Fix all of them:
${note}`;
  }
  return prompt;
}

// ---------------------------------------------------------------------------
// STEP 3a: FREE CHECK (plain code, costs nothing). Returns a list of problems.
// This catches what broke our Kafka test: expectedOutput was "" (empty).
// ---------------------------------------------------------------------------
function findSimpleProblems(workshop) {
  const problems = [];

  if (!workshop.topic?.trim()) problems.push('topic is empty');
  if (!workshop.title?.trim()) problems.push('title is empty');

  (workshop.subtopics || []).forEach((sub, i) => {
    const where = `subtopic ${i + 1}`;
    if (!sub.title?.trim()) problems.push(`${where}: title is empty`);
    if (!sub.explanation?.trim()) problems.push(`${where}: explanation is empty`);

    (sub.mcqs || []).forEach((mcq, j) => {
      const options = mcq.options || [];
      if (!mcq.question?.trim()) problems.push(`${where}, mcq ${j + 1}: question is empty`);
      if (options.some((o) => !o?.trim())) problems.push(`${where}, mcq ${j + 1}: an option is empty`);
      if (!Number.isInteger(mcq.correctIndex) || mcq.correctIndex < 0 || mcq.correctIndex >= options.length) {
        problems.push(`${where}, mcq ${j + 1}: correctIndex does not point to an option`);
      }
    });

    const p = sub.practical || {};
    for (const field of ['instruction', 'image', 'checkCommand', 'expectedOutput']) {
      if (!p[field]?.trim()) problems.push(`${where}, practical: ${field} is empty`);
    }
    if (!p.hints?.length) problems.push(`${where}, practical: no hints`);
  });

  return problems;
}

// ---------------------------------------------------------------------------
// STEP 3b: AI REVIEW (the senior chef). Only runs if the free check passed.
// ---------------------------------------------------------------------------
const reviewSchema = {
  type: 'object',
  properties: {
    approved: { type: 'boolean' },
    problems: { type: 'array', items: { type: 'string' } },
  },
  required: ['approved', 'problems'],
};

async function reviewWorkshop(topic, workshop) {
  const prompt = `You are a strict senior reviewer of hands-on technical workshops about "${topic}".
Review the workshop below. Reject it (approved = false) ONLY for serious problems:
1. A practical checkCommand that does not check the learner's work: it just prints fixed text (for example with echo),
   or it does the task itself, so a learner who did nothing would still pass.
2. An expectedOutput that is clearly not what the checkCommand would print, or that contains a version number or other changing value.
3. An mcq whose correctIndex points to a wrong answer.
4. Content that is not about "${topic}" or is factually wrong.
Small style problems are NOT a reason to reject. If there are no serious problems, set approved = true and problems = [].
If you reject, list each problem in one short sentence that says exactly what to fix.

Workshop:
${JSON.stringify(workshop, null, 2)}`;
  return askGemini(prompt, reviewSchema);
}

// ---------------------------------------------------------------------------
// The job the route (waiter) asks for
// ---------------------------------------------------------------------------
async function generateWorkshop(topic) {
  // Step 2: is this a real topic? If not, stop here (no big AI call).
  const topicCheck = await checkTopic(topic);
  if (!topicCheck.isRealTopic) {
    const err = new Error('Not a real topic: ' + topicCheck.reason);
    err.code = 'NOT_A_TOPIC'; // the route looks at this code and answers 400
    throw err;
  }

  // Make -> free check -> AI review. Bad -> note -> try again. No wait (waiting does not fix bad content).
  let note = '';
  for (let attempt = 1; attempt <= QUALITY_TRIES; attempt++) {
    const workshop = await askGemini(makeWorkshopPrompt(topic, note), workshopSchema);

    const simpleProblems = findSimpleProblems(workshop);
    if (simpleProblems.length > 0) {
      note = simpleProblems.map((p) => '- ' + p).join('\n');
      console.log(`Quality try ${attempt}: free check failed:\n${note}`);
      continue; // skip the AI review: it is already broken, do not pay for a review
    }

    const review = await reviewWorkshop(topic, workshop);
    if (review.approved) {
      console.log(`Quality try ${attempt}: approved`);
      return workshop;
    }

    note = review.problems.map((p) => '- ' + p).join('\n') || '- the reviewer rejected it without a reason';
    console.log(`Quality try ${attempt}: AI review rejected:\n${note}`);
  }

  throw new Error(`Workshop failed the quality checks ${QUALITY_TRIES} times. Last problems:\n${note}`);
}

module.exports = { generateWorkshop };
