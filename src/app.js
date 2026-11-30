const express = require('express');
const fs = require('fs');
const path = require('path');
const { trace, SpanStatusCode } = require('@opentelemetry/api');
const { logger, httpLogger } = require('./logger');
const {
  register,
  metricsMiddleware,
  tasksInMemoryGauge,
  reportsGeneratedTotal
} = require('./metrics');
const {
  isCloudModeEnabled,
  enqueueReportJob,
  listCloudReports,
  readCloudReport
} = require('./azureCloud');

const tracer = trace.getTracer('lab-demo-app');
const app = express();

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  return next();
});
app.use(express.json());
app.use(httpLogger);
app.use(metricsMiddleware);
app.use(express.static(path.join(__dirname, 'public')));

const VALID_STATUSES = ['todo', 'in_progress', 'done'];
const VALID_PRIORITIES = ['low', 'medium', 'high'];
const VALID_CATEGORIES = ['Розробка', 'Тестування', 'Аналітика', 'DevOps'];
const REPORTS_DIR = path.join(__dirname, '..', 'data', 'reports');
const SAFE_REPORT_NAME = /^report-\d+\.json$/;

let nextTaskId = 5;
const tasks = [
  {
    id: 1,
    title: 'Налаштувати збір метрик Prometheus',
    description: 'Додати prom-client та базові метрики HTTP/CPU/Memory',
    category: 'DevOps',
    priority: 'high',
    status: 'done',
    estimateHours: 3,
    createdAt: new Date().toISOString()
  },
  {
    id: 2,
    title: 'Інтегрувати розподілений трейсинг OpenTelemetry',
    description: 'Підключити експорт спанів у Jaeger через OTLP HTTP',
    category: 'Розробка',
    priority: 'high',
    status: 'in_progress',
    estimateHours: 4,
    createdAt: new Date().toISOString()
  },
  {
    id: 3,
    title: 'Винести генерацію звітів у Azure Functions',
    description: 'Асинхронна обробка через Azure Service Bus та збереження у Blob Storage',
    category: 'DevOps',
    priority: 'high',
    status: 'in_progress',
    estimateHours: 3,
    createdAt: new Date().toISOString()
  },
  {
    id: 4,
    title: 'Побудувати архітектурну діаграму хмарного рішення',
    description: 'Відобразити взаємодію Azure VM, Blob Storage, Service Bus, Functions і Monitor',
    category: 'Аналітика',
    priority: 'medium',
    status: 'todo',
    estimateHours: 2,
    createdAt: new Date().toISOString()
  }
];
tasksInMemoryGauge.set(tasks.length);

function getMemorySnapshot() {
  const mem = process.memoryUsage();
  return {
    rssMB: Math.round((mem.rss / 1024 / 1024) * 100) / 100,
    heapUsedMB: Math.round((mem.heapUsed / 1024 / 1024) * 100) / 100
  };
}

function buildStats() {
  const byStatus = { todo: 0, in_progress: 0, done: 0 };
  const byPriority = { low: 0, medium: 0, high: 0 };
  const byCategory = {};
  let totalEstimateHours = 0;

  for (const task of tasks) {
    byStatus[task.status] = (byStatus[task.status] || 0) + 1;
    byPriority[task.priority] = (byPriority[task.priority] || 0) + 1;
    byCategory[task.category] = (byCategory[task.category] || 0) + 1;
    totalEstimateHours += task.estimateHours || 0;
  }

  const total = tasks.length;
  const completionRate = total > 0 ? Math.round((byStatus.done / total) * 100) : 0;

  return {
    total,
    completionRate,
    totalEstimateHours,
    byStatus,
    byPriority,
    byCategory,
    memory: getMemorySnapshot(),
    uptimeSec: Math.round(process.uptime()),
    cloudMode: isCloudModeEnabled()
  };
}

function matchesTaskFilters(task, query) {
  if (query.status && task.status !== query.status) {
    return false;
  }
  if (query.priority && task.priority !== query.priority) {
    return false;
  }
  if (query.category && task.category !== query.category) {
    return false;
  }
  if (query.search) {
    const term = String(query.search).toLowerCase();
    const inTitle = task.title.toLowerCase().includes(term);
    const inDesc = (task.description || '').toLowerCase().includes(term);
    return inTitle || inDesc;
  }
  return true;
}

function nextStatus(currentStatus) {
  const idx = VALID_STATUSES.indexOf(currentStatus);
  return VALID_STATUSES[(idx + 1) % VALID_STATUSES.length];
}

// 0. Метрики Prometheus
app.get('/metrics', async (req, res) => {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
});

