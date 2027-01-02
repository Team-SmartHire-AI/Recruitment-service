export interface DashboardJob {
  id: string;
  title: string;
  location: string | null;
  work_mode: string;
  employment_type: string;
  salary_min: string | null;
  salary_max: string | null;
  status: string;
  created_at: Date;
}

export interface DashboardApplication {
  id: string;
  candidate_id: string;
  job_id: string;
  job_title: string | null;
  status: string;
  applied_at: Date;
}

export interface DashboardRepository {
  read(candidateId: string): Promise<{
    candidate_id: string;
    jobs: DashboardJob[] | null;
    applications: DashboardApplication[] | null;
  }>;
}
