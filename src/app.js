const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Тимчасове сховище в пам'яті (Memory)
const tasks = [
  { id: 1, title: 'Підготувати базовий проєкт', completed: true },
  { id: 2, title: 'Провести аналіз продуктивності', completed: false }
];

// 1. Базовий стан сервісу
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// 2. Отримання списку задач
app.get('/tasks', (req, res) => {
  res.json(tasks);
});

// 3. Додавання нової задачі (використання пам'яті)
app.post('/tasks', (req, res) => {
  const { title } = req.body;
  if (!title) {
    return res.status(400).json({ error: 'Поле title є обов’язковим' });
  }

  const newTask = {
    id: tasks.length + 1,
    title,
    completed: false
  };
  tasks.push(newTask);
  res.status(201).json(newTask);
});

// 3.1 Перемикання статусу задачі
app.patch('/tasks/:id/toggle', (req, res) => {
  const id = Number(req.params.id);
  const task = tasks.find((t) => t.id === id);
  if (!task) {
    return res.status(404).json({ error: 'Задачу не знайдено' });
  }
  task.completed = !task.completed;
  res.json(task);
});

// 4. Ендпоінт для імітації навантаження на процесор (CPU Load)
app.get('/compute', (req, res) => {
  const count = Number(req.query.count) || 10000;
  const start = Date.now();
  let sum = 0;
  for (let i = 1; i <= count; i++) {
    sum += Math.sqrt(i);
  }
  const durationMs = Date.now() - start;
  res.json({ count, result: Math.round(sum * 100) / 100, durationMs });
});

// 5. Ендпоінт для імітації роботи з файловою системою (I/O Load)
app.get('/io', (req, res) => {
  const start = Date.now();
  const pkgPath = path.join(__dirname, '..', 'package.json');
  const content = fs.readFileSync(pkgPath, 'utf-8');
  const pkg = JSON.parse(content);
  const durationMs = Date.now() - start;
  res.json({ name: pkg.name, version: pkg.version, sizeBytes: content.length, durationMs });
});

module.exports = app;
