const { ServiceBusClient } = require('@azure/service-bus');
const { BlobServiceClient } = require('@azure/storage-blob');

const QUEUE_NAME = process.env.AZURE_SERVICEBUS_QUEUE || 'report-jobs';
const CONTAINER_NAME = process.env.AZURE_STORAGE_REPORTS_CONTAINER || 'reports';

let sbClient = null;
let sbSender = null;
let containerClient = null;

function isCloudModeEnabled() {
  return Boolean(
    process.env.AZURE_SERVICEBUS_CONNECTION_STRING &&
      process.env.AZURE_STORAGE_CONNECTION_STRING
  );
}

function getServiceBusSender() {
  if (!sbSender) {
    sbClient = new ServiceBusClient(process.env.AZURE_SERVICEBUS_CONNECTION_STRING);
    sbSender = sbClient.createSender(QUEUE_NAME);
  }
  return sbSender;
}

function getReportsContainerClient() {
  if (!containerClient) {
    const blobServiceClient = BlobServiceClient.fromConnectionString(
      process.env.AZURE_STORAGE_CONNECTION_STRING
    );
    containerClient = blobServiceClient.getContainerClient(CONTAINER_NAME);
  }
  return containerClient;
}

async function enqueueReportJob(jobPayload) {
  const sender = getServiceBusSender();
  await sender.sendMessages({
    body: jobPayload,
    contentType: 'application/json',
    messageId: String(jobPayload.jobId)
  });

  return {
    mode: 'azure-service-bus',
    queue: QUEUE_NAME,
    jobId: jobPayload.jobId
  };
}

async function listCloudReports() {
  const client = getReportsContainerClient();
  const reports = [];

  for await (const blob of client.listBlobsFlat()) {
    if (!blob.name.endsWith('.json')) {
      continue;
    }
    reports.push({
      fileName: blob.name,
      sizeBytes: blob.properties.contentLength || 0,
      createdAt: (blob.properties.lastModified || new Date()).toISOString(),
      storage: 'azure-blob'
    });
  }

  return reports
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 15);
}

async function readCloudReport(fileName) {
  const client = getReportsContainerClient();
  const blobClient = client.getBlobClient(fileName);
  const exists = await blobClient.exists();
  if (!exists) {
    return null;
  }
  const buffer = await blobClient.downloadToBuffer();
  return JSON.parse(buffer.toString('utf-8'));
}

module.exports = {
  isCloudModeEnabled,
  enqueueReportJob,
  listCloudReports,
  readCloudReport,
  QUEUE_NAME,
  CONTAINER_NAME
};
