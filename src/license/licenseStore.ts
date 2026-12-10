import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import type { Connection } from '../database/connection.js';
import { connection as sharedConnection } from '../database/database.js';
import { Repository, type TableSpec } from '../database/repository.js';
import { DEFAULT_GAME_ID, type GameId } from '../games/registry.js';

/**
 * Where subscriptions and issued codes are kept. Postgres when DATABASE_URL points at one, so the
 * records outlive a redeploy; otherwise the local SQLite file, which is fine for development.
 *
 * One Premium membership covers every game, so a subscription belongs to the member. Codes belong to a game:
 * each is stored with the game it was made for (codes made before there were other games are DayZ's). Where
 * a method takes a game, leaving it out means every game.
 */
export interface LicenseStore {
  readonly kind: 'postgres' | 'sqlite';
  init(): Promise<void>;
  getExpiry(discordUserId: string): Promise<number | null>;
  setExpiry(discordUserId: string, expiresAt: number): Promise<void>;
  /** True when this member has already been given their one free trial. */
  hasHadTrial(discordUserId: string): Promise<boolean>;
  /** Set the subscription end and mark the free trial as used, in one step. */
  grantTrial(discordUserId: string, expiresAt: number): Promise<void>;
  /** True when this member has already been given a code for this number. */
  hasCode(discordUserId: string, challenge: number, game?: GameId): Promise<boolean>;
  /** How many different numbers this member has been given a code for since the given time. */
  countCodesSince(discordUserId: string, since: number, game?: GameId): Promise<number>;
  /** Records a code given to this member for this number (for DayZ unless another game is named). */
  recordCode(discordUserId: string, challenge: number, tier: number, game?: GameId): Promise<void>;
  /** This member's codes since the given time, oldest first: one per number. */
  listCodesSince(discordUserId: string, since: number, game?: GameId): Promise<CodeRecord[]>;
  /** Every member with a subscription record, soonest expiry first. */
  listSubscriptions(): Promise<SubscriptionRecord[]>;
  /** The most recently issued codes, newest first. */
  listRecentCodes(limit: number, game?: GameId): Promise<CodeRecord[]>;
  /** This member's subscription record, if they have one. */
  getSubscription(discordUserId: string): Promise<SubscriptionRecord | null>;
  /** This member's most recent code, if any. */
  latestCodeFor(discordUserId: string, game?: GameId): Promise<CodeRecord | null>;
  /** When the owner last reset this member's code usage (0: never). Codes before it no longer count toward the
   *  daily limit or the code-sharing alert; they stay in the records (Recent codes) and keep working. */
  codeUsageResetAt(discordUserId: string): Promise<number>;
  resetCodeUsage(discordUserId: string, at: number): Promise<void>;
  /** Records a server-boost reward as given now, unless this member had one less than `everyMs` ago. True when it
   *  was recorded (the caller then adds the days), false when the last one is too recent. One statement, so two
   *  boost events arriving together can never both claim it. */
  claimBoostReward(discordUserId: string, now: number, everyMs: number): Promise<boolean>;
  /** True when this reminder was already sent for this subscription end date. */
  hasReminder(discordUserId: string, kind: string, expiresAt: number): Promise<boolean>;
  recordReminder(discordUserId: string, kind: string, expiresAt: number): Promise<void>;
}

export interface SubscriptionRecord {
  discordUserId: string;
  expiresAt: number;
  trialGrantedAt: number | null;
}

export interface CodeRecord {
  discordUserId: string;
  challenge: number;
  tier: number;
  createdAt: number;
  game: GameId;
}

interface StoredCode extends CodeRecord {
  id: string;
}

interface ReminderRecord {
  discordUserId: string;
  kind: string;
  expiresAt: number;
  sentAt: number;
}

interface ResetRecord {
  discordUserId: string;
  resetAt: number;
}

interface BoostRecord {
  discordUserId: string;
  lastRewardAt: number;
  rewards: number;
}

const MEMBER = { column: 'discord_user_id', type: 'text' } as const;

// The tables as earlier versions of the bot made them in Postgres; ensure() adds only what is missing.
export const SUBSCRIPTIONS: TableSpec<SubscriptionRecord> = {
  table: 'license_subscriptions',
  columns: {
    discordUserId: MEMBER,
    expiresAt: { column: 'expires_at', type: 'bigint' },
    trialGrantedAt: { column: 'trial_granted_at', type: 'bigint', nullable: true },
  },
  primaryKey: ['discordUserId'],
};

export const CODES: TableSpec<StoredCode> = {
  table: 'license_codes',
  columns: {
    id: { column: 'id', type: 'text' },
    discordUserId: MEMBER,
    challenge: { column: 'challenge', type: 'integer' },
    tier: { column: 'tier', type: 'integer' },
    createdAt: { column: 'created_at', type: 'bigint' },
    // Added when the bot learned other games: every code already there was a DayZ code.
    game: { column: 'game', type: 'text', default: DEFAULT_GAME_ID },
  },
  primaryKey: ['id'],
  indexes: [{ name: 'license_codes_member', fields: ['discordUserId', 'createdAt'] }],
};

// One row per reminder sent, keyed to the end date it was about, so adding days starts a fresh set.
export const REMINDERS: TableSpec<ReminderRecord> = {
  table: 'license_reminders',
  columns: {
    discordUserId: MEMBER,
    kind: { column: 'kind', type: 'text' },
    expiresAt: { column: 'expires_at', type: 'bigint' },
    sentAt: { column: 'sent_at', type: 'bigint' },
  },
  primaryKey: ['discordUserId', 'kind', 'expiresAt'],
};

