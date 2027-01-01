import type { RequestHandler } from 'express';

export interface IHealthController {
  readonly getHealth: RequestHandler;
}
