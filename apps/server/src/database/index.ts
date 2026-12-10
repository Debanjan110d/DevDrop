import { DatabaseSync, StatementSync } from 'node:sqlite';
import path from 'path';
import fs from 'fs';
import { config } from '../config/index.js';
import { logger } from '../utils/logger.js';
import type { Device, Transfer, PairingSession, IdempotencyKey } from './schema.js';

let _sqlite: DatabaseSync | null = null;
const _stmtCache = new Map<string, StatementSync>();

export function getSqlite(): DatabaseSync {
  if (!_sqlite) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return _sqlite;
}

function getStmt(sql: string): StatementSync {
  let stmt = _stmtCache.get(sql);
  if (!stmt) {
    stmt = getSqlite().prepare(sql);
    _stmtCache.set(sql, stmt);
  }
  return stmt;
}

function mapDeviceRow(row: any): Device {
  return {
    id: row.id,
    name: row.name,
    platform: row.platform,
    tokenHash: row.token_hash,
    pairedAt: Number(row.paired_at),
    lastSeenAt: Number(row.last_seen_at),
    revokedAt: row.revoked_at ? Number(row.revoked_at) : null,
  };
}

function mapTransferRow(row: any): Transfer {
  return {
    id: row.id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    fileSize: Number(row.file_size),
    direction: row.direction,
    sourceDeviceId: row.source_device_id,
    destinationDeviceId: row.destination_device_id,
    status: row.status,
    storagePath: row.storage_path,
    bytesTransferred: Number(row.bytes_transferred),
    createdAt: Number(row.created_at),
    completedAt: row.completed_at ? Number(row.completed_at) : null,
  };
}

