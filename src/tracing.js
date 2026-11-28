const { NodeSDK } = require('@opentelemetry/sdk-node');
const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http');
const { HttpInstrumentation } = require('@opentelemetry/instrumentation-http');
const { ExpressInstrumentation } = require('@opentelemetry/instrumentation-express');

const isTracingEnabled =
  process.env.NODE_ENV !== 'test' && process.env.OTEL_ENABLED !== 'false';

let sdk = null;

if (isTracingEnabled) {
  const otlpEndpoint =
    process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT ||
    'http://localhost:4318/v1/traces';

  const traceExporter = new OTLPTraceExporter({
    url: otlpEndpoint
  });

  sdk = new NodeSDK({
    serviceName: process.env.OTEL_SERVICE_NAME || 'lab-demo-app',
    traceExporter,
    instrumentations: [
      new HttpInstrumentation({
        ignoreIncomingRequestHook: (req) => req.url === '/metrics'
      }),
      new ExpressInstrumentation()
    ]
  });

  sdk.start();

  const shutdown = () => {
    sdk
      .shutdown()
      .catch((err) => console.error('Error shutting down OpenTelemetry SDK', err))
      .finally(() => process.exit(0));
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = sdk;
