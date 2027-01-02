import { MongoClient } from 'mongodb';

export async function connectMongo(
  uri: string,
  createClient: (uri: string) => MongoClient = (connectionUri) => new MongoClient(connectionUri),
): Promise<MongoClient> {
  const client = createClient(uri);

  try {
    await client.connect();
    await client.db().command({ ping: 1 });
    return client;
  } catch (err) {
    await client.close().catch(() => undefined);
    throw err;
  }
}
