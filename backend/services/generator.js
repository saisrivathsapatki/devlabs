function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateWorkshop(topic) {
  // PART 1: prompt
  const prompt = `Create a hands-on workshop about "${topic}".
Reply with only a JSON object in exactly this shape:
{
  "topic": "...",
  "title": "...",
  "subtopics": [
    {
      "title": "...",
      "explanation": "...",
      "mcqs": [{ "question": "...", "options": ["...", "...", "...", "..."], "correctIndex": 0 }],
      "practical": {
        "instruction": "...",
        "image": "a Docker image name, for example redis:8",
        "checkCommand": "a shell command that checks the learner's work",
        "expectedOutput": "the exact output of checkCommand when the work is correct",
        "hints": ["..."]
      }
    }
  ]
}
Make 2 subtopics. Each subtopic has 2 mcqs. Each mcq has 4 options.`;

  // These are filled inside the loop and used after it
  let response;
  let data;

  // RETRY LOOP: up to 3 tries
  for (let attempt = 1; attempt <= 3; attempt++) {
    try{
    // PART 2: send to Gemini
    response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': process.env.GEMINI_API_KEY,
        'Api-Revision': '2026-05-20',
      },
      body: JSON.stringify({
        model: 'gemini-3.5-flash-lite',
        
        input: prompt,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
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
                          options: {
                            type: 'array',
                            minItems: 4,
                            maxItems: 4,
                            items: { type: 'string' },
                          },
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
                        hints: {
                          type: 'array',
                          minItems: 1,
                          items: { type: 'string' },
                        },
                      },
                      required: ['instruction', 'image', 'checkCommand', 'expectedOutput', 'hints'],
                    },
                  },
                  required: ['title', 'explanation', 'mcqs', 'practical'],
                },
              },
            },
            required: ['topic', 'title', 'subtopics'],
          },
        },
      }),
    });

    // PART 3: open the reply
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
    // Good answer: leave the loop
    if (response.ok) {
      break;
    }

    // Not a temporary error, or this was the last try: leave the loop
    const canRetry = response.status === 503 || response.status === 429;
    if (!canRetry || attempt === 3) {
      break;
    }

    // Temporary error: wait 1 s, then 2 s, and go around again
    console.log('Gemini status', response.status, '- try', attempt, 'failed, waiting...');
    await sleep(1000 * attempt);
  }

  // FAIL B: Gemini sent an error instead of an answer
  if (!response.ok) {
    throw new Error('Gemini error (status ' + response.status + '): ' + data.error?.message);
  }

  // PART 4: take the AI text out of the reply
  const output = data.steps?.find((step) => step.type === 'model_output');
  if (!output) {
    throw new Error('Gemini reply has no model_output step');
  }
  const text = output.content[0].text;

  // PART 5: string -> object
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error('AI did not return valid JSON: ' + error.message);
  }
}

module.exports = { generateWorkshop };