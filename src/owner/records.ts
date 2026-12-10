import type { ChatInputCommandInteraction } from 'discord.js';
import { env } from '../config/env.js';
import { notice, tcpEmbed } from '../bot/embeds.js';
import type { Connection, DatabaseKind } from '../database/connection.js';
import { connection as sharedConnection } from '../database/database.js';
import { Repository } from '../database/repository.js';
import { STATE } from '../database/stateStore.js';
import { ANNOUNCEMENTS } from '../announcements/announcementStore.js';
import { GAMES } from '../games/registry.js';
import { BOOSTS, CODES, LicenseRecords, REMINDERS, RESETS, SUBSCRIPTIONS } from '../license/licenseStore.js';
import { dailySince, paidResetsOf } from '../license/licensePanel.js';
import { STRIPE_EVENTS, STRIPE_SUBSCRIPTIONS } from '../payments/paymentStore.js';
import { FILES, MARKS } from '../premium/premiumStore.js';
import { REVIEWS } from '../reviews/reviewStore.js';
import { TICKETS } from '../tickets/ticketStore.js';
import { logger } from '../utils/logger.js';

// /tcp records: what the bot has stored, read straight from its tables through the shared records layer. With no
// member, one line per table (how many records, the last change); with a member, everything stored about them.
// Owner only, in a reply only the owner sees. It reads; changes go through the owner panel and the features.

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

export interface RecordLine {
  name: string;
  value: string;
}

