import { MongoClient } from 'mongodb';

export function createMongoClient(uri: string) {
  return new MongoClient(uri, {
    serverSelectionTimeoutMS: 700,
    connectTimeoutMS: 700,
    socketTimeoutMS: 1800,
    waitQueueTimeoutMS: 700,
    maxPoolSize: 10,
    retryWrites: false,
  });
}
