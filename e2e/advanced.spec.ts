import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { answerFor, assertEndScreen, startGame } from './game';

const WRONG = (index: number) => `zzxq onjuist antwoord ${index + 1}`;

type Mode = 'correct' | 'wrong';

function answersFor(texts: string[], mode: Mode): string[] {
  return texts.map((text, index) =>
    mode === 'correct' ? answerFor(text) : WRONG(index),
  );
}

async function readQuestions(
  page: Page,
): Promise<{ texts: string[]; categories: string[] }> {
  await expect(page.locator('.qsheet .qcard')).toHaveCount(4);
  const texts = (await page.locator('.qsheet .qcard-text').allTextContents()).map(
    (text) => text.trim(),
  );
  const categories = (await page
    .locator('.qsheet .qcard-cat')
    .allTextContents()).map((text) => text.trim());
  expect(new Set(texts).size).toBe(4);
  for (const text of texts) answerFor(text);
  return { texts, categories };
}

function expectedStake(round: number): number {
  return round === 1 ? 10 : round === 2 ? 20 : round === 3 ? 40 : 80;
}

async function clickWhenVisible(
  locator: ReturnType<Page['locator']>,
  timeout = 3000,
): Promise<boolean> {
  if (!(await locator.isVisible())) return false;
  try {
    await locator.click({ timeout });
    return true;
  } catch {
    return false;
  }
}

async function betUntilReveal(
  page: Page,
  stopSelector = '.stage--reveal, .stage--shootout',
): Promise<void> {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (await page.locator(stopSelector).isVisible()) return;

    const controls = page.locator('.bid-controls');
    const call = controls.getByRole('button', { name: /^Meegaan ·/ }).first();
    const check = controls.getByRole('button', { name: /^Check/ }).first();
    const raise = controls
      .getByRole('button', { name: /^(Open de inzet|Verhoog) ·/ })
      .first();
    const pass = controls.getByRole('button', { name: 'Pas', exact: true }).first();

    if (await call.isVisible()) {
      await call.click();
      continue;
    }
    if (await check.isVisible()) {
      await check.click();
      continue;
    }
    if (await raise.isVisible()) {
      await raise.click();
      continue;
    }
    if (await pass.isVisible()) {
      await pass.click();
      continue;
    }
    await page.waitForTimeout(100);
  }
  throw new Error('The betting round never reached the reveal.');
}

/** Local games: the player whose turn it is reads their name off the stage. */
async function activeName(page: Page): Promise<string> {
  const heading = (
    (await page.locator('.stage--answering h2').first().textContent()) ?? ''
  ).trim();
  const match = heading.match(/Aan de beurt:\s*(.+)$/);
  if (!match) throw new Error(`Could not read the active answerer from "${heading}"`);
  return match[1].trim();
}

async function lockLocalSheets(
  page: Page,
  texts: string[],
  strategies: Record<string, Mode>,
): Promise<void> {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (await page.locator('.stage--blind-betting').isVisible()) return;

    const curtain = page.getByRole('button', {
      name: 'Ik ben klaar om te antwoorden',
    });
    if (await curtain.isVisible()) {
      await curtain.click();
      await page.waitForTimeout(60);
      continue;
    }

    const inputs = page.locator('.answer-input');
    if (await inputs.first().isVisible()) {
      await expect(inputs).toHaveCount(4);
      const name = await activeName(page);
      const mode = strategies[name] ?? 'wrong';
      const answers = answersFor(texts, mode);
      for (let index = 0; index < 4; index++) {
        await inputs.nth(index).fill(answers[index]);
      }
      await expect(page.locator('.answer-filled')).toContainText('4 van 4 ingevuld');
      await page.getByRole('button', { name: /Briefje op slot/ }).click();
      await page.waitForTimeout(80);
      continue;
    }

    await page.waitForTimeout(100);
  }
  throw new Error('The local answering phase never reached blind betting.');
}

