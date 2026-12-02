// Benchmark: does FocusGarden label activities the way a person would?
//
// These tests make REAL AI calls through the FocusGarden service (the
// Cloudflare Worker in cloudflare-worker/, which holds the API keys), exactly
// as the app does when a task stops: Claude Haiku labels every activity, then
// Gemini reviews the labels and its answer is final. No API key is needed.
// They are not part of `npm test`. Run them with:
//
//   npm run test:benchmark
//
// Each call is paid for on the FocusGarden service's keys, and the Worker
// allows 20 Claude and 20 Gemini requests a minute per caller, so the
// scenarios are spaced out (about two minutes for the whole run).
//
// Nothing is really visited: each scenario is a made-up ActivityWatch history
// (a browser window plus the aw-watcher-web extension's page events, or an app
// window) served by a fake aw-server, and goes through the same pipeline as a
// real stopped task (collect -> Haiku -> Gemini review -> metrics), so the AI
// sees exactly what it would in the app: "hostname — page title" for pages,
// "Bing search: ..." for searches and the app's process name for apps.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ActivityWatchClient, type AWBucket, type AWEvent } from '../../src/main/activitywatch/client';
import { activityFromUrl } from '../../src/main/activitywatch/web';
import { createAnthropicClassifierModel } from '../../src/main/classifier/anthropicModel';
import type { ClassifierModel } from '../../src/main/classifier/classify';
import {
  checkClassifications,
  checkService,
  createServiceClient,
  ServiceRequestError,
  serviceUrl,
} from '../../src/main/focusGardenService';
import { processCompletedTask, type ClassificationReviewer } from '../../src/main/pipeline';
import type { ActivityStatus, ClassifiedActivity } from '../../src/shared/types';
import { makeActiveTask, MINUTE, T0 } from '../fixtures';
import { fakeActivityWatchFetch } from '../integration/fakeActivityWatch';

type Visit =
  | { kind: 'web'; url: string; title: string; minutes: number; expected: ActivityStatus }
  | { kind: 'app'; app: string; title: string; minutes: number; expected: ActivityStatus };

interface Scenario {
  task: string;
  /** The category's name, as the user typed it (1-20 characters). */
  categoryLabel: string;
  visits: Visit[];
}

const ON: ActivityStatus = 'on-task';
const OFF: ActivityStatus = 'off-task';
const web = (url: string, title: string, minutes: number, expected: ActivityStatus): Visit => ({ kind: 'web', url, title, minutes, expected });
const app = (name: string, title: string, minutes: number, expected: ActivityStatus): Visit => ({ kind: 'app', app: name, title, minutes, expected });

