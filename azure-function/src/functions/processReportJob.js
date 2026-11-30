const { app } = require('@azure/functions');
const { BlobServiceClient } = require('@azure/storage-blob');

const CONTAINER_NAME = process.env.AZURE_STORAGE_REPORTS_CONTAINER || 'reports';

app.serviceBusQueue('processReportJob', {
  connection: 'AZURE_SERVICEBUS_CONNECTION_STRING',
  queueName: 'report-jobs',
  handler: async (message, context) => {
    const startMs = Date.now();
    const payload = typeof message === 'string' ? JSON.parse(message) : message;
    const jobId = payload.jobId || Date.now();
    const summary = payload.summary || { total: 0 };

    context.log(`[TaskOps Function] Received report job #${jobId} from Azure Service Bus (tasks=${summary.total})`);

    // Важкі обчислення винесено з VM у Serverless (Compute on Demand)
    let complexityIndex = 0;
    const totalFactor = summary.total || 1;
    for (let i = 1; i <= 50000; i++) {
      complexityIndex += Math.sqrt(i * totalFactor);
    }

    const computeDurationMs = Date.now() - startMs;
    const reportDocument = {
      jobId,
      requestedAt: payload.requestedAt || new Date().toISOString(),
      generatedAt: new Date().toISOString(),
      processedBy: 'azure-function-serverless',
      computeDurationMs,
      complexityIndex: Math.round(complexityIndex * 100) / 100,
      summary
    };

    const storageConn = process.env.AZURE_STORAGE_CONNECTION_STRING;
    if (!storageConn) {
      throw new Error('Missing AZURE_STORAGE_CONNECTION_STRING in Function App settings');
    }

    const blobServiceClient = BlobServiceClient.fromConnectionString(storageConn);
    const containerClient = blobServiceClient.getContainerClient(CONTAINER_NAME);
    await containerClient.createIfNotExists();

    const fileName = `report-${jobId}.json`;
    const serialized = JSON.stringify(reportDocument, null, 2);
    const blockBlobClient = containerClient.getBlockBlobClient(fileName);

    await blockBlobClient.upload(serialized, Buffer.byteLength(serialized, 'utf-8'), {
      blobHTTPHeaders: { blobContentType: 'application/json; charset=utf-8' }
    });

    const totalMs = Date.now() - startMs;
    context.log(
      `[TaskOps Function] Saved ${fileName} (${Buffer.byteLength(serialized, 'utf-8')} bytes) to Blob container "${CONTAINER_NAME}" in ${totalMs} ms`
    );
  }
});
