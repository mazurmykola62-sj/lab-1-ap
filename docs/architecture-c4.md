# Архітектурні діаграми C4 Model — TaskOps Hub (`lab-demo-app`)

У цій папці містяться діаграми за шаблоном **C4 Model** у форматі **PlantUML** (для експорту в PNG/SVG у звіт) та **Mermaid** (для швидкого перегляду прямо на GitHub):

- `docs/c4-container.puml` — **Level 2: C4 Container Diagram** (застосунок, стек моніторингу Prometheus/Grafana/Jaeger та CI/CD-конвеєр GitHub Actions/SonarCloud/Trivy).
- `docs/c4-component.puml` — **Level 3: C4 Component Diagram** (внутрішні компоненти бекенду та точні місця збору логів, метрик і трейсів).

## Як експортувати PNG/SVG для звіту (PlantUML)
1. Відкрий [plantuml.com/plantuml/uml](https://www.plantuml.com/plantuml/uml/).
2. Скопіюй вміст `docs/c4-container.puml` (а потім `docs/c4-component.puml`) у текстове поле.
3. Натисни **Submit** та збережи згенероване зображення (**PNG** або **SVG**) для вставки у Word-звіт.

---

## Попередній перегляд (C4 Container — Mermaid)

```mermaid
flowchart TB
    user["👤 Користувач / Інженер<br/>(Person)"]

    subgraph app["TaskOps Hub — Docker Container :3000"]
        ui["Web UI<br/>[HTML5 / CSS3 / JS]"]
        api["Backend REST API<br/>[Node.js 22 / Express]<br/>Pino + prom-client + OpenTelemetry"]
        ram[("In-Memory Store<br/>[RAM Array]")]
        disk[("Reports Storage<br/>[data/reports/*.json]")]
    end

    subgraph obs["Observability Stack — Docker Compose"]
        prom["Prometheus :9090<br/>[Metrics TSDB]"]
        jaeger["Jaeger :16686 / :4318<br/>[Distributed Tracing]"]
        graf["Grafana :3001<br/>[Dashboards & Visualization]"]
    end

    subgraph ci["CI/CD & Code Quality"]
        gha["GitHub Actions<br/>[Build, Jest Coverage, Docker]"]
        sonar["SonarCloud<br/>[Code Quality Gate]"]
        trivy["Trivy<br/>[FS & Image Security Scan]"]
    end

    user -->|"HTTP :3000"| ui
    ui -->|"REST JSON"| api
    api -->|"Read/Write"| ram
    api -->|"Sync File I/O"| disk

    prom -->|"GET /metrics (5s)"| api
    api -->|"OTLP HTTP :4318"| jaeger
    graf -->|"PromQL"| prom
    graf -->|"Trace API"| jaeger
    user -->|"HTTP :3001"| graf
    user -->|"HTTP :16686"| jaeger

    gha -->|"lcov.info + code"| sonar
    gha -->|"fs & image scan"| trivy
```

## Попередній перегляд (C4 Component — точки збору логів, метрик і трейсів)

```mermaid
flowchart LR
    client["Web UI / load-test.js"]
    prom["Prometheus :9090"]
    jaeger["Jaeger :4318"]
    logs["Docker stdout<br/>(JSON Logs)"]

    subgraph backend["Backend REST API (Express)"]
        pino["Structured Logger<br/>src/logger.js (Pino + trace_id)"]
        metrics["Metrics Collector<br/>src/metrics.js (prom-client)"]
        otel["Tracing SDK<br/>src/tracing.js (OpenTelemetry)"]

        tasks["Task Management & Stats<br/>/tasks, /tasks/seed, /stats"]
        reports["Analytical Reports Engine<br/>/reports/generate, /reports"]
        diag["Performance & Faults<br/>/compute, /io, /simulate-error"]
    end

    client --> pino
    pino --> metrics
    metrics --> tasks
    metrics --> reports
    metrics --> diag

    tasks -->|"spans"| otel
    reports -->|"nested spans"| otel
    diag -->|"spans + exceptions"| otel

    tasks -.->|"Gauge: tasks_in_memory_count"| metrics
    reports -.->|"Counter: reports_generated_total"| metrics

    pino -->|"JSON info/warn/error"| logs
    otel -->|"OTLP HTTP"| jaeger
    prom -->|"GET /metrics"| metrics
```
