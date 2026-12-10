import { Request, Response, NextFunction } from 'express';
import { db } from '../../database/index.js';
import { hashToken } from '../../security/tokens.js';
import { sendError } from '../../utils/response.js';
import { logger } from '../../utils/logger.js';
import type { Device } from '../../database/schema.js';

export interface AuthRequest extends Request {
  deviceId?: string;
  deviceName?: string;
  isLocalHost?: boolean;
}

const AUTH_CACHE_TTL_MS = 15_000;
const LAST_SEEN_WRITE_THROTTLE_MS = 30_000;

interface CachedDeviceEntry {
  device: Device;
  cachedAt: number;
}

const deviceTokenCache = new Map<string, CachedDeviceEntry>();
const lastSeenWriteMap = new Map<string, number>();

export function invalidateDeviceAuthCache(deviceId?: string): void {
  if (!deviceId) {
    deviceTokenCache.clear();
    return;
  }
  for (const [tokenHash, entry] of deviceTokenCache.entries()) {
    if (entry.device.id === deviceId) {
      deviceTokenCache.delete(tokenHash);
    }
  }
}

/**
 * Bearer token authentication middleware.
 * Expects: Authorization: Bearer <token>
 * Automatically grants access to local PC requests (localhost / loopback).
 */
export async function authMiddleware(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const ip = req.ip || req.socket.remoteAddress;
  const isLoopback =
    ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1' || req.hostname === 'localhost';
  const authHeader = req.headers.authorization;

  // Local dashboard access on host machine
  if (isLoopback && (!authHeader || authHeader === 'Bearer pc-local')) {
    req.deviceId = 'pc-host';
    req.deviceName = 'PC Host';
    req.isLocalHost = true;
    next();
    return;
  }

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    sendError(res, 401, 'UNAUTHORIZED', 'Authorization header missing or invalid');
    return;
  }

  const token = authHeader.slice(7);

  if (!token || token.length < 10) {
    sendError(res, 401, 'UNAUTHORIZED', 'Invalid token format');
    return;
  }

  try {
    const now = Date.now();
    const tokenHash = hashToken(token);
    const cached = deviceTokenCache.get(tokenHash);
    let device: Device | null = null;

    if (cached && now - cached.cachedAt < AUTH_CACHE_TTL_MS) {
      device = cached.device;
    } else {
      device = db.devices.findFirst({ tokenHash });
      if (device) {
        deviceTokenCache.set(tokenHash, { device, cachedAt: now });
      }
    }

    if (!device) {
      sendError(res, 401, 'UNAUTHORIZED', 'Device not recognized');
      return;
    }

    if (device.revokedAt !== null && device.revokedAt !== undefined) {
      deviceTokenCache.delete(tokenHash);
      sendError(res, 403, 'DEVICE_REVOKED', 'Device access has been revoked');
      return;
    }

    // Throttle last_seen_at writes to avoid SQLite write lock contention on burst traffic
    const prevSeenWrite = lastSeenWriteMap.get(device.id) ?? 0;
    if (now - prevSeenWrite >= LAST_SEEN_WRITE_THROTTLE_MS) {
      lastSeenWriteMap.set(device.id, now);
      db.devices.update(device.id, { lastSeenAt: now });
    }

    req.deviceId = device.id;
    req.deviceName = device.name;
    req.isLocalHost = false;

    next();
  } catch (err) {
    logger.error('Auth middleware error:', err);
    sendError(res, 500, 'INTERNAL_ERROR', 'Authentication check failed');
  }
}
