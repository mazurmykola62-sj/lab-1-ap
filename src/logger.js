const pino = require('pino');
const pinoHttp = require('pino-http');
const { trace, context } = require('@opentelemetry/api');

const logger = pino({
  level: process.env.NODE_ENV === 'test' ? 'silent' : process.env.LOG_LEVEL || 'info',
  base: {
    service: process.env.OTEL_SERVICE_NAME || 'lab-demo-app'
  },
  mixin() {
    const activeSpan = trace.getSpan(context.active());
    if (!activeSpan) {
      return {};
    }
    const { traceId, spanId } = activeSpan.spanContext();
    return { trace_id: traceId, span_id: spanId };
  }
});

const httpLogger = pinoHttp({
  logger,
  autoLogging: {
    ignore: (req) => req.url === '/metrics'
  },
  customLogLevel(req, res, err) {
    if (res.statusCode >= 500 || err) {
      return 'error';
    }
    if (res.statusCode >= 400) {
      return 'warn';
    }
    return 'info';
  }
});

module.exports = { logger, httpLogger };