async function playLocalShootout(page: Page, humanNames: string[]): Promise<void> {
  await expect(page.locator('.stage--shootout')).toBeVisible();
  const deadline = Date.now() + 150_000;

  while (Date.now() < deadline) {
    if (await page.locator('.shootout-result').isVisible()) break;

    const input = page.locator('#shootout-input');
    if (await input.isVisible()) {
      const text = (
        (await page.locator('.stage--shootout .qcard-text').first().textContent()) ?? ''
      ).trim();
      await input.fill(answerFor(text));
      await page.getByRole('button', { name: 'Antwoord', exact: true }).click();
      await page.waitForTimeout(150);
      continue;
    }

    const buzzers = page.locator('.buzzer');
    const count = await buzzers.count();
    for (let index = 0; index < count; index++) {
      const buzzer = buzzers.nth(index);
      if (!(await buzzer.isEnabled())) continue;
      const label = (await buzzer.textContent()) ?? '';
      if (!humanNames.some((name) => label.includes(name))) continue;
      await buzzer.click({ timeout: 1500 }).catch(() => {});
      break;
    }
    await page.waitForTimeout(100);
  }

  await expect(page.locator('.shootout-result')).toBeVisible();
  await page.getByRole('button', { name: /^Verder/ }).click();
  await expect(page.locator('.stage--reveal')).toBeVisible();
}

async function playLocalRound(
  page: Page,
  options: {
    round: number;
    totalRounds: number;
    names: string[];
    strategies: Record<string, Mode>;
    deck: 'classic' | 'memes';
  },
): Promise<{ texts: string[]; categories: string[] }> {
  const { round, totalRounds, names, strategies, deck } = options;

  await expect(page.locator('.round-pill')).toHaveText(`Ronde ${round} / ${totalRounds}`);
  await expect(page.locator('.stage--answering')).toBeVisible();
  await expect(page.locator('.stake-strip strong')).toContainText(
    String(expectedStake(round)),
  );

  const { texts, categories } = await readQuestions(page);
  if (deck === 'memes') {
    expect(categories.every((category) => category === 'Memes')).toBe(true);
    await expect(page.locator('.category-pill').first()).toContainText('Memes');
  } else {
    expect(new Set(categories).size).toBe(4);
    await expect(page.locator('.category-pill').first()).toContainText('4 categorieën');
  }
  const correct = texts.map(answerFor);

  await page.getByRole('button', { name: /deel de briefjes uit/ }).click();
  await lockLocalSheets(page, texts, strategies);
  await expect(page.locator('.stage--blind-betting')).toBeVisible();
  await betUntilReveal(page, '.stage--answer-reveal, .stage--shootout');

  await expect(page.locator('.stage--answer-reveal')).toBeVisible();
  const shown = (
    await page
      .locator('.stage--answer-reveal .reveal-q-correct strong')
      .allTextContents()
  ).map((text) => text.trim());
  expect(shown).toEqual(correct);
  await expect(page.locator('.stage--answer-reveal .reveal-a')).toHaveCount(4);
  await expect(page.locator('.stage--answer-reveal .bet-history')).toBeVisible();

  await page.getByRole('button', { name: /Naar de inzetronde/ }).click();
  await betUntilReveal(page);
  if (await page.locator('.stage--shootout').isVisible()) {
    await playLocalShootout(page, names);
  }

  await expect(page.locator('.stage--reveal')).toBeVisible();
  await expect(page.locator('.stage--reveal h2')).toHaveText('Zo viel het briefje');
  for (const [name, mode] of Object.entries(strategies)) {
    await expect(
      page.locator('.score-card').filter({ hasText: name }),
    ).toContainText(`${mode === 'correct' ? 4 : 0} van 4 goed`);
  }
  await expect(page.locator('.pot-summary')).toHaveClass(/is-won/);
  await expect(page.locator('.bet-history')).toBeVisible();
  expect(await page.locator('.score-card.is-winner').count()).toBe(1);

  await page
    .getByRole('button', {
      name: round === totalRounds ? /Naar de eindstand/ : /Volgende ronde/,
    })
    .click();
  return { texts, categories };
}

