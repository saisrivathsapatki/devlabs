async function main() {
  const topic = 'Redis';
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

  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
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

  console.log('Status:', response.status);
  const data = await response.json();
  if (!response.ok) {
    console.log('Gemini error:', data.error.message);
    return;
  }

  const output = data.steps.find((step) => step.type === 'model_output');
  const text = output.content[0].text;

  try {
    const workshop = JSON.parse(text);
    console.log(JSON.stringify(workshop, null, 2));
  } catch (error) {
    console.log('AI did not return valid JSON:', error.message);
  }

  console.log('Program is still running');
}

main();