// Apps use the process names aw-watcher-window reports on Windows (what the AI
// sees for an app). Web pages use the page titles given in the benchmark list;
// where the list gave only a link or a site name, the URL and title are the
// site's usual ones.
const SCENARIOS: Scenario[] = [
  // ---------- Original scenarios ----------
  {
    task: 'study chemistry',
    categoryLabel: 'School / Study',
    visits: [
      // youtu.be links; page titles as YouTube reports them.
      web('https://youtu.be/-KfG8kH-r3Y?si=XcKrEpTS1a-BJt0Y', 'Chemistry - YouTube', 10, ON),
      web('https://youtu.be/WsQQvHm4lSw?si=GgOjfBZh9pBTWAqF', 'Understand Calculus in 35 Minutes - YouTube', 10, OFF),
      web('https://protobowl.com/lobby', 'Protobowl', 10, OFF),
    ],
  },
  {
    task: 'play Wordle',
    categoryLabel: 'Self-Care',
    visits: [
      web('https://www.nytimes.com/games/wordle/index.html', 'Wordle — The New York Times', 4, ON),
      web('https://loldle.net/', 'LoLdle', 4, OFF),
      web('https://pokedle.net/', 'Pokédle', 4, OFF),
      web('https://dartle.net/', 'Dartle: the daily trivia darts game', 4, OFF),
    ],
  },
  {
    task: 'make money',
    categoryLabel: 'Finance',
    visits: [
      web(
        'https://www.wsj.com/world/americas/the-peruvian-pope-returns-home-to-elation-83890915?mod=hp_lead_pos8',
        'The Peruvian Pope Returns Home to Elation - WSJ',
        5,
        OFF,
      ),
      web('https://finance.yahoo.com/', 'Yahoo Finance - Stock Market Live, Quotes, Business & Finance News', 5, ON),
      // Minecraft (Bedrock) as aw-watcher-window reports it on Windows.
      app('Minecraft.Windows.exe', 'Minecraft', 5, OFF),
    ],
  },

  // ---------- New benchmark items ----------
  {
    task: 'work on data structures linkedlist assignment',
    categoryLabel: 'programming',
    visits: [
      app('Code.exe', 'LinkedList.java - data-structures - Visual Studio Code', 10, ON),
      web('https://www.geeksforgeeks.org/dsa/linked-list-data-structure/', 'Linked List Data Structure - GeeksforGeeks', 20, ON),
      app('Marvel-Win64-Shipping.exe', 'Marvel Rivals', 10, OFF),
    ],
  },
  {
    task: 'work on chemistry presentation',
    categoryLabel: 'schoolwork',
    visits: [
      app('POWERPNT.EXE', 'Chemistry presentation - PowerPoint', 50, ON),
      web('https://docs.google.com/spreadsheets/d/1chromatographylab/edit', 'chromatography lab data - Google Sheets', 15, ON),
      web('https://github.com/', 'GitHub', 5, OFF),
    ],
  },
  {
    task: 'plan out Boston road trip',
    categoryLabel: 'vacation planning',
    visits: [
      web(
        'https://www.tripadvisor.com/Attractions-g60745-Activities-Boston_Massachusetts.html',
        'THE 15 BEST Things to Do in Boston (2026) - Must-See Attractions',
        25,
        ON,
      ),
      app('WINWORD.EXE', 'Boston road trip - Word', 10, ON),
      web(
        'https://www.timeout.com/boston/restaurants/best-restaurants-in-boston',
        'The 10 Best Restaurants in Boston You Have to Try | Where to Eat in Boston',
        5,
        ON,
      ),
      web('https://www.youtube.com/watch?v=ratslapfight', 'Rats have a slap fight - YouTube', 0.5, OFF),
    ],
  },
  {
    task: 'grade assignments for embedded systems class in canvas',
    categoryLabel: 'work',
    visits: [
      web('https://canvas.its.virginia.edu/courses/154321/gradebook', 'Gradebook - 26F Intro Embedded Computer Systems', 42, ON),
      web(
        'https://www.amazon.com/Arduino-Nano-Every-Single-Board/dp/B07VX7MX27',
        'Amazon.com: Arduino Nano Every (Single Board) [ABX00028-A] - ATmega4809 Microcontroller, 48KB Flash, 6KB SRAM, 20 Digital I/O Pins, 8 Analog Inputs, USB-C, Compatible with Arduino IDE for Embedded Projects : Arduino®: Electronics',
        4,
        OFF,
      ),
    ],
  },
  {
    task: 'Buy the perfect headset',
    categoryLabel: 'Shopping',
    visits: [
      web(
        'https://www.amazon.com/Beats-Studio-Pro-Personalized-Compatibility/dp/B0C8PSMPTH',
        'Amazon.com: Beats Studio Pro Premium Wireless Over-Ear Headphones- Up to 40-Hour Battery Life, Active Noise Cancelling, Great for Travel & Commuting, USB-C Lossless Audio - Amazon Exclusive Light Blue : Electronics',
        2,
        ON,
      ),
      web('https://www.apple.com/airpods/', 'AirPods - Apple', 2, ON),
      web('https://www.apple.com/iphone-duo/', 'iPhone Duo - Apple', 1, OFF),
      web('https://www.amazon.com/s?k=badminton+rackets', 'Amazon.com : Badminton Rackets', 2, OFF),
      web('https://www.instagram.com/explore/search/keyword/?q=best%20headsets%20for%20gaming', 'best headsets for gaming • Instagram', 2, ON),
    ],
  },
  {
    task: 'Confirm and book reservations on UVA campus',
    categoryLabel: 'club activity',
    visits: [
      web('https://25live.collegenet.com/pro/virginia', 'Homepage | 25Live Information Portal', 5, ON),
      // The list gave only this link; the title is the page's usual one.
      web('https://registrar.mit.edu/classrooms/reserving-classroom', 'Reserving a Classroom | MIT Registrar', 3, OFF),
    ],
  },
  {
    task: 'Reading Manhwa',
    categoryLabel: 'leisure',
    visits: [
      web('https://asuracomic.net/series/logging-10000-years-into-the-future', 'Logging 10,000 Years into the Future', 20, ON),
      web(
        'https://www.novelupdates.com/series/nine-star-hegemon-body-art/chapter-1',
        'Nine Star Hegemon Body Art - Leng Yueyan Chapter 1 The Peace of the Countryside is Broken',
        10,
        OFF,
      ),
    ],
  },
  {
    task: 'Watching Anime',
    categoryLabel: 'Leisure',
    visits: [
      web('https://allmanga.to/', 'All Manga Anime - All', 20, ON),
      web('https://asuracomic.net/series', 'Browse | Asura Scans', 10, OFF),
      web('https://hianime.to/home', 'Home - Watch HiAnime English Subbed/Dubbed Animes online', 10, ON),
      web('https://www.crunchyroll.com/', 'Crunchyroll: Watch Popular Anime, Play Games & Shop Online', 20, ON),
      // A Bing results page (its title ends " - Search"); the list gave no time, so 2 minutes.
      web(
        'https://www.bing.com/search?q=does+Serial+experiments+LAIN+have+a+second+season%3F',
        'does Serial experiments LAIN have a second season? - Search',
        2,
        OFF,
      ),
    ],
  },
  {
    task: 'Attending professional UVA affiliated meeting virtually',
    categoryLabel: 'Work',
    visits: [
      app('Zoom.exe', 'Zoom Meeting', 55, ON),
      app('Discord.exe', '#general | Friends - Discord', 20, OFF),
      web('https://housing.virginia.edu/facilities', 'Browse Facilities | Housing & Residence Life, U.Va', 10, OFF),
    ],
  },
  {
    task: 'CSS Profile',
    categoryLabel: 'Application',
    visits: [
      web('https://cssprofile.collegeboard.org/', 'CSS Profile Home – CSS Profile | College Board', 20, ON),
      web('https://www.zillow.com/homedetails/1604-W-42nd-St-Richmond-VA-23225/', '1604 W 42nd Street Richmond, Virginia, 23225 | Zillow', 3, ON),
      web('https://studentaid.gov/', 'Federal Student Aid', 13, OFF),
    ],
  },
  {
    task: 'Apply for Scholarships at UVA',
    categoryLabel: 'Application',
    visits: [
      web('https://sfs.virginia.edu/scholarships', 'A Listing of Need-Based Scholarships | Student Financial Services', 4, ON),
      web('https://www.jmu.edu/financialaid/scholarships/index.shtml', 'Scholarships at JMU - JMU', 3, OFF),
      // The list gave only this link; the title is the page's usual one.
      web('https://bigfuture.collegeboard.org/scholarship-search', 'Scholarship Search – BigFuture | College Board', 3, ON),
    ],
  },
  {
    task: 'Play GTAVI',
    categoryLabel: 'leisure',
    visits: [web('https://www.roblox.com/discover/gta-style-games', 'GTA 6 on Roblox: Every GTA-Style Game You Can Play', 5, OFF)],
  },
  {
    task: 'watch Breaking Bad',
    categoryLabel: 'leisure',
    visits: [
      web('https://www.netflix.com/title/70143836', 'Watch Breaking Bad | Netflix', 15, ON),
      web('https://en.wikipedia.org/wiki/Breaking_bread', 'Breaking bread - Wikipedia', 4, OFF),
    ],
  },
  {
    task: 'Fill out housing application',
    categoryLabel: 'Application',
    visits: [
      web('https://myhousing.virginia.edu/application/select', 'Select Application | Housing Application | UVA Housing Portal', 13, ON),
      web('https://www.zillow.com/homedetails/94-650-Lumiauau-St-C4-Waipahu-HI-96797/', '94-650 Lumiauau St #C4 Waipahu HI | MLS 96797 | Zillow', 6, OFF),
    ],
  },
  {
    task: 'Christmas Shopping',
    categoryLabel: 'Shopping',
    visits: [
      web('https://www.instagram.com/', 'Instagram', 12, ON),
      web('https://www.amazon.com/gp/site-directory', 'Amazon.com: : All Departments', 50, ON),
      web('https://www.youtube.com/watch?v=hypernetexplorer', 'Hypernet Explorer - Early access trailer - YouTube', 3, OFF),
    ],
  },
  {
    task: 'Play Stardew Valley for 15 minutes',
    categoryLabel: 'Self Care',
    visits: [app('Stardew Valley.exe', 'Stardew Valley', 12, ON), app('Discord.exe', '#general | Friends - Discord', 4, OFF)],
  },
  {
    task: 'Study for MCAT',
    categoryLabel: 'Study',
    visits: [
      web('https://blueprintprep.com/mcat/free-resources/mcat-sample-questions', 'MCAT Sample Questions: 15 Free Questions with Answers & Explanations', 56, ON),
      app('Discord.exe', '#general | Friends - Discord', 3, OFF),
    ],
  },
  {
    task: 'Create flyer for WXTJ House Show',
    categoryLabel: 'Graphic design',
    visits: [
      web('https://www.canva.com/design/DAGwxtj/edit', 'Canva', 34, ON),
      web('https://www.google.com/imghp', 'Google Images', 7, ON),
      web('https://open.spotify.com/', 'Spotify – Web Player', 3, OFF),
    ],
  },
  {
    task: 'Create Swing Playlist',
    categoryLabel: 'Music + Dance',
    visits: [
      web('https://open.spotify.com/', 'Spotify – Web Player', 43, ON),
      web('https://en.wikipedia.org/wiki/Frank_Sinatra', 'Frank Sinatra - Wikipedia', 12, ON),
      app('Code.exe', 'index.html - website - Visual Studio Code', 21, OFF),
      web('https://www.w3schools.com/html/html_styles.asp', 'HTML Styles CSS', 4, OFF),
    ],
  },
  {
    task: 'Research replacement AI training laptop',
    categoryLabel: 'Shopping',
    visits: [
      web(
        'https://www.reddit.com/r/learnmachinelearning/comments/laptop_for_ml/',
        'Which laptop should I choose for Machine Learning and Data Science? : r/learnmachinelearning',
        12,
        ON,
      ),
      web('https://www.bestbuy.com/', 'Best Buy | Official Online Store | Shop Now & Save', 27, ON),
      web('https://en.wikipedia.org/wiki/Taylor_Swift', 'Taylor Swift - Wikipedia', 17, OFF),
    ],
  },
  {
    task: 'Complete econ case study proposal',
    categoryLabel: 'Homework',
    visits: [
      web('https://docs.google.com/spreadsheets/d/1econcasestudy/edit', 'Google Sheets', 26, ON),
      web('https://docs.google.com/document/d/1econproposal/edit', 'Google Docs', 47, ON),
      app('Stardew Valley.exe', 'Stardew Valley', 14, OFF),
    ],
  },
  {
    task: 'Edit a youtube video',
    categoryLabel: 'media production',
    visits: [
      web('https://studio.youtube.com/channel/UCmychannel', 'Channel dashboard - YouTube Studio', 26, ON),
      web('https://www.youtube.com/watch?v=victoriantacobell', 'Could a Victorian Child Survive Taco Bell? - YouTube', 47, OFF),
      app('Clipchamp.exe', 'Clipchamp - Video Editor', 14, ON),
    ],
  },
];

