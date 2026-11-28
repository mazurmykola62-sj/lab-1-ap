const { performance } = require('perf_hooks');

const BASE_URL = process.env.TARGET_URL || 'http://localhost:3000';

const SCENARIOS = [
  { name: 'GET /tasks (Memory Read)', method: 'GET', path: '/tasks', requests: 200, concurrency: 10 },
  { name: 'GET /io (Sync Disk Read)', method: 'GET', path: '/io', requests: 150, concurrency: 10 },
  { name: 'GET /compute (CPU Load)', method: 'GET', path: '/compute?count=250000', requests: 80, concurrency: 8 },
  { name: 'POST /reports/generate (CPU + Disk Write)', method: 'POST', path: '/reports/generate', requests: 40, concurrency: 4 }
];

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function runScenario(scenario) {
  const latencies = [];
  let errors = 0;
  let completed = 0;
  const startAll = performance.now();

  async function worker() {
    while (completed < scenario.requests) {
      const current = completed++;
      if (current >= scenario.requests) break;

      const t0 = performance.now();
      try {
        const res = await fetch(`${BASE_URL}${scenario.path}`, {
          method: scenario.method,
          headers: scenario.method === 'POST' ? { 'Content-Type': 'application/json' } : undefined
        });
        await res.text();
        if (!res.ok) errors++;
      } catch {
        errors++;
      }
      latencies.push(performance.now() - t0);
    }
  }

  const workers = Array.from({ length: scenario.concurrency }, () => worker());
  await Promise.all(workers);

  const totalSec = (performance.now() - startAll) / 1000;
  latencies.sort((a, b) => a - b);
  const avg = latencies.reduce((acc, v) => acc + v, 0) / (latencies.length || 1);

  return {
    Scenario: scenario.name,
    Requests: scenario.requests,
    'RPS (req/s)': Number((scenario.requests / totalSec).toFixed(1)),
    'Avg (ms)': Number(avg.toFixed(2)),
    'p95 (ms)': Number(percentile(latencies, 95).toFixed(2)),
    'Max (ms)': Number((latencies[latencies.length - 1] || 0).toFixed(2)),
    Errors: errors
  };
}

async function fetchServerHealth() {
  const res = await fetch(`${BASE_URL}/health`);
  return res.json();
}

async function main() {
  console.log(`\n=== Навантажувальне тестування: ${BASE_URL} ===\n`);

  let beforeHealth;
  try {
    beforeHealth = await fetchServerHealth();
    console.log(
      `Стан сервера ДО тесту: Heap = ${beforeHealth.memory.heapUsedMB} MB, RSS = ${beforeHealth.memory.rssMB} MB`
    );
  } catch (err) {
    console.error(`Не вдалося підключитися до ${BASE_URL}. Перевірте, що сервер запущено.`, err.message);
    process.exit(1);
  }

  const results = [];
  for (const scenario of SCENARIOS) {
    process.stdout.write(`Виконується: ${scenario.name}... `);
    const row = await runScenario(scenario);
    results.push(row);
    console.log(`готово (${row['RPS (req/s)']} req/s, p95 = ${row['p95 (ms)']} ms)`);
  }

  const afterHealth = await fetchServerHealth();
  console.log('\nРезультати навантажувального тестування:');
  console.table(results);
  console.log(
    `Стан сервера ПІСЛЯ тесту: Heap = ${afterHealth.memory.heapUsedMB} MB, RSS = ${afterHealth.memory.rssMB} MB`
  );
  console.log('\nПорада: відкрийте Grafana (http://localhost:3001) — на графіках видно сплески CPU, Latency та Event Loop Lag.\n');
}

main();
