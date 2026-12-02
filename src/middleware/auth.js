// server/src/middleware/auth.js
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';

const COOKIE_NAME = 'token';

/**
 * Pull the JWT from the httpOnly cookie (browser clients) or from an
 * "Authorization: Bearer <token>" header (Postman, mobile apps, tests).
 * Requires `cookie-parser` to be mounted in app.js.
 */
const extractToken = (req) => {
  if (req.cookies?.[COOKIE_NAME]) return req.cookies[COOKIE_NAME];

  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7).trim();

  return null;
};

/**
 * Verify the token and load the user it belongs to.
 * Returns the user, or throws an ApiError(401).
 */
const authenticate = async (token) => {
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      throw new ApiError(401, 'Session expired, please log in again');
    }
    throw new ApiError(401, 'Invalid authentication token');
  }

  // Hit the database so deleted/disabled users and role changes take effect
  // immediately, rather than staying valid until the token expires.
  const user = await User.findById(payload.sub).select(
    'email role isActive passwordChangedAt'
  );

  if (!user || user.isActive === false) {
    throw new ApiError(401, 'Account no longer exists or is disabled');
  }

  // Invalidate tokens issued before the last password change
  if (user.passwordChangedAt) {
    const changedAtSeconds = Math.floor(user.passwordChangedAt.getTime() / 1000);
    if (payload.iat < changedAtSeconds) {
      throw new ApiError(401, 'Password was changed, please log in again');
    }
  }

  return user;
};

/**
 * Require a logged-in user. Sets req.user = { id, email, role }.
 */
export const requireAuth = async (req, res, next) => {
  try {
    const token = extractToken(req);
    if (!token) throw new ApiError(401, 'Authentication required');

    const user = await authenticate(token);
    req.user = { id: user._id.toString(), email: user.email, role: user.role };
    next();
  } catch (err) {
    next(err);
  }
};

/**
 * Attach req.user if a valid token is present, but don't block anonymous
 * visitors. Useful for routes that behave differently for logged-in users
 * (e.g. guest checkout vs. member checkout, or showing "in your wishlist").
 * An invalid or expired token is treated as "not logged in".
 */
export const optionalAuth = async (req, res, next) => {
  try {
    const token = extractToken(req);
    if (token) {
      try {
        const user = await authenticate(token);
        req.user = { id: user._id.toString(), email: user.email, role: user.role };
      } catch (err) {
        if (!(err instanceof ApiError)) throw err;
        // Bad token: continue as anonymous
      }
    }
    next();
  } catch (err) {
    next(err);
  }
};