async function playLocalGame(
  page: Page,
  options: {
    names: string[];
    strategies: Record<string, Mode>;
    rounds: number;
    deck: 'classic' | 'memes';
  },
): Promise<Set<string>> {
  const { names, strategies, rounds, deck } = options;
  const seen = new Set<string>();
  for (let round = 1; round <= rounds; round++) {
    const { texts } = await playLocalRound(page, {
      round,
      totalRounds: rounds,
      names,
      strategies,
      deck,
    });
    for (const text of texts) seen.add(text);
  }
  expect(seen.size).toBe(rounds * 4);
  return seen;
}

interface OnlineTable {
  contexts: BrowserContext[];
  pages: Page[];
  names: string[];
  code: string;
}

async function waitForHealth(port: number, child: ChildProcess): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Server on port ${port} exited early with code ${child.exitCode}`);
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      if (response.ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Server on port ${port} did not answer in time.`);
}

function spawnServer(port: number): ChildProcess {
  return spawn(
    process.execPath,
    ['--import', 'tsx', 'server/main.ts', '--serve'],
    {
      cwd: process.cwd(),
      env: { ...process.env, PORT: String(port) },
      stdio: 'ignore',
      windowsHide: true,
    },
  );
}

async function stopServer(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>((resolve) => {
    child.once('exit', () => resolve());
    child.kill();
    setTimeout(() => {
      child.kill('SIGKILL');
      resolve();
    }, 4000);
  });
}

async function startOnlineTable(
  browser: Browser,
  baseURL: string,
  options: { names: string[]; rounds: number; deck: 'classic' | 'memes' },
): Promise<OnlineTable> {
  const { names, rounds, deck } = options;
  const contexts: BrowserContext[] = [];
  const pages: Page[] = [];

  const openPage = async (): Promise<Page> => {
    const context = await browser.newContext({ baseURL });
    contexts.push(context);
    const page = await context.newPage();
    pages.push(page);
    return page;
  };

  const host = await openPage();
  await host.goto('/');
  await expect(host.locator('.table-card--online')).toBeVisible();
  await host.getByRole('textbox', { name: 'Jouw naam' }).fill(names[0]);
  await host.locator('.settings-disclosure summary').click();
  await host
    .locator('.deck-switch button')
    .filter({ hasText: deck === 'classic' ? 'Klassiek' : 'Memes' })
    .click();
  await host
    .locator('.settings-body .segmented')
    .getByRole('button', { name: String(rounds), exact: true })
    .click();
  await host.getByRole('button', { name: /^Tafel maken/ }).click();
  await expect(host.locator('.room-code')).toBeVisible();
  const code = ((await host.locator('.room-code').textContent()) ?? '').trim();
  expect(code).toMatch(/^[A-Z2-9]{5}$/);

  for (let index = 1; index < names.length; index++) {
    const guest = await openPage();
    await guest.goto(`/?room=${code}`);
    await expect(guest.locator('.table-card--online')).toBeVisible();
    await guest.getByRole('textbox', { name: 'Jouw naam' }).fill(names[index]);
    await guest.getByRole('button', { name: /^Aan tafel/ }).click();
    await expect(guest.locator('.room-card')).toBeVisible();
    await expect(guest.locator('.room-code')).toHaveText(code);
    await expect(guest.locator('.room-players')).toContainText(names[index]);
  }

  for (const name of names) {
    await expect(host.locator('.room-players')).toContainText(name);
  }
  const start = host.getByRole('button', { name: /Start het spel/ });
  await expect(start).toBeEnabled();
  await start.click();
  for (const page of pages) {
    await expect(page.locator('.stage--answering')).toBeVisible();
  }
  return { contexts, pages, names, code };
}

async function closeOnlineTable(table: OnlineTable): Promise<void> {
  for (const context of table.contexts) {
    await context.close();
  }
}