// One row per member whose code usage the owner reset: the time of the last reset.
export const RESETS: TableSpec<ResetRecord> = {
  table: 'license_code_resets',
  columns: { discordUserId: MEMBER, resetAt: { column: 'reset_at', type: 'bigint' } },
  primaryKey: ['discordUserId'],
};

// One row per member who has had a server-boost reward: when the last one was given, and how many.
export const BOOSTS: TableSpec<BoostRecord> = {
  table: 'license_boost_rewards',
  columns: {
    discordUserId: MEMBER,
    lastRewardAt: { column: 'last_reward_at', type: 'bigint' },
    rewards: { column: 'rewards', type: 'integer' },
  },
  primaryKey: ['discordUserId'],
};

function withoutId({ id: _id, ...code }: StoredCode): CodeRecord {
  return code;
}

export class LicenseRecords implements LicenseStore {
  readonly subscriptions: Repository<SubscriptionRecord>;
  readonly codes: Repository<StoredCode>;
  readonly reminders: Repository<ReminderRecord>;
  readonly resets: Repository<ResetRecord>;
  readonly boosts: Repository<BoostRecord>;

  constructor(private readonly connection: Connection = sharedConnection()) {
    this.subscriptions = new Repository(connection, SUBSCRIPTIONS);
    this.codes = new Repository(connection, CODES);
    this.reminders = new Repository(connection, REMINDERS);
    this.resets = new Repository(connection, RESETS);
    this.boosts = new Repository(connection, BOOSTS);
  }

  get kind(): 'postgres' | 'sqlite' {
    return this.connection.kind;
  }

  async init(): Promise<void> {
    for (const repository of [this.subscriptions, this.codes, this.reminders, this.resets, this.boosts]) await repository.ensure();
  }

  async getExpiry(discordUserId: string): Promise<number | null> {
    return (await this.subscriptions.first({ discordUserId }))?.expiresAt ?? null;
  }

  async setExpiry(discordUserId: string, expiresAt: number): Promise<void> {
    await this.subscriptions.upsert({ discordUserId, expiresAt });
  }

  async hasHadTrial(discordUserId: string): Promise<boolean> {
    return ((await this.subscriptions.first({ discordUserId }))?.trialGrantedAt ?? null) !== null;
  }

  async grantTrial(discordUserId: string, expiresAt: number): Promise<void> {
    // The first trial's date is kept: a member gets one trial, ever.
    await this.subscriptions.upsert({ discordUserId, expiresAt, trialGrantedAt: Date.now() }, { keep: ['trialGrantedAt'] });
  }

  async hasCode(discordUserId: string, challenge: number, game?: GameId): Promise<boolean> {
    return this.codes.exists({ discordUserId, challenge, game });
  }

  async countCodesSince(discordUserId: string, since: number, game?: GameId): Promise<number> {
    return this.codes.count({ discordUserId, createdAt: { gte: since }, game });
  }

  async recordCode(discordUserId: string, challenge: number, tier: number, game: GameId = DEFAULT_GAME_ID): Promise<void> {
    await this.codes.insert({ id: randomUUID(), discordUserId, challenge, tier, createdAt: Date.now(), game });
  }

  async listCodesSince(discordUserId: string, since: number, game?: GameId): Promise<CodeRecord[]> {
    return (await this.codes.list({ discordUserId, createdAt: { gte: since }, game }, { orderBy: 'createdAt' })).map(withoutId);
  }

  async listSubscriptions(): Promise<SubscriptionRecord[]> {
    return this.subscriptions.list({}, { orderBy: 'expiresAt' });
  }

  async listRecentCodes(limit: number, game?: GameId): Promise<CodeRecord[]> {
    return (await this.codes.list({ game }, { orderBy: 'createdAt', descending: true, limit })).map(withoutId);
  }

  async getSubscription(discordUserId: string): Promise<SubscriptionRecord | null> {
    return this.subscriptions.first({ discordUserId });
  }

  async latestCodeFor(discordUserId: string, game?: GameId): Promise<CodeRecord | null> {
    const latest = await this.codes.first({ discordUserId, game }, { orderBy: 'createdAt', descending: true });
    return latest ? withoutId(latest) : null;
  }

  async codeUsageResetAt(discordUserId: string): Promise<number> {
    return (await this.resets.first({ discordUserId }))?.resetAt ?? 0;
  }

  async resetCodeUsage(discordUserId: string, at: number): Promise<void> {
    await this.resets.upsert({ discordUserId, resetAt: at });
  }

  async claimBoostReward(discordUserId: string, now: number, everyMs: number): Promise<boolean> {
    // Not plain CRUD: the update happens only when the last reward is old enough, decided inside the one statement.
    const { table } = this.boosts;
    const member = this.boosts.column('discordUserId');
    const last = this.boosts.column('lastRewardAt');
    const rewards = this.boosts.column('rewards');
    const claimed = await this.connection.db
      .insertInto(table)
      .values(this.boosts.toRow({ discordUserId, lastRewardAt: now, rewards: 1 }))
      .onConflict((conflict) =>
        conflict
          .column(member)
          .doUpdateSet({ [last]: sql.ref(`excluded.${last}`), [rewards]: sql`${sql.ref(`${table}.${rewards}`)} + 1` })
          .where(sql.ref(`${table}.${last}`), '<=', now - everyMs),
      )
      .returning(member)
      .executeTakeFirst();
    return claimed !== undefined;
  }

  async hasReminder(discordUserId: string, kind: string, expiresAt: number): Promise<boolean> {
    return this.reminders.exists({ discordUserId, kind, expiresAt });
  }

  async recordReminder(discordUserId: string, kind: string, expiresAt: number): Promise<void> {
    await this.reminders.insertIfAbsent({ discordUserId, kind, expiresAt, sentAt: Date.now() });
  }
}

export function createLicenseStore(): LicenseStore {
  return new LicenseRecords();
}
