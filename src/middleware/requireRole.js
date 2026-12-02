// server/src/middleware/requireRole.js
import { ApiError } from '../utils/ApiError.js';

/**
 * Allow only users whose role is in the given list.
 * Must run AFTER requireAuth, which sets req.user.
 *
 *   router.post('/', requireAuth, requireRole('admin'), controller.create);
 *   router.get('/reports', requireAuth, requireRole('admin', 'manager'), controller.reports);
 */
export const requireRole =
  (...allowedRoles) =>
  (req, res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(new ApiError(403, 'You do not have permission to do that'));
    }

    return next();
  };