async function fillOnlineSheet(
  page: Page,
  texts: string[],
  mode: Mode,
): Promise<void> {
  const inputs = page.locator('.answer-input');
  await expect(inputs).toHaveCount(4);
  const answers = answersFor(texts, mode);
  for (let index = 0; index < 4; index++) {
    await inputs.nth(index).fill(answers[index]);
  }
  await expect(page.locator('.answer-filled')).toContainText('4 van 4 ingevuld');
  await page.getByRole('button', { name: /Briefje op slot/ }).click();
}

async function betOnline(
  pages: Page[],
  stopSelector = '.stage--reveal, .stage--shootout',
): Promise<void> {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (await pages[0].locator(stopSelector).isVisible()) return;

    let acted = false;
    for (const page of pages) {
      const controls = page.locator('.bid-controls');
      if (!(await controls.first().isVisible())) continue;

      const buttons = [
        controls.getByRole('button', { name: /^Meegaan ·/ }).first(),
        controls.getByRole('button', { name: /^Check/ }).first(),
        controls.getByRole('button', { name: /^(Open de inzet|Verhoog) ·/ }).first(),
        controls.getByRole('button', { name: 'Pas', exact: true }).first(),
      ];
      let target: ReturnType<Page['locator']> | null = null;
      for (const button of buttons) {
        if (await button.isVisible()) {
          target = button;
          break;
        }
      }
      if (!target) continue;

      if (await clickWhenVisible(target)) {
        acted = true;
        await page
          .waitForFunction(
            () =>
              !document.querySelector('.bid-controls') ||
              Boolean(
                document.querySelector(
                  '.stage--answer-reveal, .stage--reveal, .stage--shootout',
                ),
              ),
            undefined,
            { timeout: 5000 },
          )
          .catch(() => {});
        break;
      }
    }
    if (acted) continue;
    await pages[0].waitForTimeout(120);
  }
  throw new Error('The online betting round never reached the reveal.');
}

async function playOnlineRound(
  table: OnlineTable,
  options: {
    round: number;
    totalRounds: number;
    strategies: Record<string, Mode>;
    deck: 'classic' | 'memes';
  },
): Promise<{ texts: string[]; categories: string[] }> {
  const { pages, names } = table;
  const { round, totalRounds, strategies, deck } = options;

  for (const page of pages) {
    await expect(page.locator('.round-pill')).toHaveText(
      `Ronde ${round} / ${totalRounds}`,
    );
    await expect(page.locator('.stage--answering')).toBeVisible();
  }

  const { texts, categories } = await readQuestions(pages[0]);
  for (const page of pages) {
    await expect(page.locator('.qsheet .qcard-text')).toHaveText(texts);
  }
  if (deck === 'memes') {
    expect(categories.every((category) => category === 'Memes')).toBe(true);
    await expect(pages[0].locator('.category-pill').first()).toContainText('Memes');
  } else {
    expect(new Set(categories).size).toBe(4);
    await expect(pages[0].locator('.category-pill').first()).toContainText(
      '4 categorieën',
    );
  }
  const correct = texts.map(answerFor);

  await pages[0].getByRole('button', { name: /deel de briefjes uit/ }).click();
  for (const page of pages) {
    await expect(page.locator('.answer-input')).toHaveCount(4);
  }

  for (let index = 0; index < pages.length; index++) {
    const page = pages[index];
    const name = names[index];
    await fillOnlineSheet(page, texts, strategies[name] ?? 'wrong');
    if (index < pages.length - 1) {
      await expect(page.locator('.handoff--waiting')).toContainText(
        /Nog aan het schrijven:/,
      );
    }
  }

  for (const page of pages) {
    await expect(page.locator('.stage--blind-betting')).toBeVisible();
  }
  await betOnline(pages, '.stage--answer-reveal');

  for (const page of pages) {
    await expect(page.locator('.stage--answer-reveal')).toBeVisible();
    const shown = (
      await page
        .locator('.stage--answer-reveal .reveal-q-correct strong')
        .allTextContents()
    ).map((text) => text.trim());
    expect(shown).toEqual(correct);
    await expect(page.locator('.stage--answer-reveal .bet-history')).toBeVisible();
  }

  await pages[0].getByRole('button', { name: /Naar de inzetronde/ }).click();
  for (const page of pages) {
    await expect(page.locator('.stage--betting')).toBeVisible();
  }
  await betOnline(pages);

  for (const page of pages) {
    await expect(page.locator('.stage--reveal')).toBeVisible();
    await expect(page.locator('.stage--reveal h2')).toHaveText('Zo viel het briefje');
    for (const [name, mode] of Object.entries(strategies)) {
      await expect(
        page.locator('.score-card').filter({ hasText: name }),
      ).toContainText(`${mode === 'correct' ? 4 : 0} van 4 goed`);
    }
    await expect(page.locator('.pot-summary')).toHaveClass(/is-won/);
    expect(await page.locator('.score-card.is-winner').count()).toBe(1);
  }

  await pages[0]
    .getByRole('button', {
      name: round === totalRounds ? /Naar de eindstand/ : /Volgende ronde/,
    })
    .click();
  return { texts, categories };
}

