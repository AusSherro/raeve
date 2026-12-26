import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import process from 'node:process';
import { launch } from 'chrome-launcher';
import lighthouse from 'lighthouse';

const url = 'http://localhost:3000/';
const reportDirectory = '.lighthouseci/reports';
const scoreThresholds = {
  performance: 0.9,
  accessibility: 0.95,
  'best-practices': 0.95,
  seo: 0.95,
};

function startServer() {
  const server = spawn(process.execPath, ['dist/main.js'], {
    env: { ...process.env, PORT: '3000' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const ready = new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(
      () => reject(new Error(`Server did not start within 30 seconds.\n${output}`)),
      30_000,
    );

    const inspect = (chunk) => {
      output += chunk.toString();
      if (output.includes('Nest application successfully started')) {
        clearTimeout(timeout);
        resolve();
      }
    };

    server.stdout.on('data', inspect);
    server.stderr.on('data', inspect);
    server.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Server exited before startup with code ${code}.\n${output}`));
    });
  });

  return { server, ready };
}

/** Categories Lighthouse could not score, which is not the same as scoring 0. */
function unmeasured(result) {
  return Object.keys(scoreThresholds).filter(
    (category) => typeof result.lhr.categories[category]?.score !== 'number',
  );
}

function printAuditErrors(result) {
  if (result.lhr.runtimeError) {
    console.log(`runtime error: ${result.lhr.runtimeError.message}`);
  }
  for (const audit of Object.values(result.lhr.audits)) {
    if (audit.scoreDisplayMode === 'error') {
      console.log(`${audit.id}: ${audit.errorMessage}`);
    }
  }
}

/** What a low performance score is made of, so a failed check explains itself. */
function printMetrics(result) {
  const ids = [
    'first-contentful-paint',
    'largest-contentful-paint',
    'total-blocking-time',
    'cumulative-layout-shift',
    'speed-index',
  ];
  for (const id of ids) {
    console.log(`${id}: ${result.lhr.audits[id]?.displayValue}`);
  }
  for (const task of result.lhr.audits['long-tasks']?.details?.items ?? []) {
    console.log(
      `long task: ${Math.round(task.duration)} ms at ${Math.round(task.startTime)} ms, ${task.url}`,
    );
  }
  for (const shift of result.lhr.audits['layout-shifts']?.details?.items ?? []) {
    const causes = shift.subItems?.items?.map(({ cause }) => cause) ?? [];
    console.log(
      `layout shift: ${shift.score?.toFixed(3)}, ${shift.node?.selector}, ${causes.join('; ')}`,
    );
  }
  console.log(`benchmark index: ${result.lhr.environment?.benchmarkIndex}`);
}

async function measure(port) {
  const result = await lighthouse(url, {
    port,
    output: ['html', 'json'],
    logLevel: 'error',
  });
  if (!result || !Array.isArray(result.report)) {
    throw new Error('Lighthouse did not return HTML and JSON reports');
  }
  return result;
}

function assertScores(result) {
  const failures = [];
  for (const [category, threshold] of Object.entries(scoreThresholds)) {
    const score = result.lhr.categories[category]?.score;
    if (typeof score !== 'number') {
      failures.push(`${category} could not be measured`);
      continue;
    }
    console.log(`${category}: ${Math.round(score * 100)}`);
    if (score < threshold) {
      failures.push(`${category} ${score} < ${threshold}`);
    }
  }

  if (failures.length) {
    throw new Error(`Lighthouse thresholds failed: ${failures.join(', ')}`);
  }
}

let chrome;
const { server, ready } = startServer();

try {
  await ready;
  chrome = await launch({ chromeFlags: ['--headless', '--no-sandbox'] });
  let result = await measure(chrome.port);
  // A low score is final; only a failed measurement is worth repeating.
  for (let retries = 2; retries > 0 && unmeasured(result).length; retries--) {
    console.log(`Could not measure ${unmeasured(result).join(', ')}, retrying`);
    printAuditErrors(result);
    result = await measure(chrome.port);
  }
  if (unmeasured(result).length) printAuditErrors(result);

  await mkdir(reportDirectory, { recursive: true });
  await Promise.all([
    writeFile(`${reportDirectory}/raeve.report.html`, result.report[0]),
    writeFile(`${reportDirectory}/raeve.report.json`, result.report[1]),
  ]);
  printMetrics(result);
  assertScores(result);
} finally {
  await chrome?.kill();
  server.kill();
}