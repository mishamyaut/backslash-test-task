import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

import { ApiError } from '../errors';

export interface ErrorLogger {
  error: (message: string, meta?: unknown) => void;
}

export function makeErrorMiddleware(logger: ErrorLogger): ErrorRequestHandler {
  return (err, _req, res, _next) => {
    if (err instanceof ApiError) {
      res.status(err.httpStatus).json({ error: err.asPayload() });
      return;
    }

    if (err instanceof ZodError) {
      res.status(400).json({
        error: {
          errorCode: 'BAD_REQUEST',
          message: 'Request validation failed.',
          details: { issues: err.issues },
        },
      });
      return;
    }

    logger.error('Unhandled exception in request pipeline.', err);
    res.status(500).json({
      error: { errorCode: 'INTERNAL', message: 'Unexpected internal error.' },
    });
  };
}
