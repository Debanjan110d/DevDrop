import { Request, Response } from 'express';
import os from 'os';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { sendSuccess, sendError } from '../../utils/response.js';
import { config, updateStorageDir } from '../../config/index.js';
import { initStorage } from '../../storage/index.js';
import { getPrimaryLanAddress, getLanAddresses } from '../../discovery/network.js';
import { db } from '../../database/index.js';
import { logger } from '../../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../../../..');

interface AndroidReleaseMeta {
  androidVersion: string;
  androidVersionCode: number;
  apkAvailable: boolean;
  apkSize: number;
  apkUpdatedAt: number | null;
  releaseNotes: string;
}

function getAndroidReleaseMeta(): AndroidReleaseMeta {
  let androidVersion = '1.2.0';
  let androidVersionCode = 2;

  try {
    const appJsonPath = path.join(REPO_ROOT, 'apps', 'android', 'app.json');
    if (fs.existsSync(appJsonPath)) {
      const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
      if (appJson?.expo?.version) {
        androidVersion = String(appJson.expo.version);
      }
    }
  } catch {}

  try {
    const gradlePath = path.join(REPO_ROOT, 'apps', 'android', 'android', 'app', 'build.gradle');
    if (fs.existsSync(gradlePath)) {
      const gradle = fs.readFileSync(gradlePath, 'utf8');
      const match = gradle.match(/versionCode\s+(\d+)/);
      if (match?.[1]) {
        androidVersionCode = parseInt(match[1], 10);
      }
    }
  } catch {}

  const apkCandidates = [
    path.join(REPO_ROOT, 'apps', 'web', 'dist', 'devdrop.apk'),
    path.join(REPO_ROOT, 'apps', 'web', 'public', 'devdrop.apk'),
    path.join(REPO_ROOT, 'dist', 'devdrop.apk'),
  ];

  let apkAvailable = false;
  let apkSize = 0;
  let apkUpdatedAt: number | null = null;

  for (const candidate of apkCandidates) {
    try {
      if (fs.existsSync(candidate)) {
        const stat = fs.statSync(candidate);
        apkAvailable = true;
        apkSize = stat.size;
        apkUpdatedAt = stat.mtimeMs;
        break;
      }
    } catch {}
  }

  return {
    androidVersion,
    androidVersionCode,
    apkAvailable,
    apkSize,
    apkUpdatedAt,
    releaseNotes:
      'Auto-update engine, native clipboard sync, local Downloads/DevDrop vault browser, faster multi-file streaming & refreshed dark UI.',
  };
}

export async function getHealth(_req: Request, res: Response): Promise<void> {
  sendSuccess(res, {
    status: 'ok',
    nodeType: 'pc',
    deviceName: os.hostname() || 'DevDrop PC',
    timestamp: Date.now(),
  });
}

export async function updateStorageDirHandler(req: Request, res: Response): Promise<void> {
  const { storageDir } = req.body;
  if (!storageDir || typeof storageDir !== 'string') {
    sendError(res, 400, 'INVALID_PATH', 'storageDir string is required');
    return;
  }
  try {
    const updated = updateStorageDir(storageDir.trim());
    initStorage();
    sendSuccess(res, { storageDir: updated });
  } catch (err: any) {
    sendError(res, 500, 'STORAGE_UPDATE_FAILED', err?.message || 'Could not update storage directory');
  }
}

export async function getServerInfo(_req: Request, res: Response): Promise<void> {
  const androidMeta = getAndroidReleaseMeta();
  sendSuccess(res, {
    name: 'DevDrop',
    version: androidMeta.androidVersion,
    ...androidMeta,
    apkUrl: '/devdrop.apk',
    port: config.port,
    localAddress: `http://localhost:${config.port}`,
    networkAddress: `http://${getPrimaryLanAddress()}:${config.port}`,
    lanAddresses: getLanAddresses().map((a) => a.address),
    storageDir: config.storageDir,
    maxFileSize: config.maxFileSize,
    maxConcurrentTransfers: config.maxConcurrentTransfers,
  });
}

export async function getAppVersion(_req: Request, res: Response): Promise<void> {
  const androidMeta = getAndroidReleaseMeta();
  sendSuccess(res, {
    ...androidMeta,
    apkUrl: '/devdrop.apk',
  });
}

export async function getServerStatus(_req: Request, res: Response): Promise<void> {
  sendSuccess(res, {
    status: 'running',
    uptime: process.uptime(),
    activeTransfers: db.transfers.countActive(),
    totalDevices: db.devices.countAll(),
    timestamp: Date.now(),
  });
}

export async function shutdownServerHandler(_req: Request, res: Response): Promise<void> {
  sendSuccess(res, { message: 'DevDrop server is shutting down to conserve resources.' });
  setTimeout(() => {
    logger.info('User requested server shutdown. Shutting down process to release resources.');
    process.exit(0);
  }, 500);
}
