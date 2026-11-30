const fs = require('fs');
const path = require('path');
const request = require('supertest');
const app = require('../src/app');

const REPORTS_DIR = path.join(__dirname, '..', 'data', 'reports');

afterAll(() => {
  if (fs.existsSync(REPORTS_DIR)) {
    fs.rmSync(REPORTS_DIR, { recursive: true, force: true });
  }
});

describe('Тести API TaskOps Hub', () => {
  test('GET /health повертає статус ok та метрики пам’яті', async () => {
    const res = await request(app).get('/health');
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.memory).toBeDefined();
  });

  test('GET /stats повертає агреговану статистику по задачах', async () => {
    const res = await request(app).get('/stats');
    expect(res.statusCode).toBe(200);
    expect(res.body.total).toBeGreaterThanOrEqual(4);
    expect(res.body.byStatus).toBeDefined();
    expect(res.body.byPriority).toBeDefined();
  });

  test('GET /tasks підтримує фільтрацію за статусом, пріоритетом і пошуком', async () => {
    const resAll = await request(app).get('/tasks');
    expect(resAll.statusCode).toBe(200);
    expect(resAll.body.length).toBeGreaterThanOrEqual(4);

    const resFiltered = await request(app).get('/tasks?priority=high&search=Prometheus');
    expect(resFiltered.statusCode).toBe(200);
    expect(resFiltered.body.length).toBe(1);
  });

  test('POST /tasks створює нову задачу з розширеними полями', async () => {
    const res = await request(app).post('/tasks').send({
      title: 'Нова задача з категорією',
      description: 'Детальний опис тестової задачі',
      category: 'Тестування',
      priority: 'high',
      estimateHours: 5
    });
    expect(res.statusCode).toBe(201);
    expect(res.body.title).toBe('Нова задача з категорією');
    expect(res.body.category).toBe('Тестування');
    expect(res.body.priority).toBe('high');
    expect(res.body.status).toBe('todo');
    expect(res.body.estimateHours).toBe(5);
  });

  test('POST /tasks повертає 400 при відсутності title', async () => {
    const res = await request(app).post('/tasks').send({});
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBeDefined();
  });

  test('POST /tasks/seed масово додає тестові задачі в пам’ять', async () => {
    const res = await request(app).post('/tasks/seed?amount=5');
    expect(res.statusCode).toBe(201);
    expect(res.body.added).toBe(5);
    expect(res.body.totalTasks).toBeGreaterThanOrEqual(9);
  });

  test('PATCH /tasks/:id та /tasks/:id/toggle оновлюють статус і пріоритет', async () => {
    const resPatch = await request(app)
      .patch('/tasks/1')
      .send({ status: 'in_progress', priority: 'low' });
    expect(resPatch.statusCode).toBe(200);
    expect(resPatch.body.status).toBe('in_progress');
    expect(resPatch.body.priority).toBe('low');

    const resToggle = await request(app).patch('/tasks/1/toggle');
    expect(resToggle.statusCode).toBe(200);
    expect(resToggle.body.status).toBe('done');
  });

  test('PATCH /tasks/:id повертає 404 для неіснуючої задачі', async () => {
    const res = await request(app).patch('/tasks/99999').send({ status: 'done' });
    expect(res.statusCode).toBe(404);
  });

  test('DELETE /tasks/:id видаляє задачу або повертає 404', async () => {
    const created = await request(app)
      .post('/tasks')
      .send({ title: 'Задача на видалення' });
    const id = created.body.id;

    const delRes = await request(app).delete(`/tasks/${id}`);
    expect(delRes.statusCode).toBe(200);
    expect(delRes.body.deleted).toBe(id);

    const delAgain = await request(app).delete(`/tasks/${id}`);
    expect(delAgain.statusCode).toBe(404);
  });

  test('POST /reports/generate, GET /reports та GET /reports/:fileName створюють і читають звіти', async () => {
    const genRes = await request(app).post('/reports/generate');
    expect(genRes.statusCode).toBe(201);
    expect(genRes.body.fileName).toMatch(/^report-\d+\.json$/);

    const listRes = await request(app).get('/reports');
    expect(listRes.statusCode).toBe(200);
    expect(listRes.body.length).toBeGreaterThanOrEqual(1);

    const readRes = await request(app).get(`/reports/${genRes.body.fileName}`);
    expect(readRes.statusCode).toBe(200);
    expect(readRes.body.processedBy).toBe('local-express-sync');

    const badRes = await request(app).get('/reports/invalid.txt');
    expect(badRes.statusCode).toBe(400);
  });

  test('GET /compute та GET /io працюють коректно', async () => {
    const cpuRes = await request(app).get('/compute?count=500');
    expect(cpuRes.statusCode).toBe(200);
    expect(cpuRes.body.count).toBe(500);

    const ioRes = await request(app).get('/io');
    expect(ioRes.statusCode).toBe(200);
    expect(ioRes.body.name).toBe('lab-demo-app');
  });

  test('POST /simulate-error повертає 500 для перевірки моніторингу збоїв', async () => {
    const res = await request(app).post('/simulate-error');
    expect(res.statusCode).toBe(500);
    expect(res.body.error).toBeDefined();
  });

  test('GET /metrics повертає метрики Prometheus', async () => {
    const res = await request(app).get('/metrics');
    expect(res.statusCode).toBe(200);
    expect(res.text).toContain('http_requests_total');
    expect(res.text).toContain('tasks_in_memory_count');
    expect(res.text).toContain('reports_generated_total');
  });
});
