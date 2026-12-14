import { once } from 'node:events';
import { createReadStream, createWriteStream, statSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { performance, monitorEventLoopDelay } from 'node:perf_hooks';
import { Worker } from 'node:worker_threads';
import {
  computeDescriptiveSummary,
  computeWilcoxonCriticalOrderIndex,
  runExploratoryLocationShift,
} from '../../packages/domain/src/exploratory-location-shift.ts';

const rowLimit = 50_000;
const byteLimit = 5 * 1024 * 1024;
const tempDirectory = await mkdtemp(join(tmpdir(), 'zora-spike4-'));
const csvPath = join(tempDirectory, 'synthetic-50k.csv');

function csvEscape(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === ',' && !quoted) {
      cells.push(cell);
      cell = '';
    } else {
      cell += char;
    }
  }
  if (quoted) throw new Error('Unclosed quoted CSV field');
  cells.push(cell);
  return cells;
}

async function createSyntheticCsv(): Promise<void> {
  const stream = createWriteStream(csvPath, { encoding: 'utf8' });
  stream.write('post_id,platform,views,impressions,caption\n');
  for (let index = 0; index < rowLimit; index += 1) {
    const formulaCell = index === 0 ? '=2+3' : String((index * 37) % 10_000);
    const caption = `Synthetic post ${String(index).padStart(6, '0')}, escaped "quote" ${'x'.repeat(12)}`;
    const row = [
      `post_${String(index).padStart(6, '0')}`,
      'INSTAGRAM',
      formulaCell,
      String(10_000 + (index % 2_500)),
      caption,
    ].map(csvEscape).join(',');
    if (!stream.write(`${row}\n`)) await once(stream, 'drain');
  }
  stream.end();
  await once(stream, 'finish');
}

function runWorker(): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./spike4-worker.ts', import.meta.url), {
      execArgv: ['--import', 'tsx'],
    });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => {
      if (code !== 0) reject(new Error(`Spike worker exited with code ${code}`));
    });
  });
}

async function verifyConcurrencyCaps(): Promise<{ maxRequests: number; maxHeavy: number }> {
  let activeRequests = 0;
  let activeHeavy = 0;
  let maxRequests = 0;
  let maxHeavy = 0;
  const requestSlots = Array.from({ length: 2 }, () => Promise.resolve());
  let requestCursor = 0;
  let heavySlot = Promise.resolve();
  const jobs = Array.from({ length: 6 }, async () => {
    const requestIndex = requestCursor++ % requestSlots.length;
    const previousRequest = requestSlots[requestIndex];
    let releaseRequest!: () => void;
    requestSlots[requestIndex] = new Promise<void>((resolve) => { releaseRequest = resolve; });
    await previousRequest;
    activeRequests += 1;
    maxRequests = Math.max(maxRequests, activeRequests);

    const previousHeavy = heavySlot;
    let releaseHeavy!: () => void;
    heavySlot = new Promise<void>((resolve) => { releaseHeavy = resolve; });
    await previousHeavy;
    activeHeavy += 1;
    maxHeavy = Math.max(maxHeavy, activeHeavy);
    await new Promise((resolve) => setTimeout(resolve, 5));
    activeHeavy -= 1;
    releaseHeavy();
    activeRequests -= 1;
    releaseRequest();
  });
  await Promise.all(jobs);
  return { maxRequests, maxHeavy };
}

try {
  await createSyntheticCsv();
  const fileBytes = statSync(csvPath).size;
  if (fileBytes > byteLimit) throw new Error(`Synthetic fixture exceeds 5 MiB: ${fileBytes}`);

  const parserStarted = performance.now();
  const rows = createInterface({ input: createReadStream(csvPath), crlfDelay: Infinity });
  let dataRows = 0;
  let formulaCellWasText = false;
  let escapedQuoteWasRestored = false;
  const viewValues: number[] = [];
  const missingViews: (number | null)[] = [];
  for await (const line of rows) {
    if (dataRows === 0) {
      if (line !== 'post_id,platform,views,impressions,caption') throw new Error('Unexpected CSV header');
      dataRows += 1;
      continue;
    }
    const cells = parseCsvLine(line);
    if (cells.length !== 5) throw new Error(`Expected 5 CSV cells, found ${cells.length}`);
    if (dataRows === 1) {
      formulaCellWasText = cells[2] === '=2+3';
      escapedQuoteWasRestored = cells[4].includes('"quote"');
    }
    const parsedViews = /^[-+@=]/.test(cells[2]) ? null : Number(cells[2]);
    missingViews.push(parsedViews);
    if (parsedViews !== null) viewValues.push(parsedViews);
    dataRows += 1;
  }
  const parseMs = performance.now() - parserStarted;
  const measuredRows = dataRows - 1;
  if (measuredRows !== rowLimit) throw new Error(`Expected ${rowLimit} data rows, got ${measuredRows}`);
  if (!formulaCellWasText || !escapedQuoteWasRestored) throw new Error('CSV safety/quoting fixture failed');
  const summaryStarted = performance.now();
  const descriptive = computeDescriptiveSummary(missingViews);
  const descriptiveMs = performance.now() - summaryStarted;

  const exactStarted = performance.now();
  const exactOrder = computeWilcoxonCriticalOrderIndex(20, 20);
  const exactMs = performance.now() - exactStarted;
  const mcStarted = performance.now();
  const eventLoop = monitorEventLoopDelay({ resolution: 10 });
  eventLoop.enable();
  const workerPromise = runWorker();
  const workerResult = await workerPromise;
  eventLoop.disable();
  const workerMs = performance.now() - mcStarted;

  const budgetResult = runExploratoryLocationShift({
    groupAValues: Array.from({ length: 501 }, (_, index) => index),
    groupBValues: Array.from({ length: 500 }, (_, index) => index + 0.5),
    samePlatformAndWindow: true,
    hasRequiredDenominator: true,
    hasValidObservationDates: true,
    maxPairwiseGrid: 250_000,
  });
  const concurrency = await verifyConcurrencyCaps();

  console.log(JSON.stringify({
    environment: { node: process.version, platform: process.platform, arch: process.arch },
    fixture: { fileBytes, rowLimit, measuredRows, rowsPerSecond: Math.round(measuredRows / (parseMs / 1_000)) },
    parsing: { elapsedMs: Number(parseMs.toFixed(2)), formulaCellWasText, escapedQuoteWasRestored },
    descriptive: { elapsedMs: Number(descriptiveMs.toFixed(2)), n: descriptive.n, missingCount: descriptive.missingCount },
    exactRankSum: { elapsedMs: Number(exactMs.toFixed(2)), criticalOrder: exactOrder },
    monteCarloWorker: {
      elapsedMs: Number(workerMs.toFixed(2)),
      result: workerResult,
      eventLoopMaxDelayMs: Number((eventLoop.max / 1e6).toFixed(2)),
    },
    budget: { computationStatus: budgetResult.computationStatus, reason: budgetResult.notComputedReason },
    concurrency,
    memory: process.memoryUsage(),
  }, null, 2));
} finally {
  await rm(tempDirectory, { recursive: true, force: true });
}