export const db = {
  devices: {
    findFirst(where: { id?: string; tokenHash?: string }): Device | null {
      if (where.id) {
        const row = getStmt('SELECT * FROM devices WHERE id = ? LIMIT 1').get(where.id) as any;
        return row ? mapDeviceRow(row) : null;
      }
      if (where.tokenHash) {
        const row = getStmt('SELECT * FROM devices WHERE token_hash = ? LIMIT 1').get(where.tokenHash) as any;
        return row ? mapDeviceRow(row) : null;
      }
      return null;
    },

    findMany(): Device[] {
      const rows = getStmt('SELECT * FROM devices ORDER BY paired_at DESC').all() as any[];
      return rows.map(mapDeviceRow);
    },

    countAll(): number {
      const row = getStmt('SELECT COUNT(*) AS cnt FROM devices').get() as any;
      return Number(row?.cnt ?? 0);
    },

    insert(device: Device): void {
      getStmt(`
        INSERT INTO devices (id, name, platform, token_hash, paired_at, last_seen_at, revoked_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        device.id,
        device.name,
        device.platform,
        device.tokenHash,
        device.pairedAt,
        device.lastSeenAt,
        device.revokedAt ?? null
      );
    },

    update(id: string, updates: Partial<Record<keyof Device, any>>): void {
      const sqlite = getSqlite();
      const fields: string[] = [];
      const values: any[] = [];

      if (updates.name !== undefined) {
        fields.push('name = ?');
        values.push(updates.name);
      }
      if (updates.lastSeenAt !== undefined) {
        fields.push('last_seen_at = ?');
        values.push(updates.lastSeenAt);
      }
      if (updates.revokedAt !== undefined) {
        fields.push('revoked_at = ?');
        values.push(updates.revokedAt);
      }

      if (fields.length === 0) return;
      values.push(id);

      const sql = `UPDATE devices SET ${fields.join(', ')} WHERE id = ?`;
      getStmt(sql).run(...values);
    },
  },

  transfers: {
    findFirst(where: { id: string }): Transfer | null {
      const row = getStmt('SELECT * FROM transfers WHERE id = ? LIMIT 1').get(where.id) as any;
      return row ? mapTransferRow(row) : null;
    },

    findMany(sourceDeviceId?: string): Transfer[] {
      const rows = sourceDeviceId
        ? (getStmt(
            'SELECT * FROM transfers WHERE source_device_id = ? OR destination_device_id = ? ORDER BY created_at DESC'
          ).all(sourceDeviceId, sourceDeviceId) as any[])
        : (getStmt('SELECT * FROM transfers ORDER BY created_at DESC').all() as any[]);
      return rows.map(mapTransferRow);
    },

    findRecentText(limit: number = 30): Transfer[] {
      const rows = getStmt(
        "SELECT * FROM transfers WHERE mime_type = 'text/plain' AND storage_path IS NOT NULL ORDER BY created_at DESC LIMIT ?"
      ).all(limit) as any[];
      return rows.map(mapTransferRow);
    },

    countActive(): number {
      const row = getStmt(
        "SELECT COUNT(*) AS cnt FROM transfers WHERE status IN ('uploading', 'downloading')"
      ).get() as any;
      return Number(row?.cnt ?? 0);
    },

    insert(transfer: Transfer): void {
      getStmt(`
        INSERT INTO transfers (
          id, file_name, mime_type, file_size, direction,
          source_device_id, destination_device_id, status,
          storage_path, bytes_transferred, created_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        transfer.id,
        transfer.fileName,
        transfer.mimeType,
        transfer.fileSize,
        transfer.direction,
        transfer.sourceDeviceId,
        transfer.destinationDeviceId,
        transfer.status,
        transfer.storagePath ?? null,
        transfer.bytesTransferred,
        transfer.createdAt,
        transfer.completedAt ?? null
      );
    },

    update(id: string, updates: Partial<Record<keyof Transfer, any>>): void {
      const fields: string[] = [];
      const values: any[] = [];

      if (updates.status !== undefined) {
        fields.push('status = ?');
        values.push(updates.status);
      }
      if (updates.storagePath !== undefined) {
        fields.push('storage_path = ?');
        values.push(updates.storagePath);
      }
      if (updates.bytesTransferred !== undefined) {
        fields.push('bytes_transferred = ?');
        values.push(updates.bytesTransferred);
      }
      if (updates.completedAt !== undefined) {
        fields.push('completed_at = ?');
        values.push(updates.completedAt);
      }

      if (fields.length === 0) return;
      values.push(id);

      getStmt(`UPDATE transfers SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    },
  },

  pairingSessions: {
    findFirst(where: { tokenHash: string }): PairingSession | null {
      const row = getStmt('SELECT * FROM pairing_sessions WHERE token_hash = ? LIMIT 1').get(
        where.tokenHash
      ) as any;
      if (!row) return null;
      return {
        id: row.id,
        tokenHash: row.token_hash,
        expiresAt: Number(row.expires_at),
        usedAt: row.used_at ? Number(row.used_at) : null,
      };
    },

    insert(session: PairingSession): void {
      getStmt(`
        INSERT INTO pairing_sessions (id, token_hash, expires_at, used_at)
        VALUES (?, ?, ?, ?)
      `).run(session.id, session.tokenHash, session.expiresAt, session.usedAt ?? null);
    },

    markUsed(id: string, now: number): void {
      getStmt('UPDATE pairing_sessions SET used_at = ? WHERE id = ?').run(now, id);
    },

    deleteExpired(now: number): void {
      getStmt('DELETE FROM pairing_sessions WHERE expires_at < ?').run(now);
    },
  },

  idempotencyKeys: {
    findFirst(where: { key: string }): IdempotencyKey | null {
      const row = getStmt('SELECT * FROM idempotency_keys WHERE key = ? LIMIT 1').get(where.key) as any;
      if (!row) return null;
      return {
        key: row.key,
        deviceId: row.device_id,
        transferId: row.transfer_id,
        createdAt: Number(row.created_at),
      };
    },

    insert(keyRecord: IdempotencyKey): void {
      getStmt(`
        INSERT INTO idempotency_keys (key, device_id, transfer_id, created_at)
        VALUES (?, ?, ?, ?)
      `).run(keyRecord.key, keyRecord.deviceId, keyRecord.transferId, keyRecord.createdAt);
    },
  },
};

export function getDb() {
  return db;
}

export function initDatabase(): void {
  const dbDir = path.dirname(config.databasePath);
  fs.mkdirSync(dbDir, { recursive: true });

  logger.info(`Initializing SQLite database at ${config.databasePath}`);
  _stmtCache.clear();
  _sqlite = new DatabaseSync(config.databasePath);

  // Performance PRAGMAs tuned for WAL-mode LAN server workloads
  _sqlite.exec('PRAGMA journal_mode = WAL;');
  _sqlite.exec('PRAGMA synchronous = NORMAL;');
  _sqlite.exec('PRAGMA temp_store = MEMORY;');
  _sqlite.exec('PRAGMA cache_size = -16000;');
  _sqlite.exec('PRAGMA mmap_size = 67108864;');
  _sqlite.exec('PRAGMA foreign_keys = ON;');

  // Run migrations
  runMigrations(_sqlite);
  logger.info('Database initialized successfully');
}

function runMigrations(sqlite: DatabaseSync): void {
  logger.info('Running database migrations...');

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      platform TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      paired_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      revoked_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS transfers (
      id TEXT PRIMARY KEY,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      direction TEXT NOT NULL,
      source_device_id TEXT NOT NULL,
      destination_device_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      storage_path TEXT,
      bytes_transferred INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      completed_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS pairing_sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      key TEXT PRIMARY KEY,
      device_id TEXT NOT NULL,
      transfer_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_devices_token_hash ON devices(token_hash);
    CREATE INDEX IF NOT EXISTS idx_transfers_source_device ON transfers(source_device_id);
    CREATE INDEX IF NOT EXISTS idx_transfers_destination_device ON transfers(destination_device_id);
    CREATE INDEX IF NOT EXISTS idx_transfers_status ON transfers(status);
    CREATE INDEX IF NOT EXISTS idx_transfers_created_at ON transfers(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_transfers_mime_created ON transfers(mime_type, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_pairing_sessions_expires ON pairing_sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_idempotency_device ON idempotency_keys(device_id);
  `);

  logger.info('Database migrations complete');
}

export function closeDatabase(): void {
  _stmtCache.clear();
  if (_sqlite) {
    _sqlite.close();
    _sqlite = null;
    logger.info('Database connection closed');
  }
}