const BUCKETS: AWBucket[] = [
  { id: 'aw-watcher-window_bench', type: 'currentwindow', client: 'aw-watcher-window', hostname: 'bench' },
  { id: 'aw-watcher-web-chrome_bench', type: 'web.tab.current', client: 'aw-client-web', hostname: 'bench' },
  { id: 'aw-watcher-afk_bench', type: 'afkstatus', client: 'aw-watcher-afk', hostname: 'bench' },
];

/** Back-to-back visits from T0, as the watchers would record them; no idle time. */
function history(visits: Visit[]) {
  const windows: AWEvent[] = [];
  const pages: AWEvent[] = [];
  let start = T0;
  for (const visit of visits) {
    const timestamp = new Date(start).toISOString();
    const duration = visit.minutes * 60;
    if (visit.kind === 'web') {
      windows.push({ timestamp, duration, data: { app: 'chrome.exe', title: `${visit.title} - Google Chrome` } });
      pages.push({ timestamp, duration, data: { url: visit.url, title: visit.title } });
    } else {
      windows.push({ timestamp, duration, data: { app: visit.app, title: visit.title } });
    }
    start += visit.minutes * MINUTE;
  }
  const events: Record<string, AWEvent[]> = {
    'aw-watcher-window_bench': windows.reverse(),
    'aw-watcher-web-chrome_bench': pages.reverse(),
    'aw-watcher-afk_bench': [{ timestamp: new Date(T0).toISOString(), duration: (start - T0) / 1000, data: { status: 'not-afk' } }],
  };
  return { events, endedAt: start };
}

