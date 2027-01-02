import type { CandidateIdentity } from './candidate-identity.service';
import type { DashboardRepository } from '../repositories/interfaces/dashboard.repository.interface';

export interface CandidateDashboard {
  getCurrent(authorization: string): ReturnType<DashboardRepository['read']>;
}

export class CandidateDashboardService implements CandidateDashboard {
  constructor(
    private readonly identity: CandidateIdentity,
    private readonly dashboard: DashboardRepository,
  ) {}

  async getCurrent(authorization: string) {
    const candidateId = await this.identity.verify(authorization);
    return this.dashboard.read(candidateId);
  }
}