// 1. Базовий стан сервісу
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    cloudMode: isCloudModeEnabled(),
    timestamp: new Date().toISOString(),
    uptimeSec: Math.round(process.uptime()),
    memory: getMemorySnapshot()
  });
});

// 2. Агрегована аналітика по задачах і системі
app.get('/stats', (req, res) => {
  return tracer.startActiveSpan('stats.calculate', (span) => {
    try {
      const stats = buildStats();
      span.setAttribute('tasks.total', stats.total);
      span.setAttribute('tasks.completion_rate', stats.completionRate);
      return res.json(stats);
    } finally {
      span.end();
    }
  });
});

// 3. Отримання списку задач із фільтрацією та пошуком
app.get('/tasks', (req, res) => {
  const filtered = tasks.filter((task) => matchesTaskFilters(task, req.query));
  res.json(filtered);
});

// 4. Створення нової задачі
app.post('/tasks', (req, res) => {
  return tracer.startActiveSpan('tasks.create', (span) => {
    try {
      const { title, description, category, priority, estimateHours } = req.body || {};
      if (!title || typeof title !== 'string' || !title.trim()) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: 'Missing title' });
        logger.warn({ body: req.body }, 'Rejected task creation: missing title');
        return res.status(400).json({ error: 'Поле title є обов’язковим' });
      }

      const safePriority = VALID_PRIORITIES.includes(priority) ? priority : 'medium';
      const safeCategory = VALID_CATEGORIES.includes(category) ? category : 'Розробка';
      const parsedHours = Number(estimateHours);
      const safeHours = Number.isFinite(parsedHours) && parsedHours > 0 ? parsedHours : 1;

      const newTask = {
        id: nextTaskId++,
        title: title.trim(),
        description: typeof description === 'string' ? description.trim() : '',
        category: safeCategory,
        priority: safePriority,
        status: 'todo',
        estimateHours: safeHours,
        createdAt: new Date().toISOString()
      };

      tasks.unshift(newTask);
      tasksInMemoryGauge.set(tasks.length);

      span.setAttribute('task.id', newTask.id);
      span.setAttribute('task.priority', newTask.priority);
      span.setAttribute('tasks.total_in_memory', tasks.length);
      logger.info({ taskId: newTask.id, totalTasks: tasks.length }, 'Task created');

      return res.status(201).json(newTask);
    } finally {
      span.end();
    }
  });
});

// 5. Масова генерація тестових задач у пам'ять (Memory Load)
app.post('/tasks/seed', (req, res) => {
  return tracer.startActiveSpan('tasks.bulk_seed', (span) => {
    try {
      const rawAmount = Number(req.query.amount || (req.body && req.body.amount));
      const amount = Number.isFinite(rawAmount) && rawAmount > 0 ? Math.min(rawAmount, 200) : 25;

      const sampleTitles = [
        'Оптимізувати SQL-запит вибірки',
        'Додати кешування відповідей API',
        'Перевірити витоки пам’яті Heap',
        'Налаштувати алерти у Azure Monitor',
        'Оновити залежності за звітом Trivy'
      ];

      for (let i = 0; i < amount; i++) {
        const id = nextTaskId++;
        tasks.unshift({
          id,
          title: `${sampleTitles[i % sampleTitles.length]} #${id}`,
          description: `Автоматично згенерована задача для тестування пам’яті (пакет з ${amount} шт.)`,
          category: VALID_CATEGORIES[i % VALID_CATEGORIES.length],
          priority: VALID_PRIORITIES[i % VALID_PRIORITIES.length],
          status: VALID_STATUSES[i % VALID_STATUSES.length],
          estimateHours: (i % 5) + 1,
          createdAt: new Date().toISOString()
        });
      }

      tasksInMemoryGauge.set(tasks.length);
      span.setAttribute('seed.added_count', amount);
      span.setAttribute('tasks.total_in_memory', tasks.length);
      logger.info({ added: amount, totalTasks: tasks.length }, 'Bulk tasks seeded into memory');

      return res.status(201).json({
        added: amount,
        totalTasks: tasks.length,
        memory: getMemorySnapshot()
      });
    } finally {
      span.end();
    }
  });
});

// 6. Оновлення статусу/пріоритету задачі
app.patch('/tasks/:id', (req, res) => {
  const id = Number(req.params.id);
  const task = tasks.find((t) => t.id === id);
  if (!task) {
    logger.warn({ taskId: id }, 'Task not found for update');
    return res.status(404).json({ error: 'Задачу не знайдено' });
  }

  const { status, priority } = req.body || {};
  if (status && VALID_STATUSES.includes(status)) {
    task.status = status;
  } else if (!status && !priority) {
    task.status = nextStatus(task.status);
  }

  if (priority && VALID_PRIORITIES.includes(priority)) {
    task.priority = priority;
  }

  task.completed = task.status === 'done';
  logger.info({ taskId: task.id, status: task.status }, 'Task updated');
  return res.json(task);
});

