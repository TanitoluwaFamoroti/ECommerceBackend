// server/src/app.js
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import { env } from './config/env.js';
import routes from './routes/index.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { flutterwaveWebhook } from './webhooks/flutterwave.webhook.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';

const app = express();

// Behind a proxy (Render, Railway, Nginx) so req.ip and rate limiting work correctly
app.set('trust proxy', 1);

app.use(helmet());

app.use(
  cors({
    origin: (origin, callback) => {
      // No origin = Postman, curl, server-to-server: allow
      if (!origin || origin === env.CLIENT_URL) return callback(null, true);
      return callback(new Error('Not allowed by CORS'));
    },
    credentials: true, // required for the httpOnly auth cookie
  })
);

if (env.NODE_ENV !== 'test') {
  app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
}

app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

// Flutterwave webhook. Mounted before the /api router so apiLimiter doesn't
// throttle their servers. It authenticates with a verif-hash header, so the
// normal parsed JSON body is fine here.
app.post('/api/webhooks/flutterwave', flutterwaveWebhook);

// Health check for load balancers and uptime monitors
app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.use('/api', apiLimiter, routes);

// Must be last
app.use(notFoundHandler);
app.use(errorHandler);

export default app;