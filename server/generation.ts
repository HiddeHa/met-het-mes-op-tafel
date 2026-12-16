import { buildGenerationPrompt, type QuestionPoolGenerator } from '../src/game/generation';

function stripFences(text: string): string {
  return text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
}

/**
 * Server-side generator for an OpenAI-compatible chat API. It deliberately
 * returns unvalidated JSON: `prepareGeneratedPool` is the only thing allowed to
 * turn model output into game questions. The key never leaves the server.
 */
export function createHttpPoolGenerator(): QuestionPoolGenerator {
  const apiKey = process.env.OPENAI_API_KEY;
  const baseUrl = (
    process.env.OPENAI_BASE_URL ?? 'https://freebuff.com/api/v1/paid'
  ).replace(/\/+$/, '');
  const model = process.env.MODEL ?? 'gpt-4o-mini';
  const timeoutMs = 20000;

  return async ({ topics, count }) => {
    if (!apiKey) throw new Error('OPENAI_API_KEY is not set');

    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.7,
        max_tokens: Math.min(4000, 400 + count * 90),
        messages: [
          {
            role: 'system',
            content:
              'Je bent een nauwkeurige Nederlandse trivia-redacteur. Antwoord uitsluitend met JSON.',
          },
          { role: 'user', content: buildGenerationPrompt(topics, count) },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      throw new Error(`generation failed with HTTP ${response.status}`);
    }

    const payload = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) throw new Error('generation returned no content');
    return JSON.parse(stripFences(content)) as unknown;
  };
}
