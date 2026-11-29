import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {NextFunction, Request, Response} from 'express';
import type {UserRole} from '../src/types/escritosia.ts';

export interface AuthTokenPayload {
  uid: string;
  email: string;
  authorName: string;
  role: UserRole;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthTokenPayload;
}

const SECRET_FILE_PATH = path.resolve(process.cwd(), '.data', '.session-secret');
let cachedFallbackSecret: string | null = null;

function getOrCreatePersistedSecret(): string {
  if (cachedFallbackSecret) return cachedFallbackSecret;
  try {
    const dir = path.dirname(SECRET_FILE_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, {recursive: true});
    }
    if (fs.existsSync(SECRET_FILE_PATH)) {
      const existing = fs.readFileSync(SECRET_FILE_PATH, 'utf-8').trim();
      if (existing.length >= 32) {
        cachedFallbackSecret = existing;
        return existing;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SECRET_FILE_PATH, generated, {encoding: 'utf-8', mode: 0o600});
    cachedFallbackSecret = generated;
    return generated;
  } catch {
    cachedFallbackSecret = crypto.randomBytes(32).toString('hex');
    return cachedFallbackSecret;
  }
}

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : getOrCreatePersistedSecret();
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

export function signAuthToken(user: {
  uid: string;
  email: string;
  authorName: string;
  role: UserRole;
}): string {
  const payload: AuthTokenPayload = {
    uid: user.uid,
    email: user.email,
    authorName: user.authorName,
    role: user.role,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifyAuthToken(token: string): AuthTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', getSessionSecret())
      .update(body)
      .digest('base64url');

    const sigBuf = Buffer.from(sig, 'utf-8');
    const expectedBuf = Buffer.from(expectedSig, 'utf-8');
    if (sigBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8')) as AuthTokenPayload;
    if (!payload.uid || !payload.email || typeof payload.exp !== 'number') return null;
    if (Date.now() > payload.exp) return null;
    if (!payload.role) payload.role = 'user';
    return payload;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({error: 'Debes iniciar sesión para acceder a tu espacio privado.'});
    return;
  }
  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({error: 'Tu sesión expiró o no es válida. Vuelve a iniciar sesión.'});
    return;
  }
  req.authUser = payload;
  next();
}
