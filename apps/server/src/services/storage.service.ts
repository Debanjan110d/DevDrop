import fs from 'fs';
import { pipeline } from 'stream';
import { Response } from 'express';
import { getTempFilePath, getIncomingFilePath } from '../storage/index.js';
import { logger } from '../utils/logger.js';

// 1 MB buffer improves LAN throughput significantly over Node's 64 KB default
export const STREAM_HIGH_WATER_MARK = 1024 * 1024;

export interface StorageWriteResult {
  finalPath: string;
  bytesWritten: number;
}

/**
 * Move a completed temp file to its final destination.
 * Uses zero-copy rename when on the same filesystem, with EXDEV stream fallback.
 */
export async function finalizeUpload(
  transferId: string,
  direction: 'mobile-to-pc' | 'pc-to-mobile',
  fileName: string
): Promise<StorageWriteResult> {
  const tempPath = getTempFilePath(transferId);
  const finalPath = getIncomingFilePath(direction, fileName);

  if (!fs.existsSync(tempPath)) {
    throw Object.assign(new Error('Temporary file not found'), {
      statusCode: 404,
      code: 'TEMP_FILE_NOT_FOUND',
    });
  }

  const stats = fs.statSync(tempPath);
  try {
    fs.renameSync(tempPath, finalPath);
  } catch (err: any) {
    if (err?.code === 'EXDEV') {
      await fs.promises.copyFile(tempPath, finalPath);
      await fs.promises.unlink(tempPath);
    } else {
      throw err;
    }
  }

  logger.info(`File finalized: ${tempPath} → ${finalPath} (${stats.size} bytes)`);

  return { finalPath, bytesWritten: stats.size };
}

/**
 * Stream a file download to the response with backpressure & clean abort handling.
 */
export function streamFileToResponse(filePath: string, res: Response): void {
  if (!fs.existsSync(filePath)) {
    throw Object.assign(new Error('File not found'), { statusCode: 404, code: 'FILE_NOT_FOUND' });
  }

  const stats = fs.statSync(filePath);
  res.setHeader('Content-Length', stats.size);

  const readStream = fs.createReadStream(filePath, { highWaterMark: STREAM_HIGH_WATER_MARK });
  pipeline(readStream, res, (err) => {
    if (err && err.code !== 'ERR_STREAM_PREMATURE_CLOSE') {
      logger.error('Stream error during download:', err);
      if (!res.headersSent) {
        res.status(500).json({
          success: false,
          error: { code: 'STREAM_ERROR', message: 'Error while streaming file' },
        });
      }
    }
  });
}

/**
 * Delete a temporary file if it exists.
 */
export function cleanupTempFile(transferId: string): void {
  const tempPath = getTempFilePath(transferId);
  try {
    if (fs.existsSync(tempPath)) {
      fs.unlinkSync(tempPath);
      logger.info(`Temp file cleaned up: ${tempPath}`);
    }
  } catch {
    // Ignore cleanup races
  }
}
