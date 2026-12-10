import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { Connection } from '../src/database/connection.js';
import { sqliteConnection } from '../src/database/connection.js';
import { memorySqlite, postgresConnection, sqliteExec } from './helpers/databases.js';

// These modules read the bot's environment when they load, so give them the values they need first.
process.env.DISCORD_TOKEN ??= 'test-token';
process.env.DISCORD_CLIENT_ID ??= 'test-client';
process.env.DISCORD_GUILD_ID ??= 'test-guild';
const { Repository } = await import('../src/database/repository.js');
const { LicenseRecords } = await import('../src/license/licenseStore.js');
const { PremiumRecords } = await import('../src/premium/premiumStore.js');
const { PaymentRecords } = await import('../src/payments/paymentStore.js');

interface Backend {
  connection: Connection;
  exec(text: string): Promise<unknown>;
}

const postgres = await postgresConnection();
afterAll(async () => postgres?.close());

/** Each backend gives a fresh, empty database per test. */
const BACKENDS: { name: 'SQLite' | 'Postgres'; skip: boolean; fresh(): Promise<Backend> }[] = [
  {
    name: 'SQLite',
    skip: false,
    async fresh() {
      const database = memorySqlite();
      return { connection: sqliteConnection(database), exec: async (text) => sqliteExec(database, text) };
    },
  },
  {
    // A real Postgres (PGlite) where it is installed: the bot's records live in Postgres on Railway. Skipped
    // where it is not (npm i --no-save @electric-sql/pglite to run it).
    name: 'Postgres',
    skip: postgres === null,
    async fresh() {
      await postgres!.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
      return { connection: postgres!.connection, exec: postgres!.exec };
    },
  },
];

/** The tables exactly as the bot made them in Postgres before the records moved to the shared layer. */
function earlierTables(name: 'SQLite' | 'Postgres'): string {
  const bytes = name === 'Postgres' ? 'BYTEA' : 'BLOB';
  return `
    CREATE TABLE license_subscriptions (discord_user_id TEXT PRIMARY KEY, expires_at BIGINT NOT NULL, trial_granted_at BIGINT);
    CREATE TABLE license_codes (id TEXT PRIMARY KEY, discord_user_id TEXT NOT NULL, challenge INTEGER NOT NULL, tier INTEGER NOT NULL, created_at BIGINT NOT NULL);
    CREATE TABLE license_reminders (discord_user_id TEXT NOT NULL, kind TEXT NOT NULL, expires_at BIGINT NOT NULL, sent_at BIGINT NOT NULL, PRIMARY KEY (discord_user_id, kind, expires_at));
    CREATE TABLE license_code_resets (discord_user_id TEXT PRIMARY KEY, reset_at BIGINT NOT NULL);
    CREATE TABLE license_boost_rewards (discord_user_id TEXT PRIMARY KEY, last_reward_at BIGINT NOT NULL, rewards INTEGER NOT NULL);
    CREATE TABLE premium_files (key TEXT PRIMARY KEY, file_name TEXT NOT NULL, content ${bytes} NOT NULL, sha256 TEXT NOT NULL, uploaded_at BIGINT NOT NULL, uploaded_by TEXT NOT NULL);
    CREATE TABLE premium_marks (discord_user_id TEXT NOT NULL, file_sha TEXT NOT NULL, mark_name TEXT NOT NULL, mark_value INTEGER NOT NULL, created_at BIGINT NOT NULL, PRIMARY KEY (discord_user_id, file_sha), UNIQUE (mark_name, mark_value));
    CREATE TABLE stripe_subscriptions (discord_user_id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, subscription_id TEXT, status TEXT NOT NULL, cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE, current_period_end BIGINT, updated_at BIGINT NOT NULL);
    CREATE INDEX stripe_subscriptions_customer ON stripe_subscriptions (customer_id);
    CREATE TABLE stripe_events (event_id TEXT PRIMARY KEY, received_at BIGINT NOT NULL);
    INSERT INTO license_subscriptions VALUES ('u1', 2000000000000, 1700000000000);
    INSERT INTO license_codes VALUES ('c1', 'u1', 54256, 5, 1700000000000);
    INSERT INTO license_boost_rewards VALUES ('u1', 1700000000000, 1);
    INSERT INTO premium_files VALUES ('release', 'T.C.P Premium.gpc', ${name === 'Postgres' ? "decode('54435021', 'hex')" : "X'54435021'"}, 'abc', 1700000000000, 'owner');
    INSERT INTO premium_marks VALUES ('u1', 'abc', 'zA', 7, 1700000000000);
    INSERT INTO stripe_subscriptions VALUES ('u2', 'cus_2', 'sub_2', 'active', TRUE, NULL, 1700000000000);
    INSERT INTO stripe_events VALUES ('evt_1', 1700000000000);
  `;
}

