// server/tests/helpers/testDb.js
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

let replSet;

// A replica set (not a plain mongod) because order creation uses transactions
export const connectTestDb = async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri(), { dbName: 'test' });
  // Build indexes (unique slug/email, text search) before the first test runs
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
};

export const clearTestDb = async () => {
  await Promise.all(
    Object.values(mongoose.connection.collections).map((c) => c.deleteMany({}))
  );
};

export const disconnectTestDb = async () => {
  await mongoose.disconnect();
  await replSet?.stop();
};