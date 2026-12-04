import { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../lib/firebase-admin';
import { DecodedIdToken } from 'firebase-admin/auth';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  if (req.method === 'OPTIONS') {
    next();
    return;
  }

  // optionalAuth may already have verified this token earlier in the same request.
  // req.user is server-populated only; avoid verifying a valid Firebase token twice.
  if (req.user?.uid) {
    next();
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing or invalid authorization token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Missing or invalid authorization token' });
    return;
  }

  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid token signature or expired session' });
    return;
  }
};

export function requireEditorialRole(req: AuthRequest, res: Response): boolean {
  const role = (req.user as (AuthRequest['user'] & { role?: string }) | undefined)?.role;
  if (role === 'admin' || role === 'professor' || role === 'editor') return true;
  res.status(403).json({
    error: 'دەسەڵاتی editor نییە. تەنها admin، professor یان editor دەتوانێت بڕیاری editorial تۆمار بکات.'
  });
  return false;
}

export const optionalAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  if (req.user?.uid) {
    next();
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader) {
    next();
    return;
  }

  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Invalid authorization scheme' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Missing bearer token' });
    return;
  }

  try {
    req.user = await adminAuth.verifyIdToken(token);
    next();
  } catch {
    // Do not silently downgrade a supplied invalid token to guest access.
    res.status(401).json({ error: 'Unauthorized: Invalid token signature or expired session' });
  }
};

