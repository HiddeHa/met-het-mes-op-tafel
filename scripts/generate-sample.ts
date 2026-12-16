/**
 * One real generation, measured. No UI, no server: this is the probe we use to
 * judge whether model output meets the bank's standard before building anything.
 *
 *   node --env-file=.env node_modules/.bin/tsx scripts/generate-sample.ts
 *   npx tsx scripts/generate-sample.ts "Dutch history" "90s music" ...
 *
 * Reads OPENAI_API_KEY (and optional OPENAI_BASE_URL, MODEL) from .env.
 * Writes the raw payload to the system temp folder for inspection.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { normalize } from '../src/game/matching';

const BANK = JSON.parse(
  readFileSync(new URL('../src/game/data/questions.json', import.meta.url), 'utf8'),
) as { id: string; category: string; difficulty: number; question: string; answers: string[] }[];

const CATEGORIES = [
  'Geschiedenis',
  'Muziek',
  'Geografie',
  'Kunst',
  'Actualiteit',
  'Wetenschap',
  'Sport',
  'TV & Reality Drama',
  'Popmuziek & Viral Memes',
  'Internetcultuur & Actualiteit',
  'Bekende Nederlanders & Culthelden',
] as const;

const DEFAULT_TOPICS = [
  'Nederlandse geschiedenis',
  'Popmuziek uit de jaren 80',
  'Geografie van Azië',
  'Ruimtevaart',
];

const PER_TOPIC = 3;
const MODEL = process.env.MODEL ?? 'gpt-4o-mini';
const BASE_URL = (process.env.OPENAI_BASE_URL ?? 'https://freebuff.com/api/v1/paid').replace(/\/+$/, '');

/** List prices in USD per 1M tokens. Edit to match your plan; they drift. */
const PRICES: Record<string, { input: number; output: number }> = {
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'gpt-4.1-mini': { input: 0.4, output: 1.6 },
  'gpt-4o': { input: 2.5, output: 10 },
  'gpt-4.1': { input: 2, output: 8 },
};

type Question = {
  id: string;
  category: string;
  difficulty: number;
  question: string;
  answers: string[];
};

function loadEnv(): void {
  try {
    (process as unknown as { loadEnvFile?: (file: string) => void }).loadEnvFile?.('.env');
  } catch {
    // No .env: fall back to the real environment.
  }
}

function styleExamples(): string {
  // One short classic question per category, then every other one, so the six
  // examples span the bank instead of clustering in the first categories. The
  // meme deck is excluded on purpose: it is its own playful deck.
  const firstPerCategory = new Map<string, (typeof BANK)[number]>();
  for (const question of BANK) {
    if (question.category === 'Memes') continue;
    if (question.question.length > 120) continue;
    if (!firstPerCategory.has(question.category)) {
      firstPerCategory.set(question.category, question);
    }
  }
  const picks = [...firstPerCategory.values()].filter((_, index) => index % 2 === 0);
  return picks
    .map(
      (question) =>
        `- [${question.category} | ${question.difficulty}] ${question.question} -> ${question.answers.join(' / ')}`,
    )
    .join('\n');
}

function buildPrompt(topics: string[]): string {
  return `Je bent quizmaster voor het Nederlandse tv-spel "Met het Mes op Tafel".
Schrijf ${topics.length * PER_TOPIC} triviavragen, ${PER_TOPIC} per onderwerp:
${topics.map((topic, index) => `${index + 1}. ${topic}`).join('\n')}

Zo schrijft de bestaande vragenbank (volg deze toon en lengte):
${styleExamples()}

Eisen:
- Elke vraag is één korte, zelfstandige vraag in het Nederlands, eindigend op een vraagteken, ongeveer even lang als de voorbeelden.
- Het antwoord staat nooit in de vraag.
- Het antwoord is één tot drie woorden. Getallen in cijfers.
- "answers" bevat 1 tot 3 geaccepteerde antwoorden, het meest gangbare eerst; bij personen ook de achternaam alleen.
- "category" is exact één van: ${CATEGORIES.join(', ')}. Kies per onderwerp de best passende categorie.
- "difficulty" is 1 (makkelijk), 2 (gemiddeld) of 3 (moeilijk); gebruik per onderwerp één van elk.
- "id" is "gen-" plus een korte slug van het onderwerp plus een nummer, bijvoorbeeld "gen-geschiedenis-1".
- Geen vraag die lijkt op een voorbeeld of op een andere vraag in deze set.
- Feitelijk correct en eenduidig. Vermijd onderwerpen die snel veranderen (actualiteit, records, "huidige").

Antwoord met alleen JSON, zonder uitleg of codeblok:
{"questions":[{"id":"...","category":"...","difficulty":1,"question":"...","answers":["..."]}]}`;
}

function stripFences(text: string): string {
  return text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
}

