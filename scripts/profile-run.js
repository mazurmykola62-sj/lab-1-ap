const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const PROFILE_PORT = 3005;
const PROFILE_DIR = path.join(__dirname, '..', 'profiles');
const BASE_URL = `http://127.0.0.1:${PROFILE_PORT}`;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/health`);
      if (res.ok) return;
    } catch {
      // Server not ready yet
    }
    await sleep(200);
  }
  throw new Error('Таймаут очікування запуску сервера для профілювання');
}

function summarizeCpuProfile(filePath) {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  const nodeMap = new Map();
  for (const node of raw.nodes || []) {
    nodeMap.set(node.id, node);
  }

  const counts = new Map();
  let totalSamples = 0;
  for (const sampleId of raw.samples || []) {
    totalSamples++;
    const node = nodeMap.get(sampleId);
    if (!node || !node.callFrame) continue;
    const { functionName, url, lineNumber } = node.callFrame;
    const label = `${functionName || '(anonymous)'} [${url ? path.basename(url) : 'native'}:${lineNumber + 1}]`;
    counts.set(label, (counts.get(label) || 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([fn, samples]) => ({
      Function: fn,
      Samples: samples,
      'CPU Share (%)': Number(((samples / (totalSamples || 1)) * 100).toFixed(2))
    }));
}

async function generateProfileWorkload() {
  console.log('Генерація навантаження для збору CPU та Heap профілів...');

  await fetch(`${BASE_URL}/tasks/seed?amount=100`, { method: 'POST' });

  for (let i = 0; i < 20; i++) {
    await fetch(`${BASE_URL}/compute?count=400000`);
  }
  for (let i = 0; i < 40; i++) {
    await fetch(`${BASE_URL}/io`);
  }
  for (let i = 0; i < 15; i++) {
    await fetch(`${BASE_URL}/reports/generate`, { method: 'POST' });
  }
  for (let i = 0; i < 30; i++) {
    await fetch(`${BASE_URL}/tasks?priority=high`);
  }
}

async function main() {
  fs.mkdirSync(PROFILE_DIR, { recursive: true });

  for (const file of fs.readdirSync(PROFILE_DIR)) {
    if (file.endsWith('.cpuprofile') || file.endsWith('.heapprofile')) {
      fs.unlinkSync(path.join(PROFILE_DIR, file));
    }
  }

  console.log(`\n=== Запуск V8 CPU + Heap профілювання (порт ${PROFILE_PORT}) ===\n`);

  const server = spawn(
    process.execPath,
    [
      '--cpu-prof',
      `--cpu-prof-dir=${PROFILE_DIR}`,
      '--heap-prof',
      `--heap-prof-dir=${PROFILE_DIR}`,
      path.join(__dirname, '..', 'src', 'server.js')
    ],
    {
      env: {
        ...process.env,
        PORT: String(PROFILE_PORT),
        OTEL_ENABLED: 'false',
        LOG_LEVEL: 'silent'
      },
      stdio: ['inherit', 'inherit', 'inherit', 'ipc']
    }
  );

  try {
    await waitForServer();
    await generateProfileWorkload();
  } finally {
    if (server.connected) {
      server.send('shutdown');
    } else {
      server.kill();
    }
  }

  await new Promise((resolve) => server.on('exit', resolve));

  const files = fs.readdirSync(PROFILE_DIR);
  const cpuFile = files.find((f) => f.endsWith('.cpuprofile'));
  const heapFile = files.find((f) => f.endsWith('.heapprofile'));

  console.log('\nПрофілювання завершено! Збережені файли у папці profiles/:');
  if (cpuFile) console.log(`  - CPU профіль:  profiles/${cpuFile}`);
  if (heapFile) console.log(`  - Heap профіль: profiles/${heapFile}`);

  if (cpuFile) {
    const topHotspots = summarizeCpuProfile(path.join(PROFILE_DIR, cpuFile));
    console.log('\nТоп-10 найбільш навантажених функцій (CPU Hotspots):');
    console.table(topHotspots);
  }

  console.log('Як відкрити візуальний Flame Graph для скриншоту у звіт:');
  console.log('  1. У VS Code: просто клікніть на файл profiles/*.cpuprofile (відкриється вбудований Flame Chart).');
  console.log('  2. У Chrome: DevTools (F12) -> вкладка Performance -> кнопка Load profile -> оберіть .cpuprofile.\n');
}

main().catch((err) => {
  console.error('Помилка профілювання:', err);
  process.exit(1);
});