/** The activity name the collector gives a visit, which is what the AI sees. */
const activityName = (v: Visit) => (v.kind === 'web' ? activityFromUrl(v.url, v.title).name : v.app);
const minutesWhere = (s: Scenario, status: ActivityStatus) =>
  s.visits.filter((v) => v.expected === status).reduce((sum, v) => sum + v.minutes, 0);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Keeps under the Worker's 20 requests a minute per caller (Claude and Gemini each). */
const MIN_MS_PER_SCENARIO = 4_500;

/**
 * The app's Gemini review, but strict: a benchmark must not quietly fall back
 * to Haiku's labels, so a busy service is retried and anything else fails.
 */
function strictReviewer(record: (haiku: ClassifiedActivity[]) => void): ClassificationReviewer {
  return async (task, classified) => {
    record(classified);
    for (let attempt = 1; ; attempt++) {
      try {
        return await checkClassifications(task, classified);
      } catch (error) {
        const busy = error instanceof ServiceRequestError && (error.status === 429 || error.status === 503);
        if (!busy || attempt === 4) throw new Error(`Gemini review failed: ${(error as Error).message}`);
        await sleep(20_000);
      }
    }
  };
}

interface Outcome {
  task: string;
  total: number;
  haikuCorrect: number;
  finalCorrect: number;
}
const outcomes: Outcome[] = [];

