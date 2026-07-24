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

function assertScores(result) {
  const failures = [];
  for (const [category, threshold] of Object.entries(scoreThresholds)) {
    const score = result.lhr.categories[category]?.score ?? 0;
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
  const result = await lighthouse(url, {
    port: chrome.port,
    output: ['html', 'json'],
    logLevel: 'error',
  });

  if (!result || !Array.isArray(result.report)) {
    throw new Error('Lighthouse did not return HTML and JSON reports');
  }

  await mkdir(reportDirectory, { recursive: true });
  await Promise.all([
    writeFile(`${reportDirectory}/raeve.report.html`, result.report[0]),
    writeFile(`${reportDirectory}/raeve.report.json`, result.report[1]),
  ]);
  assertScores(result);
} finally {
  await chrome?.kill();
  server.kill();
}