const seconds = (ms: number) => Math.floor(ms / 1000);
/** "3 hours ago" in the reader's own time. */
const when = (ms: number | null) => (ms ? `<t:${seconds(ms)}:R>` : 'never');
/** A date in the reader's own time. */
const day = (ms: number) => `<t:${seconds(ms)}:D>`;
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const sizeOf = (bytes: number) => (bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} bytes`);
const UNREADABLE = 'Could not read it (the table may not be made yet).';

export class RecordsView {
  private readonly licenses: LicenseRecords;
  private readonly subscriptions;
  private readonly codes;
  private readonly reminders;
  private readonly resets;
  private readonly boosts;
  private readonly files;
  private readonly marks;
  private readonly stripe;
  private readonly events;
  private readonly tickets;
  private readonly reviews;
  private readonly announcements;
  private readonly state;

  constructor(private readonly connection: Connection = sharedConnection()) {
    this.licenses = new LicenseRecords(connection);
    this.subscriptions = new Repository(connection, SUBSCRIPTIONS);
    this.codes = new Repository(connection, CODES);
    this.reminders = new Repository(connection, REMINDERS);
    this.resets = new Repository(connection, RESETS);
    this.boosts = new Repository(connection, BOOSTS);
    this.files = new Repository(connection, FILES);
    this.marks = new Repository(connection, MARKS);
    this.stripe = new Repository(connection, STRIPE_SUBSCRIPTIONS);
    this.events = new Repository(connection, STRIPE_EVENTS);
    this.tickets = new Repository(connection, TICKETS);
    this.reviews = new Repository(connection, REVIEWS);
    this.announcements = new Repository(connection, ANNOUNCEMENTS);
    this.state = new Repository(connection, STATE);
  }

  get kind(): DatabaseKind {
    return this.connection.kind;
  }

  /** Each line read on its own: a table that cannot be read says so, and the others still show. */
  private async lines(entries: readonly (readonly [string, () => Promise<string>])[]): Promise<RecordLine[]> {
    return Promise.all(
      entries.map(async ([name, read]) => ({
        name,
        value: await read().catch((error) => {
          logger.warn({ err: error }, `[TCP Records] Could not read ${name}`);
          return UNREADABLE;
        }),
      })),
    );
  }

  /** The game each current Premium file is for, by its sha256. */
  private async currentFiles(): Promise<Map<string, string>> {
    const games = new Map<string, string>();
    for (const file of await this.files.list()) {
      games.set(file.sha256, GAMES.find((game) => game.premiumFileKey === file.key)?.name ?? file.key);
    }
    return games;
  }

  /** One line per table: how many records it holds and when it last changed. */
  async overview(now = Date.now()): Promise<RecordLine[]> {
    return this.lines([
      [
        `💎 Premium members · ${SUBSCRIPTIONS.table}`,
        async () => {
          const total = await this.subscriptions.count();
          if (!total) return 'None yet.';
          const active = await this.subscriptions.count({ expiresAt: { gt: now } });
          const noTrial = await this.subscriptions.count({ trialGrantedAt: null });
          return `${plural(total, 'member')} · ${active} active now · ${total - noTrial} free trials used`;
        },
      ],
      [
        `🔑 License codes · ${CODES.table}`,
        async () => {
          const total = await this.codes.count();
          if (!total) return 'None yet.';
          const today: string[] = [];
          for (const game of GAMES) {
            const count = await this.codes.count({ game: game.id, createdAt: { gte: now - DAY_MS } });
            if (count) today.push(`${game.name} ${count}`);
          }
          return `${plural(total, 'code')} · last 24 hours: ${today.join(', ') || 'none'} · last made ${when(await this.codes.max('createdAt'))}`;
        },
      ],
      [
        `🔄 Code usage resets (owner) · ${RESETS.table}`,
        async () => {
          const total = await this.resets.count();
          return total ? `${plural(total, 'member')} · last ${when(await this.resets.max('resetAt'))}` : 'None yet.';
        },
      ],
      [
        `⏰ Expiry reminders · ${REMINDERS.table}`,
        async () => {
          const total = await this.reminders.count();
          return total ? `${plural(total, 'reminder')} sent · last ${when(await this.reminders.max('sentAt'))}` : 'None yet.';
        },
      ],
      [
        `🚀 Boost rewards · ${BOOSTS.table}`,
        async () => {
          const rows = await this.boosts.list();
          if (!rows.length) return 'None yet.';
          const rewards = rows.reduce((sum, row) => sum + row.rewards, 0);
          return `${plural(rows.length, 'member')} · ${plural(rewards, 'reward')} · last ${when(await this.boosts.max('lastRewardAt'))}`;
        },
      ],
      [
        `📦 Premium files · ${FILES.table}`,
        async () => {
          const files = await this.files.list();
          if (!files.length) return 'None uploaded yet.';
          return files
            .map((file) => {
              const game = GAMES.find((candidate) => candidate.premiumFileKey === file.key)?.name ?? file.key;
              return `**${game}**: \`${file.fileName}\` (${sizeOf(file.content.length)}), uploaded ${when(file.uploadedAt)}`;
            })
            .join('\n');
        },
      ],
      [
        `🧾 Personal Premium copies · ${MARKS.table}`,
        async () => {
          const total = await this.marks.count();
          return total ? `${plural(total, 'copy', 'copies')} sent · last ${when(await this.marks.max('createdAt'))}` : 'None yet.';
        },
      ],
      [
        `💳 Stripe subscriptions · ${STRIPE_SUBSCRIPTIONS.table}`,
        async () => {
          const rows = await this.stripe.list();
          if (!rows.length) return 'None yet.';
          const statuses = new Map<string, number>();
          for (const row of rows) statuses.set(row.status, (statuses.get(row.status) ?? 0) + 1);
          const split = [...statuses.entries()].sort((a, b) => b[1] - a[1]).map(([status, count]) => `${status} ${count}`);
          return `${plural(rows.length, 'member')} · ${split.join(', ')} · last change ${when(await this.stripe.max('updatedAt'))}`;
        },
      ],
      [
        `📨 Stripe events handled · ${STRIPE_EVENTS.table}`,
        async () => {
          const total = await this.events.count();
          return total ? `${plural(total, 'event')} · last ${when(await this.events.max('receivedAt'))}` : 'None yet.';
        },
      ],
      [
        `🎫 Tickets · ${TICKETS.table}`,
        async () => {
          const total = await this.tickets.count();
          if (!total) return 'None yet.';
          const open = await this.tickets.count({ status: 'open' });
          return `${plural(total, 'ticket')} · ${open} open · last opened ${when(await this.tickets.max('createdAt'))}`;
        },
      ],
      [
        `⭐ Reviews · ${REVIEWS.table}`,
        async () => {
          const rows = await this.reviews.list();
          if (!rows.length) return 'None yet.';
          const average = rows.reduce((sum, row) => sum + row.stars, 0) / rows.length;
          return `${plural(rows.length, 'review')} · average ${average.toFixed(1)}★ · last ${when(await this.reviews.max('updatedAt'))}`;
        },
      ],
      [
        `📣 Announcements · ${ANNOUNCEMENTS.table}`,
        async () => {
          const total = await this.announcements.count();
          if (!total) return 'None yet.';
          const sending = await this.announcements.count({ status: 'sending' });
          const stuck = sending ? ` · ${sending} stuck sending (\`/tcp announcements retry\`)` : '';
          return `${total - sending} posted${stuck} · last ${when(await this.announcements.max('updatedAt'))}`;
        },
      ],
      [
        `⚙️ Bot settings and feature data · ${STATE.table}`,
        async () => {
          const total = await this.state.count();
          return total ? `${plural(total, 'entry', 'entries')} · last change ${when(await this.state.max('updatedAt'))}` : 'None yet.';
        },
      ],
    ]);
  }

  /** Everything stored about one member. */
  async member(userId: string, now = Date.now()): Promise<RecordLine[]> {
    const member = { discordUserId: userId };
    return this.lines([
      [
        '💎 Premium',
        async () => {
          const record = await this.subscriptions.first(member);
          if (!record) return 'No record: never given days.';
          const standing =
            record.expiresAt > now
              ? `Active until ${day(record.expiresAt)} (${plural(Math.ceil((record.expiresAt - now) / DAY_MS), 'day')} left)`
              : `Ended ${day(record.expiresAt)}`;
          const trial = record.trialGrantedAt ? `free trial used ${day(record.trialGrantedAt)}` : 'free trial not used';
          return `${standing} · ${trial}`;
        },
      ],
      [
        '🔑 License codes',
        async () => {
          const lines: string[] = [];
          for (const game of GAMES) {
            const total = await this.codes.count({ ...member, game: game.id });
            if (!total) {
              if (game.hasLicenseKey) lines.push(`**${game.name}**: none yet`);
              continue;
            }
            const since = await dailySince(this.licenses, userId, now, game.id);
            const today = await this.codes.count({ ...member, game: game.id, createdAt: { gte: since } });
            const latest = await this.codes.first({ ...member, game: game.id }, { orderBy: 'createdAt', descending: true });
            const last = latest ? ` · last for number ${latest.challenge} (tier ${latest.tier}) ${when(latest.createdAt)}` : '';
            lines.push(`**${game.name}**: ${today} of ${env.LICENSE_MAX_CODES} today · ${total} in all${last}`);
          }
          return lines.join('\n') || 'None yet.';
        },
      ],
      [
        '🔄 Code usage resets',
        async () => {
          const owner = (await this.resets.first(member))?.resetAt ?? 0;
          const lines = [owner ? `Owner reset ${when(owner)}` : 'Owner never reset it'];
          for (const game of GAMES) {
            const paid = await paidResetsOf(userId, game.id);
            if (!paid.length) continue;
            const thisWeek = paid.filter((at) => at > now - WEEK_MS).length;
            lines.push(`**${game.name}**: ${plural(paid.length, 'paid reset')}, ${thisWeek} this week, last ${when(paid.at(-1) ?? null)}`);
          }
          return lines.join('\n');
        },
      ],
      [
        '🚀 Boost rewards',
        async () => {
          const record = await this.boosts.first(member);
          return record ? `${plural(record.rewards, 'reward')} · last ${when(record.lastRewardAt)}` : 'None.';
        },
      ],
      [
        '⏰ Expiry reminders',
        async () => {
          const total = await this.reminders.count(member);
          if (!total) return 'None sent.';
          const latest = await this.reminders.first(member, { orderBy: 'sentAt', descending: true });
          return `${plural(total, 'reminder')} sent · last: ${latest?.kind ?? '?'} ${when(latest?.sentAt ?? null)}`;
        },
      ],
      [
        '💳 Payments',
        async () => {
          const record = await this.stripe.first(member);
          if (!record) return 'No Stripe record.';
          const periodEnd = record.currentPeriodEnd ? record.currentPeriodEnd * 1000 : null;
          const renewal = periodEnd ? ` · ${record.cancelAtPeriodEnd ? 'ends' : 'renews'} ${day(periodEnd)}` : '';
          return `Stripe: **${record.status}**${renewal} · customer \`${record.customerId}\` · updated ${when(record.updatedAt)}`;
        },
      ],
      [
        '📦 Premium downloads',
        async () => {
          const copies = await this.marks.list(member, { orderBy: 'createdAt', descending: true });
          if (!copies.length) return 'No personal copy sent yet.';
          const current = await this.currentFiles();
          const recent = copies.slice(0, 3).map((copy) => {
            const game = current.get(copy.fileSha);
            return `${game ? `${game} (the current file)` : 'an earlier upload'} ${when(copy.createdAt)}`;
          });
          return `${plural(copies.length, 'personal copy', 'personal copies')}: ${recent.join(' · ')}`;
        },
      ],
      [
        '🎫 Tickets',
        async () => {
          const total = await this.tickets.count(member);
          if (!total) return 'None.';
          const recent = await this.tickets.list(member, { orderBy: 'number', descending: true, limit: 5 });
          const lines = recent.map((ticket) => {
            const state = ticket.status === 'closed' ? `closed ${when(ticket.closedAt)}` : `open since ${when(ticket.createdAt)}`;
            const rated = ticket.rating ? ` · rated ${ticket.rating}★` : '';
            return `#${ticket.number} ${ticket.kind} · ${state}${rated}`;
          });
          return `${plural(total, 'ticket')}${total > recent.length ? ` (the last ${recent.length})` : ''}\n${lines.join('\n')}`;
        },
      ],
      [
        '⭐ Review',
        async () => {
          const review = await this.reviews.first(member);
          if (!review) return 'None.';
          const edited = review.updatedAt > review.createdAt ? `, edited ${when(review.updatedAt)}` : '';
          return `${'★'.repeat(review.stars)} "${review.headline.slice(0, 100)}" · posted ${day(review.createdAt)}${edited}`;
        },
      ],
    ]);
  }
}

export async function handleRecordsCommand(interaction: ChatInputCommandInteraction, view?: RecordsView): Promise<void> {
  if (!env.OWNER_USER_ID || interaction.user.id !== env.OWNER_USER_ID) {
    await interaction.reply({ ...notice('Only the owner can use this command.', { tone: 'danger' }), ephemeral: true });
    return;
  }
  await interaction.deferReply({ ephemeral: true });
  const member = interaction.options.getUser('member');
  view ??= new RecordsView();
  const embed = member
    ? tcpEmbed({
        title: `Records: ${member.username}`,
        description: `<@${member.id}> · \`${member.id}\`\nEverything the bot has stored about this member, read just now.`,
        fields: await view.member(member.id),
        timestamp: true,
      })
    : tcpEmbed({
        title: 'Records',
        description: `Every table the bot keeps (${view.kind}), read just now: how many records each holds and when it last changed. Add **member** to see one member's records.`,
        fields: await view.overview(),
        timestamp: true,
      });
  await interaction.editReply({ embeds: [embed] });
}
