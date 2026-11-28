# TaskOps Hub (`lab-demo-app`)

Вебзастосунок керування інженерними задачами та аналітики продуктивності на **Node.js (Express)**, інтегрований із **Pino**, **OpenTelemetry (Jaeger)** та **Prometheus + Grafana**.

## Основні можливості

1. **Керування задачами (Task Tracker):**
   - Створення задач із категорією (`Розробка`, `Тестування`, `Аналітика`, `DevOps`), пріоритетом (`low`, `medium`, `high`), оцінкою трудовитрат та описом.
   - Життєвий цикл статусів (`todo` → `in_progress` → `done`) та видалення задач.
   - Пошук і фільтрація за статусом, пріоритетом та текстом.
   - Масове наповнення оперативної пам'яті (`POST /tasks/seed?amount=25`) для демонстрації споживання Heap/RSS у Grafana.
2. **Аналітика та генерація звітів (CPU + Disk I/O + Multi-Span Tracing):**
   - Живі KPI-показники в інтерфейсі (`GET /stats`).
   - Генерація та запис JSON-звітів на диск у `data/reports/` (`POST /reports/generate`) з вкладеними спанами OpenTelemetry (`reports.aggregate_metrics` + `reports.write_file_sync`).
3. **Лабораторний стенд діагностики:**
   - `GET /compute?count=...` — навантаження на процесор (CPU Load).
   - `GET /io` — синхронне читання з диска (I/O Load).
   - `POST /simulate-error` — симуляція помилки 500 зі стектрейсом у логах Pino та трейсах Jaeger.
   - `GET /metrics` — експорт системних і прикладних метрик для Prometheus.

## Запуск

```powershell
npm install
npm run test:coverage
docker compose up -d --build
```

- Застосунок (UI + API): http://localhost:3000
- Grafana (логін/пароль `admin` / `admin`): http://localhost:3001
- Prometheus: http://localhost:9090
- Jaeger UI: http://localhost:16686
