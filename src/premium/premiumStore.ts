import type { Connection } from '../database/connection.js';
import { connection as sharedConnection } from '../database/database.js';
import { Repository, type TableSpec } from '../database/repository.js';
import { DEFAULT_GAME_ID, gameById, type GameId } from '../games/registry.js';
import type { Mark } from './fingerprint.js';

/**
 * The premium script file subscribers receive. It is uploaded by the owner with /tcp release and kept in the
 * database, never in the bot's repository (which is public). Postgres when DATABASE_URL points at one,
 * otherwise the local SQLite file. Each game has its own file (DayZ unless another game is named).
 */
export interface PremiumFile {
  fileName: string;
  content: Buffer;
  sha256: string;
  uploadedAt: number;
  uploadedBy: string;
}

/** The fingerprint one member's copy of one upload carries. */
export interface MarkRecord extends Mark {
  discordUserId: string;
  fileSha: string;
  createdAt: number;
}

export interface PremiumStore {
  readonly kind: 'postgres' | 'sqlite';
  init(): Promise<void>;
  get(game?: GameId): Promise<PremiumFile | null>;
  save(file: PremiumFile, game?: GameId): Promise<void>;
  /** The mark this member's copy of this upload carries, if they have been sent one. */
  getMark(discordUserId: string, fileSha: string): Promise<Mark | null>;
  /**
   * Gives this member this mark for this upload, unless they already have one. Returns the mark they now
   * have, or null when another member already holds the same name and value (pick another and try again).
   */
  claimMark(discordUserId: string, fileSha: string, mark: Mark): Promise<Mark | null>;
  listMarks(): Promise<MarkRecord[]>;
}

interface StoredFile extends PremiumFile {
  key: string;
}

export const FILES: TableSpec<StoredFile> = {
  table: 'premium_files',
  columns: {
    key: { column: 'key', type: 'text' },
    fileName: { column: 'file_name', type: 'text' },
    content: { column: 'content', type: 'bytes' },
    sha256: { column: 'sha256', type: 'text' },
    uploadedAt: { column: 'uploaded_at', type: 'bigint' },
    uploadedBy: { column: 'uploaded_by', type: 'text' },
  },
  primaryKey: ['key'],
};

// One mark per member per upload, and no two members with the same name and value. A mark belongs to one
// upload (its sha256), so marks never mix between games.
export const MARKS: TableSpec<MarkRecord> = {
  table: 'premium_marks',
  columns: {
    discordUserId: { column: 'discord_user_id', type: 'text' },
    fileSha: { column: 'file_sha', type: 'text' },
    name: { column: 'mark_name', type: 'text' },
    value: { column: 'mark_value', type: 'integer' },
    createdAt: { column: 'created_at', type: 'bigint' },
  },
  primaryKey: ['discordUserId', 'fileSha'],
  unique: [['name', 'value']],
};

export class PremiumRecords implements PremiumStore {
  readonly files: Repository<StoredFile>;
  readonly marks: Repository<MarkRecord>;

  constructor(private readonly connection: Connection = sharedConnection()) {
    this.files = new Repository(connection, FILES);
    this.marks = new Repository(connection, MARKS);
  }

  get kind(): 'postgres' | 'sqlite' {
    return this.connection.kind;
  }

  async init(): Promise<void> {
    await this.files.ensure();
    await this.marks.ensure();
  }

  async get(game: GameId = DEFAULT_GAME_ID): Promise<PremiumFile | null> {
    const stored = await this.files.first({ key: gameById(game).premiumFileKey });
    if (!stored) return null;
    const { key: _key, ...file } = stored;
    return file;
  }

  async save(file: PremiumFile, game: GameId = DEFAULT_GAME_ID): Promise<void> {
    const { fileName, content, sha256, uploadedAt, uploadedBy } = file;
    await this.files.upsert({ key: gameById(game).premiumFileKey, fileName, content, sha256, uploadedAt, uploadedBy });
  }

  async getMark(discordUserId: string, fileSha: string): Promise<Mark | null> {
    const record = await this.marks.first({ discordUserId, fileSha });
    return record ? { name: record.name, value: record.value } : null;
  }

  async claimMark(discordUserId: string, fileSha: string, mark: Mark): Promise<Mark | null> {
    await this.marks.insertIfAbsent({ discordUserId, fileSha, name: mark.name, value: mark.value, createdAt: Date.now() });
    return this.getMark(discordUserId, fileSha);
  }

  async listMarks(): Promise<MarkRecord[]> {
    return this.marks.list();
  }
}

export function createPremiumStore(): PremiumStore {
  return new PremiumRecords();
}