// Сумісність зі швидким перемиканням статусу
app.patch('/tasks/:id/toggle', (req, res) => {
  const id = Number(req.params.id);
  const task = tasks.find((t) => t.id === id);
  if (!task) {
    logger.warn({ taskId: id }, 'Task not found for toggle');
    return res.status(404).json({ error: 'Задачу не знайдено' });
  }
  task.status = nextStatus(task.status);
  task.completed = task.status === 'done';
  logger.info({ taskId: task.id, status: task.status }, 'Task status cycled');
  return res.json(task);
});

// 7. Видалення задачі
app.delete('/tasks/:id', (req, res) => {
  const id = Number(req.params.id);
  const index = tasks.findIndex((t) => t.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'Задачу не знайдено' });
  }
  const [removed] = tasks.splice(index, 1);
  tasksInMemoryGauge.set(tasks.length);
  logger.info({ taskId: id, totalTasks: tasks.length }, 'Task deleted');
  return res.json({ deleted: removed.id, totalTasks: tasks.length });
});

function generateLocalReportSync() {
  const startTotal = Date.now();

  const reportPayload = tracer.startActiveSpan('reports.aggregate_metrics', (aggSpan) => {
    try {
      const stats = buildStats();
      let complexityIndex = 0;
      for (let i = 1; i <= 25000; i++) {
        complexityIndex += Math.sqrt(i * (stats.total || 1));
      }
      aggSpan.setAttribute('report.tasks_analyzed', stats.total);
      return {
        generatedAt: new Date().toISOString(),
        processedBy: 'local-express-sync',
        summary: stats,
        complexityIndex: Math.round(complexityIndex * 100) / 100
      };
    } finally {
      aggSpan.end();
    }
  });

  const fileMeta = tracer.startActiveSpan('reports.write_file_sync', (ioSpan) => {
    try {
      fs.mkdirSync(REPORTS_DIR, { recursive: true });
      const fileName = `report-${Date.now()}.json`;
      const filePath = path.join(REPORTS_DIR, fileName);
      const serialized = JSON.stringify(reportPayload, null, 2);
      fs.writeFileSync(filePath, serialized, 'utf-8');

      const sizeBytes = Buffer.byteLength(serialized, 'utf-8');
      ioSpan.setAttribute('io.file_name', fileName);
      ioSpan.setAttribute('io.size_bytes', sizeBytes);
      return { fileName, sizeBytes };
    } finally {
      ioSpan.end();
    }
  });

  return {
    ...fileMeta,
    durationMs: Date.now() - startTotal,
    summary: reportPayload.summary
  };
}

// 8. Генерація аналітичного звіту (Azure Service Bus Event-Driven або локальний fallback)
app.post('/reports/generate', async (req, res) => {
  return tracer.startActiveSpan('reports.generate', async (parentSpan) => {
    try {
      if (isCloudModeEnabled()) {
        const startQueue = Date.now();
        const jobId = Date.now();
        const summary = buildStats();
        const queueResult = await enqueueReportJob({
          jobId,
          requestedAt: new Date().toISOString(),
          summary
        });

        reportsGeneratedTotal.inc();
        const durationMs = Date.now() - startQueue;
        parentSpan.setAttribute('cloud.queue', queueResult.queue);
        parentSpan.setAttribute('report.job_id', jobId);
        logger.info({ ...queueResult, durationMs }, 'Report job queued in Azure Service Bus');

        return res.status(202).json({
          status: 'queued',
          ...queueResult,
          expectedFileName: `report-${jobId}.json`,
          durationMs,
          message:
            'Завдання надіслано в Azure Service Bus. Azure Function асинхронно обчислить звіт і збереже його в Azure Blob Storage.'
        });
      }

      const localResult = generateLocalReportSync();
      reportsGeneratedTotal.inc();
      parentSpan.setAttribute('report.duration_ms', localResult.durationMs);
      logger.info(
        { fileName: localResult.fileName, sizeBytes: localResult.sizeBytes, durationMs: localResult.durationMs },
        'Analytical report generated and saved to disk'
      );

      return res.status(201).json(localResult);
    } catch (err) {
      parentSpan.recordException(err);
      parentSpan.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
      logger.error({ err }, 'Failed to generate or enqueue analytical report');
      return res.status(500).json({ error: 'Не вдалося згенерувати або поставити звіт у чергу' });
    } finally {
      parentSpan.end();
    }
  });
});

