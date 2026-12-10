import type { Connection } from '../database/connection.js';
import { connection as sharedConnection } from '../database/database.js';
import { Repository, type TableSpec } from '../database/repository.js';

/**
 * Where member reviews are kept: one per member, a new review replaces the old one. On the bot's one connection:
 * Postgres when DATABASE_URL points at one, so reviews outlive a redeploy; otherwise the local SQLite file.
 */
export interface ReviewStore {
  readonly kind: 'postgres' | 'sqlite';
  init(): Promise<void>;
  get(discordUserId: string): Promise<ReviewRecord | null>;
  /** Insert, or replace this member's review (keeping when they first reviewed). */
  save(review: ReviewRecord): Promise<void>;
  remove(discordUserId: string): Promise<void>;
  /** The star count of every review, for the average. */
  listStars(): Promise<number[]>;
}

export interface ReviewRecord {
  discordUserId: string;
  stars: number;
  headline: string;
  text: string;
  /** The posted card in the review channel, so a new review can take its place. */
  messageId: string | null;
  createdAt: number;
  updatedAt: number;
}

// The table as earlier versions of the bot made it in Postgres (the review's text is in "body").
export const REVIEWS: TableSpec<ReviewRecord> = {
  table: 'reviews',
  columns: {
    discordUserId: { column: 'discord_user_id', type: 'text' },
    stars: { column: 'stars', type: 'integer' },
    headline: { column: 'headline', type: 'text' },
    text: { column: 'body', type: 'text' },
    messageId: { column: 'message_id', type: 'text', nullable: true },
    createdAt: { column: 'created_at', type: 'bigint' },
    updatedAt: { column: 'updated_at', type: 'bigint' },
  },
  primaryKey: ['discordUserId'],
};

export class ReviewRecords implements ReviewStore {
  readonly rows: Repository<ReviewRecord>;

  constructor(private readonly connection: Connection = sharedConnection()) {
    this.rows = new Repository(connection, REVIEWS);
  }

  get kind(): 'postgres' | 'sqlite' {
    return this.connection.kind;
  }

  async init(): Promise<void> {
    // The local SQLite file kept this table under the record's own names; its reviews move over once.
    await this.rows.adoptSqliteLegacy('reviews', {
      discordUserId: 'discordUserId',
      stars: 'stars',
      headline: 'headline',
      text: 'text',
      messageId: 'messageId',
      createdAt: 'createdAt',
      updatedAt: 'updatedAt',
    });
    await this.rows.ensure();
  }

  get(discordUserId: string): Promise<ReviewRecord | null> {
    return this.rows.first({ discordUserId });
  }

  async save(review: ReviewRecord): Promise<void> {
    // A new review replaces the old one, but keeps when the member first reviewed.
    await this.rows.upsert(review, { update: ['stars', 'headline', 'text', 'messageId', 'updatedAt'] });
  }

  async remove(discordUserId: string): Promise<void> {
    await this.rows.delete({ discordUserId });
  }

  async listStars(): Promise<number[]> {
    return (await this.rows.list()).map((review) => review.stars);
  }
}

export function createReviewStore(): ReviewStore {
  return new ReviewRecords();
}
