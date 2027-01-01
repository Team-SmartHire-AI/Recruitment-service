import { createServer, type Server } from 'node:http';
import { MongoClient } from 'mongodb';
import { createContainer } from './container';
import { JobRepository } from './repositories/job.repository';
import type { Job } from './db/jobs';
import { createApp } from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { APP_LIMITS, LOG_MESSAGES } from './constants/index';

const mongo = env.mongodbUri ? new MongoClient(env.mongodbUri) : undefined;
const jobs = mongo && new JobRepository(mongo.db().collection<Job>('jobs'));
const app = createApp(createContainer({ jobs }));
const server: Server = createServer(app);

let isShuttingDown = false;
let shutdownExitCode = 0;

function gracefulShutdown(signal: string, exitCode = 0): void {
  if (exitCode !== 0) {
    shutdownExitCode = exitCode;
  }

  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  logger.info({ signal, exitCode: shutdownExitCode }, LOG_MESSAGES.SERVER_SHUTDOWN_SIGNAL);

  if (!server.listening) {
    process.exit(shutdownExitCode);
  }

  const forceExitTimer = setTimeout(() => {
    logger.error(
      { timeoutMs: APP_LIMITS.SHUTDOWN_TIMEOUT_MS },
      LOG_MESSAGES.SERVER_SHUTDOWN_FORCED,
    );
    process.exit(1);
  }, APP_LIMITS.SHUTDOWN_TIMEOUT_MS);

  forceExitTimer.unref();

  server.close(async (err) => {
    try {
      await mongo?.close();
    } catch {
      logger.error('Failed to close MongoDB client');
      shutdownExitCode = 1;
    }
    clearTimeout(forceExitTimer);
    if (err) {
      logger.error({ err }, LOG_MESSAGES.SERVER_CLOSE_ERROR);
      process.exit(1);
    }

    logger.info({ exitCode: shutdownExitCode }, LOG_MESSAGES.SERVER_CLOSED);
    process.exit(shutdownExitCode);
  });

  server.closeIdleConnections?.();
}

server.on('error', (err) => {
  logger.fatal({ err, port: env.port }, LOG_MESSAGES.SERVER_START_FAILED);
  process.exit(1);
});

server.listen(env.port, () => {
  logger.info(
    {
      port: env.port,
      environment: env.nodeEnv,
    },
    LOG_MESSAGES.SERVER_STARTED,
  );
});

process.on('SIGINT', () => gracefulShutdown('SIGINT', 0));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM', 0));

process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, LOG_MESSAGES.UNHANDLED_REJECTION);
  gracefulShutdown('UNHANDLED_REJECTION', 1);
});

process.on('uncaughtException', (err) => {
  logger.fatal({ err }, LOG_MESSAGES.UNCAUGHT_EXCEPTION);
  gracefulShutdown('UNCAUGHT_EXCEPTION', 1);
});