function runChecks(questions: Question[]) {
  const bankTexts = new Set(BANK.map((question) => normalize(question.question)));
  const bankAnswers = new Set(BANK.flatMap((question) => question.answers.map(normalize)));
  const ids = new Set<string>();
  const flags: string[] = [];
  const warnings: string[] = [];

  questions.forEach((question, index) => {
    const label = `#${index + 1} ${question.id || '(no id)'}`;
    if (!question.id || ids.has(question.id)) flags.push(`${label}: missing or duplicate id`);
    ids.add(question.id);
    if (!CATEGORIES.includes(question.category as (typeof CATEGORIES)[number])) {
      flags.push(`${label}: category not in the game's list (${question.category})`);
    }
    if (![1, 2, 3].includes(question.difficulty)) flags.push(`${label}: difficulty ${question.difficulty}`);
    if (!question.question?.trim().endsWith('?')) flags.push(`${label}: no question mark`);
    if (!Array.isArray(question.answers) || !question.answers.length) flags.push(`${label}: no answers`);
    if (bankTexts.has(normalize(question.question ?? ''))) flags.push(`${label}: same text as a bank question`);
    const normalizedQuestion = ` ${normalize(question.question ?? '')} `;
    for (const answer of question.answers ?? []) {
      if (bankAnswers.has(normalize(answer))) {
        warnings.push(`${label}: answer "${answer}" already appears in the bank`);
      }
      const token = normalize(answer);
      if (token.length >= 4 && normalizedQuestion.includes(` ${token} `)) {
        flags.push(`${label}: answer "${answer}" appears in the question`);
      }
    }
    const words = (question.answers?.[0] ?? '').trim().split(/\s+/).filter(Boolean).length;
    if (words > 3) flags.push(`${label}: primary answer is ${words} words`);
  });

  const difficulties = questions.map((question) => question.difficulty);
  if (new Set(difficulties).size < 3) flags.push('difficulty spread is not mixed');

  return { flags, warnings };
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const topics = args.filter((arg) => !arg.startsWith('--'));
  const chosen = topics.length ? topics : DEFAULT_TOPICS;
  if (chosen.length !== 4) {
    console.error(`Expected exactly 4 topics, got ${chosen.length}.`);
    return 2;
  }

  if (dryRun) {
    const prompt = buildPrompt(chosen);
    console.log(prompt);
    console.log(`\n[prompt: ${prompt.length} chars, roughly ${Math.round(prompt.length / 3.6)} input tokens]`);
    return 0;
  }

  loadEnv();
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error('BLOCKED: OPENAI_API_KEY is not set (no .env in this project).');
    console.error('Add it via Freebuff Desktop → Account → Developer API, or create .env with:');
    console.error('  OPENAI_API_KEY=...');
    console.error('Never paste the key into chat.');
    return 2;
  }

  const body = {
    model: MODEL,
    temperature: 0.7,
    max_tokens: 2500,
    messages: [
      { role: 'system', content: 'Je bent een nauwkeurige Nederlandse trivia-redacteur. Antwoord uitsluitend met JSON.' },
      { role: 'user', content: buildPrompt(chosen) },
    ],
  };

  console.log(`POST ${BASE_URL}/chat/completions  model=${MODEL}`);
  console.log(`topics: ${chosen.join(' | ')}\n`);

  const started = performance.now();
  const response = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });
  const latencyMs = Math.round(performance.now() - started);
  const raw = await response.text();

  if (!response.ok) {
    console.error(`HTTP ${response.status} after ${latencyMs} ms`);
    console.error(raw.slice(0, 1200));
    return 1;
  }

  const payload = JSON.parse(raw) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    model?: string;
  };
  const content = payload.choices?.[0]?.message?.content ?? '';
  writeFileSync(path.join(tmpdir(), 'metmes-generation-sample.json'), content);

  let parsed: { questions?: Question[] };
  try {
    parsed = JSON.parse(stripFences(content)) as { questions?: Question[] };
  } catch {
    console.error('Model did not return parseable JSON. Raw content:');
    console.error(content.slice(0, 2000));
    return 1;
  }

  const questions = parsed.questions ?? [];
  const usage = payload.usage ?? {};
  const price = PRICES[MODEL];
  const inputTokens = usage.prompt_tokens ?? 0;
  const outputTokens = usage.completion_tokens ?? 0;
  const costUsd = price
    ? (inputTokens / 1_000_000) * price.input + (outputTokens / 1_000_000) * price.output
    : null;

  console.log(`Latency: ${latencyMs} ms   (${questions.length} questions)\n`);
  questions.forEach((question, index) => {
    console.log(`${index + 1}. [${question.category} | ${question.difficulty}] ${question.question}`);
    console.log(`   → ${(question.answers ?? []).join(' / ')}   (${question.id})`);
  });

  const { flags, warnings } = runChecks(questions);
  console.log(`\nChecks: ${flags.length ? `${flags.length} flag(s)` : 'clean'}`);
  for (const flag of flags) console.log(`  - ${flag}`);
  if (warnings.length) {
    console.log(`Warnings: ${warnings.length}`);
    for (const warning of warnings) console.log(`  - ${warning}`);
  }

  const questionLengths = questions.map((question) => question.question?.length ?? 0);
  const bankLengths = BANK.map((question) => question.question.length);
  const average = (values: number[]) => Math.round(values.reduce((sum, value) => sum + value, 0) / (values.length || 1));

  console.log('\nSize against the bank:');
  console.log(`  question length  avg ${average(questionLengths)} / max ${Math.max(0, ...questionLengths)} chars`);
  console.log(`  bank reference   avg ${average(bankLengths)} / max ${Math.max(...bankLengths)} chars`);

  console.log('\nUsage:');
  console.log(`  input ${inputTokens}  output ${outputTokens}  total ${usage.total_tokens ?? inputTokens + outputTokens}`);
  console.log(
    `  cost  ${costUsd === null ? 'unknown model in price table' : `$${costUsd.toFixed(5)} (list price)`}`,
  );
  if (costUsd !== null && questions.length) {
    const perQuestion = costUsd / questions.length;
    console.log(
      `  extrapolated  $${(perQuestion * 36).toFixed(5)} for a 9-round pool (36 questions, list price)`,
    );
  }
  console.log(`\nRaw payload: ${path.join(tmpdir(), 'metmes-generation-sample.json')}`);
  return flags.length ? 1 : 0;
}

main().then((code) => process.exit(code));
