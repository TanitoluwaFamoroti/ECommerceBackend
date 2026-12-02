// server/src/config/flutterwave.js
import { env } from './env.js';
import { ApiError } from '../utils/ApiError.js';

const BASE_URL = 'https://api.flutterwave.com/v3';

/**
 * Minimal Flutterwave v3 client using Node's built-in fetch (Node 18+).
 * Authenticated with your secret key. Returns the parsed JSON body.
 */
export const flwRequest = async (method, path, body) => {
  if (!env.FLW_SECRET_KEY) {
    throw new ApiError(503, 'Payments are not configured on this server');
  }

  let res;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${env.FLW_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    console.error(`Flutterwave ${method} ${path} failed:`, err.message);
    throw new ApiError(502, 'Could not reach the payment provider');
  }

  const json = await res.json().catch(() => null);

  if (!res.ok || json?.status === 'error') {
    // Log the provider's reason server-side; don't expose it to clients
    console.error(`Flutterwave ${method} ${path} -> ${res.status}`, json);
    throw new ApiError(502, 'The payment provider rejected the request');
  }

  return json;
};