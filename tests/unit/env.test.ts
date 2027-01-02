import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env['MONGODB_URI'] ??= 'mongodb://127.0.0.1:27017/recruitment_test';
});

import { parseEnv } from '../../src/config/env';

describe('parseEnv', () => {
  it('throws when MONGODB_URI is missing', () => {
    expect(() => parseEnv({})).toThrow(/MONGODB_URI/);
  });

  it('throws when MONGODB_URI is empty or whitespace', () => {
    expect(() => parseEnv({ MONGODB_URI: '' })).toThrow(/MONGODB_URI is required/);
    expect(() => parseEnv({ MONGODB_URI: '   ' })).toThrow(/MONGODB_URI is required/);
  });

  it('throws when MONGODB_URI omits a database name', () => {
    expect(() => parseEnv({ MONGODB_URI: 'mongodb://127.0.0.1:27017' })).toThrow(
      /Must be a MongoDB URI with an explicit database name/,
    );
    expect(() => parseEnv({ MONGODB_URI: 'mongodb://127.0.0.1:27017/?retryWrites=true' })).toThrow(
      /Must be a MongoDB URI with an explicit database name/,
    );
  });

  it('accepts valid mongodb and mongodb+srv URIs and trims whitespace', () => {
    expect(parseEnv({ MONGODB_URI: '  mongodb://127.0.0.1:27017/recruitment  ' }).mongodbUri).toBe(
      'mongodb://127.0.0.1:27017/recruitment',
    );
    expect(
      parseEnv({ MONGODB_URI: 'mongodb+srv://cluster.example.net/recruitment' }).mongodbUri,
    ).toBe('mongodb+srv://cluster.example.net/recruitment');
  });
});
