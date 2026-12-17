import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ManagedService } from '../../core/index.js';
import { GcsError, type ServiceHealth } from '../../models/index.js';
import { runMigrations } from '../migrations/index.js';

export class StorageDatabase implements ManagedService {
  public readonly name = 'storage';
  private db: DatabaseSync | null = null;
  private writeQueue: Array<() => void> = [];
  private flushTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly dbPath: string,
    private readonly batchFlushMs = 100,
  ) {}

  start(): void {
    if (this.db) return;
    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(this.dbPath)), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    if (this.dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    }
    runMigrations(this.db);

    this.flushTimer = setInterval(() => {
      this.flushBatch();
    }, this.batchFlushMs);
    this.flushTimer.unref?.();
  }

  stop(): void {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    this.flushBatch();
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  getConnection(): DatabaseSync {
    if (!this.db) {
      throw new GcsError('STORAGE_ERROR', 'StorageDatabase is not started');
    }
    return this.db;
  }

  enqueueWrite(fn: (db: DatabaseSync) => void): void {
    if (!this.db) return;
    this.writeQueue.push(() => fn(this.db!));
    if (this.writeQueue.length >= 200) {
      this.flushBatch();
    }
  }

  flushBatch(): void {
    if (!this.db || this.writeQueue.length === 0) return;
    const ops = this.writeQueue.splice(0, this.writeQueue.length);
    this.db.exec('BEGIN');
    try {
      for (const op of ops) op();
      this.db.exec('COMMIT');
    } catch {
      this.db.exec('ROLLBACK');
    }
  }

  getStorageUsageBytes(): { dbBytes: number; dbPath: string } {
    if (this.dbPath === ':memory:') return { dbBytes: 0, dbPath: ':memory:' };
    try {
      const st = fs.statSync(this.dbPath);
      return { dbBytes: st.size, dbPath: this.dbPath };
    } catch {
      return { dbBytes: 0, dbPath: this.dbPath };
    }
  }

  pruneOlderThan(retentionMs: number): { diagnosticsDeleted: number; auditDeleted: number } {
    const db = this.getConnection();
    const cutoff = Date.now() - retentionMs;
    const d1 = db.prepare('DELETE FROM diagnostics_log WHERE created_at_ms < ?').run(cutoff);
    const d2 = db.prepare('DELETE FROM audit_log WHERE created_at_ms < ?').run(cutoff);
    return {
      diagnosticsDeleted: Number(d1.changes),
      auditDeleted: Number(d2.changes),
    };
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: this.db !== null,
      status: this.db ? `open (${this.dbPath}), queued=${this.writeQueue.length}` : 'closed',
      lastUpdatedAtMs: Date.now(),
    };
  }
}
