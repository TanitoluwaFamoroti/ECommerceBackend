// server/src/middleware/validate.js

/**
 * Validate (and clean) request data against a Zod schema.
 *
 * The schema describes the parts of the request it cares about:
 *   z.object({ body: z.object({...}), params: z.object({...}), query: z.object({...}) })
 *
 * On success, req.body is replaced with the parsed result (trimmed, lowercased,
 * unknown keys stripped). On failure, the ZodError goes to errorHandler,
 * which returns a 400 with per-field details.
 */
export const validate = (schema) => async (req, res, next) => {
  try {
    const parsed = await schema.parseAsync({
      body: req.body,
      params: req.params,
      query: req.query,
    });

    if (parsed.body !== undefined) req.body = parsed.body;
    // req.query is read-only in Express 5, so it's validated but not reassigned.
    // Read validated query values from your controller as usual.
    next();
  } catch (err) {
    next(err);
  }
};