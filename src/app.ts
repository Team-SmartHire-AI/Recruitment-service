import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { API_ROUTES, APP_LIMITS, HTTP_STATUS } from './constants/index';
import { createContainer, type AppContainer } from './container';
import { errorMiddleware } from './middlewares/error.middleware';
import { notFoundMiddleware } from './middlewares/not-found.middleware';
import { requestLoggerMiddleware } from './middlewares/request-logger.middleware';
import { createApiRouter } from './routes/index';

export function createApp(container: AppContainer = createContainer()): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: env.corsOrigins.includes('*') ? '*' : env.corsOrigins,
    }),
  );

  app.use(requestLoggerMiddleware);
  app.use(express.json({ limit: APP_LIMITS.JSON_BODY_LIMIT }));
  app.use(express.urlencoded({ extended: true, limit: APP_LIMITS.URLENCODED_BODY_LIMIT }));
  app.get(API_ROUTES.FAVICON, (_req, res) => {
    res.status(HTTP_STATUS.NO_CONTENT).end();
  });

  app.use(createApiRouter(container));

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}
