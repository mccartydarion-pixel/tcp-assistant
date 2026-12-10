import { afterAll, describe, expect, it, vi } from 'vitest';
import type { Connection } from '../src/database/connection.js';
import { memoryConnection, postgresConnection } from './helpers/databases.js';

// /tcp records (2026-12-10): the owner's view of what the bot has stored, through the shared records layer, on
// SQLite and on a real Postgres (PGlite) where it is installed.
process.env.DISCORD_TOKEN ??= 'test-token';
process.env.DISCORD_CLIENT_ID ??= 'test-client';
process.env.DISCORD_GUILD_ID ??= 'test-guild';
process.env.OWNER_USER_ID ??= 'owner-1';
const { useMemoryStateForTests, StateRecords } = await import('../src/database/stateStore.js');
const { RecordsView, handleRecordsCommand } = await import('../src/owner/records.js');
const { LicenseRecords } = await import('../src/license/licenseStore.js');
const { PremiumRecords } = await import('../src/premium/premiumStore.js');
const { PaymentRecords } = await import('../src/payments/paymentStore.js');
const { TicketRecords } = await import('../src/tickets/ticketStore.js');
const { ReviewRecords } = await import('../src/reviews/reviewStore.js');
const { AnnouncementRecords } = await import('../src/announcements/announcementStore.js');
const { env } = await import('../src/config/env.js');

// The paid resets live in bot_state through the shared helpers: keep them in memory, never in a file.
useMemoryStateForTests();

const DAY = 24 * 60 * 60 * 1000;
const MEMBER = '111';
const OTHER = '222';

const postgres = await postgresConnection();
afterAll(async () => postgres?.close());

const BACKENDS: { name: string; skip: boolean; fresh(): Promise<Connection> }[] = [
  { name: 'SQLite', skip: false, fresh: async () => memoryConnection() },
  {
    name: 'Postgres',
    skip: postgres === null,
    async fresh() {
      await postgres!.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
      return postgres!.connection;
    },
  },
];

/** Every store's tables, made as the bot makes them at start-up. */
async function stores(connection: Connection) {
  const all = {
    licenses: new LicenseRecords(connection),
    premium: new PremiumRecords(connection),
    payments: new PaymentRecords(connection),
    tickets: new TicketRecords(connection),
    reviews: new ReviewRecords(connection),
    announcements: new AnnouncementRecords(connection),
    state: new StateRecords(connection),
  };
  for (const store of Object.values(all)) await store.init();
  return all;
}

/** A member with a little of everything, and another with nothing but an ended subscription and a reset. */
async function seed(connection: Connection, now: number) {
  const s = await stores(connection);
  await s.licenses.setExpiry(MEMBER, now + 10 * DAY);
  await s.licenses.grantTrial(OTHER, now - DAY);
  await s.licenses.resetCodeUsage(OTHER, now - 1000);
  await s.licenses.recordCode(MEMBER, 54256, 5, 'dayz');
  await s.licenses.recordCode(MEMBER, 11111, 4, 'bf6');
  await s.licenses.recordReminder(MEMBER, '3d', now + 10 * DAY);
  await s.licenses.claimBoostReward(MEMBER, now, 30 * DAY);
  await s.premium.save({ fileName: 'T.C.P_Premium.gpc', content: Buffer.alloc(2048, 1), sha256: 'current', uploadedAt: now - DAY, uploadedBy: 'owner-1' });
  await s.premium.claimMark(MEMBER, 'current', { name: 'zAlpha', value: 7 });
  await s.premium.claimMark(MEMBER, 'older', { name: 'zBeta', value: 9 });
  await s.payments.save({
    discordUserId: MEMBER,
    customerId: 'cus_test',
    subscriptionId: 'sub_test',
    status: 'active',
    cancelAtPeriodEnd: false,
    currentPeriodEnd: Math.floor((now + 20 * DAY) / 1000),
    updatedAt: now,
  });
  await s.payments.claimEvent('evt_1', now);
  const ticket = await s.tickets.create(MEMBER, 'support', now - DAY);
  await s.tickets.close(ticket, 'staff', now);
  await s.tickets.rate(ticket, 4);
  await s.tickets.create(OTHER, 'billing', now);
  await s.reviews.save({ discordUserId: MEMBER, stars: 5, headline: 'Dialed in', text: 'Great', messageId: null, createdAt: now - DAY, updatedAt: now });
  await s.announcements.claim('posted-one', now);
  await s.announcements.markPosted('posted-one', 'm1', now);
  await s.announcements.claim('stuck-one', now);
  await s.state.set('some.key', '1');
}

const value = (lines: { name: string; value: string }[], start: string) => lines.find((line) => line.name.includes(start))?.value ?? '';

