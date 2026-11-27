const request = require('supertest');
const app = require('../src/app');

describe('Базові тести API', () => {
  test('GET /health повертає статус ok', async () => {
    const res = await request(app).get('/health');
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  test('GET /tasks повертає список задач', async () => {
    const res = await request(app).get('/tasks');
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThanOrEqual(2);
  });

  test('POST /tasks створює нову задачу', async () => {
    const res = await request(app)
      .post('/tasks')
      .send({ title: 'Нова тестова задача' });
    expect(res.statusCode).toBe(201);
    expect(res.body.title).toBe('Нова тестова задача');
    expect(res.body.completed).toBe(false);
  });

  test('GET /compute виконує обчислення', async () => {
    const res = await request(app).get('/compute?count=100');
    expect(res.statusCode).toBe(200);
    expect(res.body.count).toBe(100);
    expect(typeof res.body.result).toBe('number');
  });

  test('GET /io читає дані файлу', async () => {
    const res = await request(app).get('/io');
    expect(res.statusCode).toBe(200);
    expect(res.body.name).toBe('lab-demo-app');
  });
});
