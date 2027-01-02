import dotenv from 'dotenv';
import { defineConfig } from '@playwright/test';

dotenv.config({ quiet: true });
process.env['NODE_ENV'] ??= 'test';
process.env['MONGODB_URI'] ??= 'mongodb://127.0.0.1:27017/recruitment_test';

export default defineConfig({
  testDir: './tests/integration',
  testMatch: '**/*.test.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  retries: 0,
  reporter: 'list',
});
