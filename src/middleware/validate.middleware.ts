import { NextFunction, Request, Response } from 'express';
import { ZodSchema } from 'zod';
import { ApiError } from '../utils/errors';

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(
        new ApiError(400, 'Validation failed', 'VALIDATION_ERROR', {
          issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        })
      );
      return;
    }
    req.body = result.data;
    next();
  };
}
