import { loadConfig } from './config.js';
import { PushQueueDb } from './db.js';
import { FirestorePushClient } from './firestoreClient.js';
import { PushProcessor } from './processor.js';
import { startHealthServer } from './server.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = new PushQueueDb(config.sqliteDbPath);
  const firestore = new FirestorePushClient({
    serviceAccountJson: config.firebaseServiceAccountJson,
    projectId: config.firebaseProjectId,
  });

  const processor = new PushProcessor({
    db,
    firestore,
    workerBaseUrl: config.workerBaseUrl,
    workerId: config.workerId,
    notificationServerSecret: config.notificationServerSecret,
    expoAccessToken: config.expoAccessToken,
    pollIntervalMs: config.pollIntervalMs,
    maxClaimBatch: config.maxClaimBatch,
    maxConcurrentJobs: config.maxConcurrentJobs,
    maxRetryAttempts: config.maxRetryAttempts,
    receiptPollIntervalMs: config.receiptPollIntervalMs,
    jobLeaseMs: config.jobLeaseMs,
  });

  const healthServer = startHealthServer({
    host: config.healthHost,
    port: config.healthPort,
    healthToken: config.healthToken,
    processor,
  });

  processor.start();
  console.log(
    JSON.stringify({
      event: 'push_server_started',
      workerId: config.workerId,
      healthEndpoint: `http://${config.healthHost}:${config.healthPort}/health`,
    })
  );

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(JSON.stringify({ event: 'shutdown_initiated', signal }));
    await processor.stop();
    await new Promise<void>((resolve) => healthServer.close(() => resolve()));
    db.close();
    console.log(JSON.stringify({ event: 'shutdown_complete', signal }));
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error(JSON.stringify({ event: 'fatal_startup_error', error: err instanceof Error ? err.message : String(err) }));
  process.exit(1);
});
