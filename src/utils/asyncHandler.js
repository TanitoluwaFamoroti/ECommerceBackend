// server/src/utils/asyncHandler.js

// Forwards rejected promises from async route handlers to the error middleware.
// Express 5 does this natively, so this can be removed if you're on Express 5.
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);