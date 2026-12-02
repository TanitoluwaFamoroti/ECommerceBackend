// server/src/webhooks/flutterwave.webhook.js
import crypto from 'crypto';
import { env } from '../config/env.js';
import { handleWebhookEvent } from '../services/payment.service.js';

// Constant-time comparison so the secret can't be guessed from response timing
const safeEqual = (received, expected) => {
  const a = Buffer.from(String(received || ''));
  const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

/**
 * POST /api/webhooks/flutterwave
 *
 * Flutterwave v3 authenticates webhooks by sending the "secret hash" you set in
 * the dashboard in a `verif-hash` header. We compare it to FLW_SECRET_HASH.
 * The payload itself is never trusted: the service re-verifies the transaction
 * with Flutterwave's API before marking anything paid.
 */
export const flutterwaveWebhook = async (req, res) => {
  if (!env.FLW_SECRET_KEY || !env.FLW_SECRET_HASH) {
    console.error('Flutterwave webhook called but payments are not configured');
    return res.status(503).json({ received: false });
  }

  if (!safeEqual(req.headers['verif-hash'], env.FLW_SECRET_HASH)) {
    console.warn('Flutterwave webhook rejected: bad verif-hash');
    return res.status(401).send('Invalid signature');
  }

  try {
    await handleWebhookEvent(req.body);
    return res.json({ received: true });
  } catch (err) {
    // A non-2xx response makes Flutterwave retry the delivery later
    console.error('Error handling Flutterwave webhook:', err);
    return res.status(500).json({ received: false });
  }
};