import type { ErrorRequestHandler, RequestHandler } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { AppError } from '../errors.js';

const MULTER_MESSAGES: Partial<Record<multer.ErrorCode, [number, string]>> = {
  LIMIT_FILE_SIZE: [413, 'A file exceeds the maximum allowed size.'],
  LIMIT_FILE_COUNT: [400, 'Too many files uploaded.'],
  LIMIT_UNEXPECTED_FILE: [400, 'Unexpected file field. Upload files under the "files" field.'],
  LIMIT_FIELD_VALUE: [400, 'A form field is too long.'],
  LIMIT_PART_COUNT: [400, 'Too many form parts.'],
};

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
};

/** Maps known errors to safe client messages; never leaks stack traces or internals. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }
  if (err instanceof multer.MulterError) {
    const [status, message] = MULTER_MESSAGES[err.code] ?? [400, 'Invalid upload.'];
    res.status(status).json({ error: { code: err.code, message, details: err.field ? { field: err.field } : undefined } });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request.',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    });
    return;
  }
  console.error('[unhandled]', err);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' } });
};
