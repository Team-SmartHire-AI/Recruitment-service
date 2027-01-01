import 'dotenv/config';
import { MongoClient } from 'mongodb';
import { setupJobs } from './jobs';

async function setup() {
  const uri = process.env.MONGODB_URI;
  if (!uri || !/^mongodb(?:\+srv)?:\/\/[^/]+\/[^/?]+/.test(uri)) {
    throw new Error('Set MONGODB_URI with an explicit recruitment database name');
  }
  const client = new MongoClient(uri);
  try {
    await setupJobs(client.db());
  } finally {
    await client.close();
  }
}

setup().catch((error: unknown) => {
  console.error('Jobs schema setup failed', error instanceof Error ? error.name : 'Unknown error');
  process.exitCode = 1;
});
