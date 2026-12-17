// Test-only: the real index (SqliteLibraryIndex) on an in-memory database with schema.sql, filled
// through its own upsertRecords, so fixtures have exactly the rows the real index would write.
import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  FolderRecord,
  ItemRecord,
  LibraryRecord,
  SmartFolderRecord,
} from '../../../shared/types';
import type { LibraryIndex, QueryEngine, UrlBuilder } from '../../contracts';
import { SqliteLibraryIndex } from '../libraryIndex';
import { SqlQueryEngine } from './engine';

const schema = readFileSync(join(import.meta.dirname, '../schema.sql'), 'utf8');

export const urls: UrlBuilder = {
  thumb: (id, v) => `thumb://${id}?v=${v}`,
  file: (id, v) => `file://${id}?v=${v}`,
  preview: (id, ext, v) => `preview://${id}.${ext}?v=${v}`,
};

export const folder = (
  id: string,
  name: string,
  children: FolderRecord[] = [],
  extra: Partial<FolderRecord> = {},
): FolderRecord => ({
  id,
  name,
  description: '',
  children,
  modificationTime: 1,
  tags: [],
  password: '',
  passwordTips: '',
  ...extra,
});

export const makeRoot = (
  folders: FolderRecord[] = [],
  smartFolders: SmartFolderRecord[] = [],
  extra: Partial<LibraryRecord> = {},
): LibraryRecord => ({
  folders,
  smartFolders,
  quickAccess: [],
  tagsGroups: [],
  modificationTime: 1,
  applicationVersion: '4.0.0',
  ...extra,
});

export class Fixture {
  readonly ix: SqliteLibraryIndex;
  private seq = 0;

  constructor(root: LibraryRecord = makeRoot()) {
    const db = new Database(':memory:');
    db.exec(schema);
    this.ix = new SqliteLibraryIndex(db, 'test');
    this.setRoot(root);
  }

  get db(): Database.Database {
    return this.ix.db;
  }

  get root(): LibraryRecord {
    return this.ix.getRoot()!;
  }

  /** Call before adding items (folder names go into each item's FTS row). */
  setRoot(root: LibraryRecord): void {
    this.ix.setRoot(root);
  }

  /** Fill in a plausible record around `partial` and index it. Returns the full record. */
  add(partial: Partial<ItemRecord> & { name: string }): ItemRecord {
    this.seq++;
    const t = 1_700_000_000_000 + this.seq * 1000;
    const rec: ItemRecord = {
      id: partial.id ?? `ITEM${String(this.seq).padStart(9, '0')}`,
      size: 1000,
      btime: 0,
      mtime: 0,
      ext: 'png',
      tags: [],
      folders: [],
      isDeleted: false,
      url: '',
      annotation: '',
      modificationTime: t,
      lastModified: t,
      ...partial,
    } as ItemRecord;
    this.ix.upsertRecords([rec]);
    return rec;
  }

  index(): LibraryIndex {
    return this.ix;
  }

  engine(): QueryEngine {
    return new SqlQueryEngine(this.index(), urls, (id) => `/lib/images/${id}.info/file`);
  }
}