// 9. Список збережених звітів (Azure Blob Storage або локальний диск)
app.get('/reports', async (req, res) => {
  return tracer.startActiveSpan('reports.list_files', async (span) => {
    try {
      if (isCloudModeEnabled()) {
        const cloudFiles = await listCloudReports();
        span.setAttribute('reports.storage', 'azure-blob');
        span.setAttribute('reports.count', cloudFiles.length);
        return res.json(cloudFiles);
      }

      if (!fs.existsSync(REPORTS_DIR)) {
        return res.json([]);
      }
      const files = fs
        .readdirSync(REPORTS_DIR)
        .filter((f) => f.endsWith('.json'))
        .map((fileName) => {
          const stat = fs.statSync(path.join(REPORTS_DIR, fileName));
          return {
            fileName,
            sizeBytes: stat.size,
            createdAt: stat.mtime.toISOString(),
            storage: 'local-disk'
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 10);

      span.setAttribute('reports.storage', 'local-disk');
      span.setAttribute('reports.count', files.length);
      return res.json(files);
    } catch (err) {
      span.recordException(err);
      span.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
      logger.error({ err }, 'Failed to list reports');
      return res.status(500).json({ error: 'Не вдалося отримати список звітів' });
    } finally {
      span.end();
    }
  });
});

// 9.1 Перегляд вмісту конкретного звіту (із Azure Blob Storage або локального диска)
app.get('/reports/:fileName', async (req, res) => {
  const { fileName } = req.params;
  if (!SAFE_REPORT_NAME.test(fileName)) {
    return res.status(400).json({ error: 'Некоректна назва файлу звіту' });
  }

  try {
    if (isCloudModeEnabled()) {
      const reportData = await readCloudReport(fileName);
      if (!reportData) {
        return res.status(404).json({ error: 'Звіт не знайдено в Azure Blob Storage' });
      }
      return res.json(reportData);
    }

    const filePath = path.join(REPORTS_DIR, fileName);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Звіт не знайдено' });
    }
    const content = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return res.json(content);
  } catch (err) {
    logger.error({ err, fileName }, 'Failed to read report file');
    return res.status(500).json({ error: 'Не вдалося прочитати звіт' });
  }
});

// 10. Ендпоінт для імітації навантаження на процесор (CPU Load)
app.get('/compute', (req, res) => {
  const rawCount = Number(req.query.count);
  const count =
    Number.isFinite(rawCount) && rawCount > 0 ? Math.min(rawCount, 50_000_000) : 10000;

  return tracer.startActiveSpan('compute.sqrt_loop', (span) => {
    try {
      span.setAttribute('compute.count', count);
      const start = Date.now();
      let sum = 0;
      for (let i = 1; i <= count; i++) {
        sum += Math.sqrt(i);
      }
      const durationMs = Date.now() - start;
      span.setAttribute('compute.duration_ms', durationMs);
      logger.info({ count, durationMs }, 'CPU computation completed');
      return res.json({ count, result: Math.round(sum * 100) / 100, durationMs });
    } finally {
      span.end();
    }
  });
});

// 11. Ендпоінт для імітації роботи з файловою системою (I/O Load)
app.get('/io', (req, res) => {
  return tracer.startActiveSpan('io.read_package_json', (span) => {
    try {
      const start = Date.now();
      const pkgPath = path.join(__dirname, '..', 'package.json');
      const content = fs.readFileSync(pkgPath, 'utf-8');
      const pkg = JSON.parse(content);
      const durationMs = Date.now() - start;

      span.setAttribute('io.file_size_bytes', content.length);
      span.setAttribute('io.duration_ms', durationMs);
      logger.info({ sizeBytes: content.length, durationMs }, 'File I/O read completed');

      return res.json({
        name: pkg.name,
        version: pkg.version,
        sizeBytes: content.length,
        durationMs
      });
    } catch (err) {
      span.recordException(err);
      span.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
      logger.error({ err }, 'File I/O read failed');
      return res.status(500).json({ error: 'Не вдалося прочитати файл' });
    } finally {
      span.end();
    }
  });
});

// 12. Штучна генерація серверної помилки 500
app.post('/simulate-error', (req, res) => {
  return tracer.startActiveSpan('diagnostics.simulate_failure', (span) => {
    try {
      const simulatedError = new Error('Simulated unhandled database/service timeout');
      span.recordException(simulatedError);
      span.setStatus({ code: SpanStatusCode.ERROR, message: simulatedError.message });
      logger.error({ err: simulatedError }, 'Simulated 500 server error triggered');
      return res.status(500).json({
        error: 'Внутрішня помилка сервера (тестова симуляція)',
        details: simulatedError.message
      });
    } finally {
      span.end();
    }
  });
});

module.exports = app;