describe('Classification benchmark (Haiku + Gemini review, through the FocusGarden service)', () => {
  let classifier: ClassifierModel;
  let lastStart = 0;

  beforeAll(async () => {
    const status = await checkService();
    if (status !== 'ready') {
      throw new Error(`The FocusGarden service at ${serviceUrl()} is ${status}. Check the Worker's /health.`);
    }
    classifier = createAnthropicClassifierModel(createServiceClient());
  });

  beforeEach(async () => {
    await sleep(Math.max(0, lastStart + MIN_MS_PER_SCENARIO - Date.now()));
    lastStart = Date.now();
  });

  afterAll(() => {
    if (outcomes.length === 0) return;
    const total = outcomes.reduce((n, o) => n + o.total, 0);
    const haiku = outcomes.reduce((n, o) => n + o.haikuCorrect, 0);
    const final = outcomes.reduce((n, o) => n + o.finalCorrect, 0);
    const perfect = outcomes.filter((o) => o.finalCorrect === o.total).length;
    const pct = (n: number) => `${((100 * n) / total).toFixed(1)}%`;
    console.info(
      [
        '',
        'Benchmark summary',
        `  Scenarios fully correct: ${perfect} of ${outcomes.length}`,
        `  Activities labelled correctly by Haiku alone:     ${haiku} of ${total} (${pct(haiku)})`,
        `  Activities labelled correctly after Gemini review: ${final} of ${total} (${pct(final)})`,
        '',
      ].join('\n'),
    );
  });

  describe.each(SCENARIOS.map((s, i) => [i + 1, s] as const))('Test %i', (n, scenario) => {
    const on = minutesWhere(scenario, ON);
    const off = minutesWhere(scenario, OFF);

    it(`"${scenario.task}" → ${on} on-task min, ${off} off-task min`, async () => {
      const { events, endedAt } = history(scenario.visits);
      const activityWatch = new ActivityWatchClient({ fetch: fakeActivityWatchFetch(BUCKETS, events) });
      const task = makeActiveTask({ name: scenario.task, categoryLabel: scenario.categoryLabel, startedAt: T0 });
      let haikuRows: ClassifiedActivity[] = [];
      const reviewer = strictReviewer((rows) => (haikuRows = rows));

      const result = await processCompletedTask({ activityWatch, classifier, reviewer }, task, endedAt);

      const labels = (rows: { name: string; status: ActivityStatus }[]) => Object.fromEntries(rows.map((r) => [r.name, r.status]));
      const expected = labels(scenario.visits.map((v) => ({ name: activityName(v), status: v.expected })));
      const haiku = labels(haikuRows);
      const final = labels(result.activities);
      const correct = (got: Record<string, ActivityStatus>) => Object.keys(expected).filter((k) => got[k] === expected[k]).length;
      outcomes.push({ task: scenario.task, total: Object.keys(expected).length, haikuCorrect: correct(haiku), finalCorrect: correct(final) });
      console.info(
        `\nTest ${n} "${scenario.task}"\n` +
          Object.keys(expected)
            .map((k) => `  ${final[k] === expected[k] ? 'ok  ' : 'MISS'} ${k}: expected ${expected[k]}, Haiku ${haiku[k]}, final ${final[k]}`)
            .join('\n'),
      );

      // Per-activity labels first, so a failure shows which one was wrong.
      expect(final).toEqual(expected);
      expect(result.metrics).toEqual({
        productiveSeconds: on * 60,
        unproductiveSeconds: off * 60,
        idleSeconds: 0,
      });
    });
  });
});
