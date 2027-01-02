import { DashboardMessage } from '../messages/dashboard.messages';
import type { RequestHandler } from 'express';
import { HTTP_STATUS } from '../constants';
import type { CandidateDashboard } from '../services/candidate-dashboard.service';
import { sendSuccess } from '../utils/api-response';

export class CandidateDashboardController {
  constructor(private readonly dashboard: CandidateDashboard) {}

  readonly get: RequestHandler = async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const data = await this.dashboard.getCurrent(req.get('authorization') ?? '');
    sendSuccess(res, HTTP_STATUS.OK, DashboardMessage.SUCCESS, data);
  };
}