for (const backend of BACKENDS) {
  describe.skipIf(backend.skip)(`/tcp records on ${backend.name}`, () => {
    it('says so, line by line, when a table is not made yet', async () => {
      const view = new RecordsView(await backend.fresh());
      const overview = await view.overview();
      expect(overview).toHaveLength(13);
      for (const line of overview) expect(line.value).toMatch(/Could not read it/);
      const member = await view.member(MEMBER);
      expect(member.map((line) => line.value).every((text) => /Could not read it/.test(text))).toBe(true);
    });

    it('shows empty tables as empty', async () => {
      const connection = await backend.fresh();
      await stores(connection);
      const overview = await new RecordsView(connection).overview();
      expect(value(overview, 'Premium members')).toBe('None yet.');
      expect(value(overview, 'Premium files')).toBe('None uploaded yet.');
      expect(overview.every((line) => !/Could not read/.test(line.value))).toBe(true);
      const member = await new RecordsView(connection).member(MEMBER);
      expect(value(member, 'Premium')).toBe('No record: never given days.');
      expect(value(member, 'Payments')).toBe('No Stripe record.');
      expect(value(member, 'Tickets')).toBe('None.');
    });

    it('counts every table and names its last change', async () => {
      const connection = await backend.fresh();
      const now = Date.now();
      await seed(connection, now);
      const overview = await new RecordsView(connection).overview(now);
      expect(value(overview, 'Premium members')).toBe('2 members · 1 active now · 1 free trials used');
      expect(value(overview, 'License codes')).toMatch(/^2 codes · last 24 hours: DayZ 1, Battlefield 6 1 · last made <t:\d+:R>$/);
      expect(value(overview, 'Code usage resets')).toMatch(/^1 member · last <t:\d+:R>$/);
      expect(value(overview, 'Expiry reminders')).toMatch(/^1 reminder sent/);
      expect(value(overview, 'Boost rewards')).toMatch(/^1 member · 1 reward · last/);
      expect(value(overview, 'Premium files')).toMatch(/^\*\*DayZ\*\*: `T\.C\.P_Premium\.gpc` \(2 KB\), uploaded <t:\d+:R>$/);
      expect(value(overview, 'Personal Premium copies')).toMatch(/^2 copies sent/);
      expect(value(overview, 'Stripe subscriptions')).toMatch(/^1 member · active 1 · last change/);
      expect(value(overview, 'Stripe events')).toMatch(/^1 event · last/);
      expect(value(overview, 'Tickets')).toMatch(/^2 tickets · 1 open · last opened/);
      expect(value(overview, 'Reviews')).toMatch(/^1 review · average 5\.0★/);
      expect(value(overview, 'Announcements')).toMatch(/^1 posted · 1 stuck sending/);
      expect(value(overview, 'Bot settings')).toMatch(/^1 entry · last change/);
      // The last change is read with max(), the newest record's time.
      expect(value(overview, 'Bot settings')).not.toContain('never');
    });

    it("shows one member's records from every table", async () => {
      const connection = await backend.fresh();
      const now = Date.now();
      await seed(connection, now);
      const member = await new RecordsView(connection).member(MEMBER, now);
      expect(value(member, 'Premium')).toMatch(/^Active until <t:\d+:D> \(10 days left\) · free trial not used$/);
      const codes = value(member, 'License codes');
      expect(codes).toContain(`**DayZ**: 1 of ${env.LICENSE_MAX_CODES} today · 1 in all · last for number 54256 (tier 5)`);
      expect(codes).toContain('**Battlefield 6**: 1 of');
      expect(value(member, 'Code usage resets')).toBe('Owner never reset it');
      expect(value(member, 'Boost rewards')).toMatch(/^1 reward · last/);
      expect(value(member, 'Expiry reminders')).toMatch(/^1 reminder sent · last: 3d/);
      expect(value(member, 'Payments')).toMatch(/^Stripe: \*\*active\*\* · renews <t:\d+:D> · customer `cus_test` · updated/);
      expect(value(member, 'Premium downloads')).toMatch(/^2 personal copies: (DayZ \(the current file\)|an earlier upload) <t:\d+:R> · (DayZ \(the current file\)|an earlier upload)/);
      expect(value(member, 'Premium downloads')).toContain('DayZ (the current file)');
      expect(value(member, 'Tickets')).toMatch(/^1 ticket\n#\d+ support · closed <t:\d+:R> · rated 4★$/);
      expect(value(member, 'Review')).toMatch(/^★★★★★ "Dialed in" · posted <t:\d+:D>, edited <t:\d+:R>$/);

      const other = await new RecordsView(connection).member(OTHER, now);
      expect(value(other, 'Premium')).toMatch(/^Ended <t:\d+:D> · free trial used <t:\d+:D>$/);
      expect(value(other, 'Code usage resets')).toMatch(/^Owner reset <t:\d+:R>$/);
      expect(value(other, 'Tickets')).toMatch(/^1 ticket\n#\d+ billing · open since/);
    });
  });
}

describe('/tcp records command', () => {
  function interaction(userId: string, member: { id: string; username: string } | null = null) {
    return {
      user: { id: userId },
      options: { getUser: () => member },
      reply: vi.fn(async () => undefined),
      deferReply: vi.fn(async () => undefined),
      editReply: vi.fn(async () => undefined),
    };
  }

  it('is the owner only', async () => {
    const asked = interaction('someone-else');
    await handleRecordsCommand(asked as never, new RecordsView(memoryConnection()));
    expect(asked.reply).toHaveBeenCalledOnce();
    expect(JSON.stringify(asked.reply.mock.calls[0])).toContain('Only the owner');
    expect(asked.deferReply).not.toHaveBeenCalled();
  });

  it('answers the owner privately, per table or for a member', async () => {
    const connection = memoryConnection();
    await seed(connection, Date.now());
    const all = interaction(env.OWNER_USER_ID!);
    await handleRecordsCommand(all as never, new RecordsView(connection));
    expect(all.deferReply).toHaveBeenCalledWith({ ephemeral: true });
    expect(JSON.stringify(all.editReply.mock.calls[0])).toContain('Every table the bot keeps');

    const one = interaction(env.OWNER_USER_ID!, { id: MEMBER, username: 'tester' });
    await handleRecordsCommand(one as never, new RecordsView(connection));
    const reply = JSON.stringify(one.editReply.mock.calls[0]);
    expect(reply).toContain('Records: tester');
    expect(reply).toContain('cus_test');
  });
});
