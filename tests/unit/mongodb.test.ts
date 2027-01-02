import type { MongoClient } from 'mongodb';
import { describe, expect, it, vi } from 'vitest';
import { connectMongo } from '../../src/config/mongodb';

function createFakeClient(overrides?: {
  connect?: () => Promise<void>;
  ping?: () => Promise<Record<string, unknown>>;
  close?: () => Promise<void>;
}) {
  const connect = vi.fn(overrides?.connect ?? (async () => undefined));
  const command = vi.fn(overrides?.ping ?? (async () => ({ ok: 1 })));
  const db = vi.fn(() => ({ command }));
  const close = vi.fn(overrides?.close ?? (async () => undefined));

  const client = { connect, db, close } as unknown as MongoClient;
  return { client, connect, db, command, close };
}

describe('connectMongo', () => {
  it('connects, pings the database, and returns the client', async () => {
    const fake = createFakeClient();
    const factory = vi.fn(() => fake.client);

    const result = await connectMongo('mongodb://127.0.0.1:27017/recruitment', factory);

    expect(result).toBe(fake.client);
    expect(factory).toHaveBeenCalledWith('mongodb://127.0.0.1:27017/recruitment');
    expect(fake.connect).toHaveBeenCalledTimes(1);
    expect(fake.command).toHaveBeenCalledWith({ ping: 1 });
    expect(fake.close).not.toHaveBeenCalled();
  });

  it('closes the client and rethrows when connecting fails', async () => {
    const error = new Error('connect failed');
    const fake = createFakeClient({
      connect: async () => {
        throw error;
      },
    });

    await expect(
      connectMongo('mongodb://127.0.0.1:27017/recruitment', () => fake.client),
    ).rejects.toBe(error);
    expect(fake.command).not.toHaveBeenCalled();
    expect(fake.close).toHaveBeenCalledTimes(1);
  });

  it('closes the client and rethrows when ping fails', async () => {
    const error = new Error('ping failed');
    const fake = createFakeClient({
      ping: async () => {
        throw error;
      },
    });

    await expect(
      connectMongo('mongodb://127.0.0.1:27017/recruitment', () => fake.client),
    ).rejects.toBe(error);
    expect(fake.close).toHaveBeenCalledTimes(1);
  });

  it('preserves the original error if closing the client fails', async () => {
    const pingError = new Error('ping failed');
    const fake = createFakeClient({
      ping: async () => {
        throw pingError;
      },
      close: async () => {
        throw new Error('close failed');
      },
    });

    await expect(
      connectMongo('mongodb://127.0.0.1:27017/recruitment', () => fake.client),
    ).rejects.toBe(pingError);
    expect(fake.close).toHaveBeenCalledTimes(1);
  });
});
