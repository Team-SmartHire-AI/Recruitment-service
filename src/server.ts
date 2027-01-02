import { createServer, type Server } from 'node:http';
import type { MongoClient } from 'mongodb';
import { createContainer } from './container';
import { JobRepository } from './repositories/job.repository';
import type { Job } from './db/jobs';
import { createApp } from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { connectMongo } from './config/mongodb';
import { APP_LIMITS, LOG_MESSAGES } from './constants/index';

let mongo: MongoClient | undefined;
let server: Server | undefined;
let isShuttingDown = false;
let shutdownExitCode = 0;

async function closeMongo(): Promise<void> {
  if (!mongo) {
    return;
  }

  const client = mongo;
  mongo = undefined;

  try {
    await client.close();
  } catch {
    logger.error(LOG_MESSAGES.MONGODB_CLOSE_FAILED);
    shutdownExitCode = 1;
  }
}

function gracefulShutdown(signal: string, exitCode = 0): void {
  if (exitCode !== 0) {
    shutdownExitCode = exitCode;
  }

  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  logger.info({ signal, exitCode: shutdownExitCode }, LOG_MESSAGES.SERVER_SHUTDOWN_SIGNAL);

  if (!server || !server.listening) {
    void closeMongo().then(() => {
      process.exit(shutdownExitCode);
    });
    return;
  }

  const activeServer = server;
  const forceExitTimer = setTimeout(() => {
    logger.error(
      { timeoutMs: APP_LIMITS.SHUTDOWN_TIMEOUT_MS },
      LOG_MESSAGES.SERVER_SHUTDOWN_FORCED,
    );
    process.exit(1);
  }, APP_LIMITS.SHUTDOWN_TIMEOUT_MS);

  forceExitTimer.unref();

  activeServer.close((err) => {
    void closeMongo().then(() => {
      clearTimeout(forceExitTimer);
      if (err) {
        logger.error({ err }, LOG_MESSAGES.SERVER_CLOSE_ERROR);
        process.exit(1);
      }

      logger.info({ exitCode: shutdownExitCode }, LOG_MESSAGES.SERVER_CLOSED);
      process.exit(shutdownExitCode);
    });
  });

  activeServer.closeIdleConnections?.();
}

async function startServer(): Promise<void> {
  try {
    mongo = await connectMongo(env.mongodbUri);
  } catch (err) {
    logger.fatal({ err }, LOG_MESSAGES.MONGODB_CONNECT_FAILED);
    process.exit(1);
  }

  if (isShuttingDown) {
    await closeMongo();
    process.exit(shutdownExitCode);
  }

  logger.info(LOG_MESSAGES.MONGODB_CONNECTED);

  const jobs = new JobRepository(mongo.db().collection<Job>('jobs'));
  const app = createApp(createContainer({ jobs }));
  server = createServer(app);

  server.on('error', (err) => {
    logger.fatal({ err, port: env.port }, LOG_MESSAGES.SERVER_START_FAILED);
    void closeMongo().then(() => {
      process.exit(1);
    });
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
}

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

void startServer();
