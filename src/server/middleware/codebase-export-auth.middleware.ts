import type { NextFunction, Request, Response } from 'express';
import { requireEditorialRole, type AuthRequest } from '../../middleware/auth';

export function requireCodebaseExportAccess(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (requireEditorialRole(req as AuthRequest, res)) {
    next();
  }
}