let clock = 1_800_000_000_000;
function at(time: number): void {
  clock = time;
}

afterEach(() => vi.restoreAllMocks());

for (const backend of BACKENDS) {
  describe.skipIf(backend.skip)(`records on ${backend.name}`, () => {
    async function fresh(): Promise<Backend> {
      vi.spyOn(Date, 'now').mockImplementation(() => clock);
      return backend.fresh();
    }

    it('keeps everything an earlier version stored, and its codes become DayZ codes', async () => {
      const { connection, exec } = await fresh();
      await exec(earlierTables(backend.name));
      const license = new LicenseRecords(connection);
      const premium = new PremiumRecords(connection);
      const payments = new PaymentRecords(connection);
      for (const store of [license, premium, payments]) {
        await store.init();
        await store.init(); // a second start changes nothing
      }

      expect(await license.getSubscription('u1')).toEqual({ discordUserId: 'u1', expiresAt: 2_000_000_000_000, trialGrantedAt: 1_700_000_000_000 });
      expect(await license.listCodesSince('u1', 0)).toEqual([{ discordUserId: 'u1', challenge: 54256, tier: 5, createdAt: 1_700_000_000_000, game: 'dayz' }]);
      expect(await license.listCodesSince('u1', 0, 'dayz')).toHaveLength(1);
      expect(await license.listCodesSince('u1', 0, 'bf6')).toEqual([]);
      expect(await license.claimBoostReward('u1', 1_700_000_000_500, 1000)).toBe(false);

      const file = await premium.get();
      expect(file).toMatchObject({ fileName: 'T.C.P Premium.gpc', sha256: 'abc', uploadedAt: 1_700_000_000_000, uploadedBy: 'owner' });
      expect(Buffer.isBuffer(file!.content) && file!.content.toString()).toBe('TCP!');
      expect(await premium.get('dayz')).toEqual(file);
      expect(await premium.get('bf6')).toBeNull();
      expect(await premium.getMark('u1', 'abc')).toEqual({ name: 'zA', value: 7 });

      expect(await payments.getByUser('u2')).toEqual({
        discordUserId: 'u2',
        customerId: 'cus_2',
        subscriptionId: 'sub_2',
        status: 'active',
        cancelAtPeriodEnd: true,
        currentPeriodEnd: null,
        updatedAt: 1_700_000_000_000,
      });
      expect(await payments.claimEvent('evt_1', 1)).toBe(false);
    });

    it('licenses: subscriptions, one trial, codes per game', async () => {
      const { connection } = await fresh();
      const license = new LicenseRecords(connection);
      await license.init();

      expect(await license.getExpiry('u1')).toBeNull();
      await license.setExpiry('u1', 100);
      await license.setExpiry('u1', 200);
      expect(await license.getExpiry('u1')).toBe(200);
      expect(await license.hasHadTrial('u1')).toBe(false);

      at(1_000);
      await license.grantTrial('u2', 500);
      at(2_000);
      await license.grantTrial('u2', 900);
      expect(await license.getSubscription('u2')).toEqual({ discordUserId: 'u2', expiresAt: 900, trialGrantedAt: 1_000 });
      expect(await license.hasHadTrial('u2')).toBe(true);
      // Adding days keeps the trial mark.
      await license.setExpiry('u2', 5_000);
      expect(await license.getSubscription('u2')).toEqual({ discordUserId: 'u2', expiresAt: 5_000, trialGrantedAt: 1_000 });
      expect((await license.listSubscriptions()).map((row) => row.discordUserId)).toEqual(['u1', 'u2']);

      at(10_000);
      await license.recordCode('u1', 11111, 5);
      at(20_000);
      await license.recordCode('u1', 22222, 4, 'bf6');
      at(30_000);
      await license.recordCode('u3', 33333, 3, 'gta5');

      expect(await license.hasCode('u1', 11111)).toBe(true);
      expect(await license.hasCode('u1', 11111, 'dayz')).toBe(true);
      expect(await license.hasCode('u1', 11111, 'bf6')).toBe(false);
      expect(await license.hasCode('u1', 22222, 'bf6')).toBe(true);
      expect(await license.countCodesSince('u1', 0)).toBe(2);
      expect(await license.countCodesSince('u1', 15_000)).toBe(1);
      expect(await license.countCodesSince('u1', 0, 'dayz')).toBe(1);
      expect((await license.listCodesSince('u1', 0)).map((code) => [code.challenge, code.game])).toEqual([
        [11111, 'dayz'],
        [22222, 'bf6'],
      ]);
      expect(await license.latestCodeFor('u1')).toEqual({ discordUserId: 'u1', challenge: 22222, tier: 4, createdAt: 20_000, game: 'bf6' });
      expect((await license.latestCodeFor('u1', 'dayz'))?.challenge).toBe(11111);
      expect(await license.latestCodeFor('u9')).toBeNull();
      expect((await license.listRecentCodes(2)).map((code) => code.challenge)).toEqual([33333, 22222]);
      expect((await license.listRecentCodes(10, 'dayz')).map((code) => code.challenge)).toEqual([11111]);

      expect(await license.codeUsageResetAt('u1')).toBe(0);
      await license.resetCodeUsage('u1', 15_000);
      await license.resetCodeUsage('u1', 25_000);
      expect(await license.codeUsageResetAt('u1')).toBe(25_000);

      expect(await license.hasReminder('u1', 'week', 200)).toBe(false);
      await license.recordReminder('u1', 'week', 200);
      await license.recordReminder('u1', 'week', 200);
      expect(await license.hasReminder('u1', 'week', 200)).toBe(true);
      expect(await license.hasReminder('u1', 'week', 300)).toBe(false);
    });

    it('licenses: a boost reward once per window, even when two arrive together', async () => {
      const { connection } = await fresh();
      const license = new LicenseRecords(connection);
      await license.init();
      const both = await Promise.all([license.claimBoostReward('u1', 1_000, 500), license.claimBoostReward('u1', 1_000, 500)]);
      expect(both.filter(Boolean)).toHaveLength(1);
      expect(await license.claimBoostReward('u1', 1_400, 500)).toBe(false);
      expect(await license.claimBoostReward('u1', 1_500, 500)).toBe(true);
      expect(await license.boosts.first({ discordUserId: 'u1' })).toEqual({ discordUserId: 'u1', lastRewardAt: 1_500, rewards: 2 });
    });

    it('Premium files: one per game, marks never shared', async () => {
      const { connection } = await fresh();
      const premium = new PremiumRecords(connection);
      await premium.init();
      const dayz = { fileName: 'T.C.P Premium.gpc', content: Buffer.from([0, 1, 2, 255]), sha256: 'd1', uploadedAt: 1, uploadedBy: 'owner' };
      const bf6 = { fileName: 'T.C.P BF6.gpc', content: Buffer.from('bf6'), sha256: 'b1', uploadedAt: 2, uploadedBy: 'owner' };
      await premium.save(dayz);
      await premium.save(bf6, 'bf6');
      expect(await premium.get()).toEqual(dayz);
      expect(await premium.get('bf6')).toEqual(bf6);
      await premium.save({ ...dayz, sha256: 'd2', uploadedAt: 3 }, 'dayz');
      expect((await premium.get())?.sha256).toBe('d2');
      expect((await premium.files.list()).map((row) => row.key).sort()).toEqual(['release', 'release:bf6']);

      expect(await premium.claimMark('u1', 'd2', { name: 'zA', value: 1 })).toEqual({ name: 'zA', value: 1 });
      expect(await premium.claimMark('u1', 'd2', { name: 'zB', value: 2 })).toEqual({ name: 'zA', value: 1 });
      expect(await premium.claimMark('u2', 'd2', { name: 'zA', value: 1 })).toBeNull();
      expect(await premium.claimMark('u2', 'd2', { name: 'zA', value: 2 })).toEqual({ name: 'zA', value: 2 });
      expect((await premium.listMarks()).length).toBe(2);
    });

    it('payments: subscriptions and Stripe events', async () => {
      const { connection } = await fresh();
      const payments = new PaymentRecords(connection);
      await payments.init();
      const record = {
        discordUserId: 'u1',
        customerId: 'cus_1',
        subscriptionId: 'sub_1',
        status: 'active',
        cancelAtPeriodEnd: false,
        currentPeriodEnd: 1_800_000_000,
        updatedAt: 10,
      };
      await payments.save(record);
      expect(await payments.getByUser('u1')).toEqual(record);
      await payments.save({ ...record, cancelAtPeriodEnd: true, subscriptionId: null, currentPeriodEnd: null, updatedAt: 20 });
      expect(await payments.getByUser('u1')).toEqual({ ...record, cancelAtPeriodEnd: true, subscriptionId: null, currentPeriodEnd: null, updatedAt: 20 });
      await payments.save({ ...record, discordUserId: 'u2', updatedAt: 30 });
      expect((await payments.getByCustomer('cus_1'))?.discordUserId).toBe('u2');
      expect(await payments.getByCustomer('cus_9')).toBeNull();

      expect(await payments.claimEvent('evt_a', 1)).toBe(true);
      expect(await payments.claimEvent('evt_a', 2)).toBe(false);
      await payments.releaseEvent('evt_a');
      expect(await payments.claimEvent('evt_a', 3)).toBe(true);
    });

    it('the generic repository: ranges, updates, deletes and added columns', async () => {
      const { connection, exec } = await fresh();
      interface Item {
        id: string;
        size: number;
        note: string | null;
        flag: boolean;
      }
      const spec = {
        table: 'items',
        columns: {
          id: { column: 'id', type: 'text' },
          size: { column: 'size', type: 'bigint' },
          note: { column: 'note', type: 'text', nullable: true },
          flag: { column: 'flag', type: 'boolean', default: false },
        },
        primaryKey: ['id'],
      } as const;
      await exec('CREATE TABLE items (id TEXT PRIMARY KEY, size BIGINT NOT NULL)');
      await exec("INSERT INTO items (id, size) VALUES ('old', 5)");
      const items = new Repository<Item>(connection, spec);
      await items.ensure();
      expect(await items.first({ id: 'old' })).toEqual({ id: 'old', size: 5, note: null, flag: false });

      await items.insert({ id: 'a', size: 1, note: 'x', flag: true });
      await items.insert({ id: 'b', size: 9, note: null, flag: false });
      expect((await items.list({ size: { gt: 1, lte: 9 } }, { orderBy: 'size' })).map((item) => item.id)).toEqual(['old', 'b']);
      expect((await items.list({ size: { lt: 5 } })).map((item) => item.id)).toEqual(['a']);
      expect((await items.list({ note: null }, { orderBy: 'id' })).map((item) => item.id)).toEqual(['b', 'old']);
      expect((await items.list({ flag: true })).map((item) => item.id)).toEqual(['a']);
      expect(await items.count()).toBe(3);
      expect(await items.count({ flag: false })).toBe(2);

      expect(await items.update({ id: 'b' }, { note: 'y', flag: true })).toBe(1);
      expect(await items.first({ id: 'b' })).toEqual({ id: 'b', size: 9, note: 'y', flag: true });
      expect(await items.insertIfAbsent({ id: 'b', size: 0, note: null, flag: false })).toBe(false);
      expect(await items.insertIfAbsent({ id: 'c', size: 0, note: null, flag: false })).toBe(true);

      await expect(items.delete({})).rejects.toThrow(/Refusing/);
      await expect(items.update({}, { size: 1 })).rejects.toThrow(/Refusing/);
      expect(await items.delete({ size: { gte: 9 } })).toBe(1);
      expect(await items.exists({ id: 'b' })).toBe(false);

      const strict = new Repository<{ id: string; must: number }>(connection, {
        table: 'items',
        columns: { id: { column: 'id', type: 'text' }, must: { column: 'must', type: 'integer' } },
        primaryKey: ['id'],
      });
      await expect(strict.ensure()).rejects.toThrow(/needs a default/);
    });
  });
}
