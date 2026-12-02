// server/vitest.config.js
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    testTimeout: 30_000,
    hookTimeout: 120_000, // the first run downloads a MongoDB binary if a system binary isn't specified with MONGOMS_SYSTEM_BINARY
    fileParallelism: false, // each file starts its own in-memory database
    // Applied before any module reads process.env (src/config/env.js validates these)
    env: {
      NODE_ENV: 'test',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/unused-in-tests',
      JWT_SECRET: 'test-secret-test-secret-test-secret-123',
      CLIENT_URL: 'http://localhost:5173',
      CURRENCY: 'NGN',
      FLW_SECRET_KEY: 'FLWSECK_TEST-dummy-key',
      FLW_SECRET_HASH: 'test-secret-hash',
      // MONGOMS_SYSTEM_BINARY: '/usr/bin/mongod', // use system binary for tests
    },
  },
});