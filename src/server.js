// server/src/server.js
// Keep this import first: it loads .env before anything else reads process.env
import { env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import app from './app.js';

let server;

const start = async () => {
  await connectDB();

  server = app.listen(env.PORT, () => {
    console.log(`Server running in ${env.NODE_ENV} mode on http://localhost:${env.PORT}`);
  });
};

const shutdown = async (signal) => {
  console.log(`${signal} received, shutting down...`);

  // Stop accepting new connections, let in-flight requests finish, then close the DB
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await disconnectDB();
  process.exit(0);
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Errors outside Express (the errorHandler can't see these): log and exit,
// and let your process manager (or hosting platform) restart the app.
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
  process.exit(1);
});
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
  process.exit(1);
});

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});