async function playOnlineGame(
  table: OnlineTable,
  options: {
    rounds: number;
    strategies: Record<string, Mode>;
    deck: 'classic' | 'memes';
    winner: string;
  },
): Promise<{ seen: Set<string>; firstRoundTexts: string[] }> {
  const { rounds, strategies, deck, winner } = options;
  const seen = new Set<string>();
  let firstRoundTexts: string[] = [];
  for (let round = 1; round <= rounds; round++) {
    const { texts } = await playOnlineRound(table, {
      round,
      totalRounds: rounds,
      strategies,
      deck,
    });
    if (round === 1) firstRoundTexts = texts;
    for (const text of texts) seen.add(text);
  }
  expect(seen.size).toBe(rounds * 4);

  for (const page of table.pages) {
    await assertEndScreen(page, { players: table.names.length });
    await expect(page.locator('.end-title')).toHaveText(`${winner} wint`);
  }
  return { seen, firstRoundTexts };
}

test.describe('advanced playtesting', () => {
  test('startscherm toont de nieuwe vraagaantallen en ronde-opties', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.table-card--online')).toBeVisible();
    await page.locator('.settings-disclosure summary').click();
    await expect(page.locator('.deck-switch')).toContainText(
      '440 vragen · 11 categorieën',
    );
    await expect(page.locator('.deck-switch')).toContainText('60 memevragen');

    await expect(page.locator('.settings-body .segmented')).toContainText('9');
    await page.locator('.deck-switch button').filter({ hasText: 'Memes' }).click();
    await expect(page.locator('.settings-body .segmented')).not.toContainText('9');
    await expect(
      page.locator('.settings-body .segmented').getByRole('button', { name: '5', exact: true }),
    ).toBeVisible();
    await expect(
      page.locator('.settings-body .segmented').getByRole('button', { name: '7', exact: true }),
    ).toBeVisible();
    await page.locator('.deck-switch button').filter({ hasText: 'Klassiek' }).click();
    await expect(
      page.locator('.settings-body .segmented').getByRole('button', { name: '9', exact: true }),
    ).toBeVisible();
  });

  test('leeg briefje: waarschuwing en bewust leeg inleveren', async ({ page }) => {
    test.setTimeout(60_000);
    await startGame(page, {
      mode: 'local',
      names: ['Anna', 'Bram', 'Cas'],
      rounds: 5,
    });
    await page.getByRole('button', { name: /deel de briefjes uit/ }).click();
    await page
      .getByRole('button', { name: 'Ik ben klaar om te antwoorden' })
      .click();
    await expect(page.locator('.answer-input').first()).toBeVisible();
    await page.getByRole('button', { name: /Briefje op slot/ }).click();
    await expect(page.locator('.bid-warning')).toContainText(
      'Je hebt nog niets ingevuld',
    );
    await expect(page.locator('.stage--answering')).toBeVisible();
    await page.getByRole('button', { name: 'Leeg briefje inleveren' }).click();
    await expect(page.locator('.answer-pill.is-locked')).toHaveCount(1);
    await expect(page.locator('.stage--answering h2')).toContainText('Aan de beurt: Cas');
  });

  test('lokaal met drie spelers speelt een klassieke avond van negen rondes uit', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await startGame(page, {
      mode: 'local',
      names: ['Anna', 'Bram', 'Cas'],
      rounds: 9,
    });
    const seen = await playLocalGame(page, {
      names: ['Anna', 'Bram', 'Cas'],
      strategies: { Anna: 'correct', Bram: 'wrong', Cas: 'wrong' },
      rounds: 9,
      deck: 'classic',
    });
    expect(seen.size).toBe(36);
    await assertEndScreen(page);
    await expect(page.locator('.end-title')).toHaveText('Anna wint');
  });

  test('lokaal met drie spelers speelt zeven meme-rondes uit', async ({ page }) => {
    test.setTimeout(240_000);
    await startGame(page, {
      mode: 'local',
      deck: 'memes',
      names: ['Anna', 'Bram', 'Cas'],
      rounds: 7,
    });
    const seen = await playLocalGame(page, {
      names: ['Anna', 'Bram', 'Cas'],
      strategies: { Anna: 'wrong', Bram: 'correct', Cas: 'wrong' },
      rounds: 7,
      deck: 'memes',
    });
    expect(seen.size).toBe(28);
    await assertEndScreen(page);
    await expect(page.locator('.end-title')).toHaveText('Bram wint');
  });

  test('lokaal duo met een bot speelt een klassieke avond uit', async ({ page }) => {
    test.setTimeout(300_000);
    await startGame(page, {
      mode: 'duo',
      names: ['Hidde', 'Gast'],
      rounds: 5,
    });
    const seen = await playLocalGame(page, {
      names: ['Hidde', 'Gast'],
      strategies: { Hidde: 'correct', Gast: 'wrong' },
      rounds: 5,
      deck: 'classic',
    });
    expect(seen.size).toBe(20);
    await assertEndScreen(page);
    await expect(page.locator('.end-title')).toContainText(/wint|Gedeelde winst/);
  });

  test('lange sessie: klassiek, rematch, daarna memes in dezelfde browser', async ({
    page,
  }) => {
    test.setTimeout(360_000);
    await startGame(page, {
      mode: 'local',
      names: ['Ada', 'Bo', 'Cy'],
      rounds: 5,
    });
    const first = await playLocalGame(page, {
      names: ['Ada', 'Bo', 'Cy'],
      strategies: { Ada: 'correct', Bo: 'wrong', Cy: 'wrong' },
      rounds: 5,
      deck: 'classic',
    });
    expect(first.size).toBe(20);
    await assertEndScreen(page);
    await expect(page.locator('.end-title')).toHaveText('Ada wint');

    await page.getByRole('button', { name: /Nog een potje/ }).click();
    await expect(page.locator('.round-pill')).toHaveText('Ronde 1 / 5');
    const second = await playLocalGame(page, {
      names: ['Ada', 'Bo', 'Cy'],
      strategies: { Ada: 'correct', Bo: 'wrong', Cy: 'wrong' },
      rounds: 5,
      deck: 'classic',
    });
    expect(second.size).toBe(20);
    await assertEndScreen(page);

    await page.getByRole('button', { name: 'Terug naar het menu' }).click();
    await expect(page.locator('.table-card--online')).toBeVisible();
    await startGame(page, {
      mode: 'local',
      deck: 'memes',
      names: ['Ada', 'Bo', 'Cy'],
      rounds: 5,
    });
    const third = await playLocalGame(page, {
      names: ['Ada', 'Bo', 'Cy'],
      strategies: { Ada: 'correct', Bo: 'wrong', Cy: 'wrong' },
      rounds: 5,
      deck: 'memes',
    });
    expect(third.size).toBe(20);
    await assertEndScreen(page);
  });

  test('online met twee spelers: meme-tafel, rematch en uitspelerswissel', async ({
    browser,
  }) => {
    test.setTimeout(300_000);
    const baseURL = test.info().project.use.baseURL as string;
    const table = await startOnlineTable(browser, baseURL, {
      names: ['Hidde', 'Gast'],
      rounds: 5,
      deck: 'memes',
    });
    try {
      await playOnlineGame(table, {
        rounds: 5,
        deck: 'memes',
        strategies: { Hidde: 'wrong', Gast: 'correct' },
        winner: 'Gast',
      });

      // Rematch from the end screen restarts a fresh game for both tabs.
      await table.pages[0].getByRole('button', { name: /Nog een potje/ }).click();
      for (const page of table.pages) {
        await expect(page.locator('.round-pill')).toHaveText('Ronde 1 / 5');
        await expect(page.locator('.stage--answering')).toBeVisible();
      }
      await playOnlineGame(table, {
        rounds: 5,
        deck: 'memes',
        strategies: { Hidde: 'correct', Gast: 'wrong' },
        winner: 'Hidde',
      });
    } finally {
      await closeOnlineTable(table);
    }
  });

  test('online met drie spelers speelt een klassieke tafel uit', async ({ browser }) => {
    test.setTimeout(300_000);
    const baseURL = test.info().project.use.baseURL as string;
    const names = ['Hidde', 'Gast', 'Piet'];
    const table = await startOnlineTable(browser, baseURL, {
      names,
      rounds: 5,
      deck: 'classic',
    });
    try {
      await expect(table.pages[0].locator('.seat')).toHaveCount(3);
      await expect(table.pages[0].locator('.seat--bot')).toHaveCount(0);
      const { seen } = await playOnlineGame(table, {
        rounds: 5,
        deck: 'classic',
        strategies: { Hidde: 'correct', Gast: 'wrong', Piet: 'wrong' },
        winner: 'Hidde',
      });
      expect(seen.size).toBe(20);
      for (const page of table.pages) {
        await expect(page.locator('.leaderboard-row')).toHaveCount(3);
      }
    } finally {
      await closeOnlineTable(table);
    }
  });

  test('online met drie spelers speelt een meme-tafel uit', async ({ browser }) => {
    test.setTimeout(300_000);
    const baseURL = test.info().project.use.baseURL as string;
    const names = ['Hidde', 'Gast', 'Piet'];
    const table = await startOnlineTable(browser, baseURL, {
      names,
      rounds: 5,
      deck: 'memes',
    });
    try {
      const { seen } = await playOnlineGame(table, {
        rounds: 5,
        deck: 'memes',
        strategies: { Hidde: 'wrong', Gast: 'correct', Piet: 'wrong' },
        winner: 'Gast',
      });
      expect(seen.size).toBe(20);
    } finally {
      await closeOnlineTable(table);
    }
  });

  test('een serverherstart geeft een nette melding en geen kapotte lobby', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const port = 8898;
    let server = spawnServer(port);
    let context: BrowserContext | null = null;
    try {
      await waitForHealth(port, server);
      context = await browser.newContext({ baseURL: `http://127.0.0.1:${port}` });
      const page = await context.newPage();
      await page.goto('/');
      await expect(page.locator('.table-card--online')).toBeVisible();
      await page.getByRole('textbox', { name: 'Jouw naam' }).fill('Hidde');
      await page.getByRole('button', { name: /^Tafel maken/ }).click();
      await expect(page.locator('.room-code')).toBeVisible();

      await stopServer(server);
      server = spawnServer(port);
      await waitForHealth(port, server);

      await expect(page.locator('.table-card--online')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole('alert')).toContainText(/bestaat niet meer|verlopen/i, {
        timeout: 30_000,
      });
    } finally {
      if (context) await context.close();
      await stopServer(server);
    }
  });
});
