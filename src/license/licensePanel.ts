import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
  type Client,
  type Interaction,
} from 'discord.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import {
  TIER_USES,
  computeLicenseCode,
  daysLeft,
  decideLicense,
  extendExpiry,
  parseChallenge,
  parseDays,
  tierForDaysLeft,
} from './licenseCode.js';
import { createLicenseStore, type LicenseStore } from './licenseStore.js';
import { codeLine, isOnTrial, joinLines, subscriptionLine, summarizeSubscriptions } from './ownerReports.js';
import { describeMemberLicence } from './memberLicence.js';
import { startReminderLoop } from './reminders.js';
import { ensurePanel } from '../bot/panels.js';
import { notice } from '../bot/embeds.js';
import { ANNOUNCE_BUTTON_ID, ANNOUNCE_FLYER_BUTTON_ID } from '../owner/announcer.js';
import { manageButton, paymentButtons, paymentsEnabled, planButtons, priceText, renewsAutomatically, resetButton, resetPriceText, subscriptionSummary, yearlyPriceText } from '../payments/stripeBilling.js';
import { jsonStore } from '../database/jsonStore.js';
import { eliteRoleName, isEliteMember, isMythrilMember, premiumDownloadButtons, setEliteRole } from '../premium/premium.js';
import { DEFAULT_GAME_ID, GAMES, gameById, gameOfId, idForGame, licenseChannelId, type Game, type GameId } from '../games/registry.js';

const PREFIX = 'tcp-license:';
// Generate, its form and My license: the base ID alone is DayZ (the license and reset-code channels, the Elite hub),
// "<base>:<game>" a game's desk in its script channel. Each game has its own key and its own daily limit.
export const LICENSE_BUTTON_ID = `${PREFIX}generate`;
export const LICENSE_MODAL_ID = `${PREFIX}modal`;
export const LICENSE_INPUT_ID = `${PREFIX}number`;
export const MY_LICENCE_ID = `${PREFIX}mine`;
// Owner panel. The member being managed travels in the custom ID after the last colon.
export const ADMIN_USER_SELECT_ID = `${PREFIX}admin-user`;
const ADMIN_ADD_ID = `${PREFIX}admin-add:`;
const ADMIN_REVOKE_ID = `${PREFIX}admin-revoke:`;
const ADMIN_RESET_CODES_ID = `${PREFIX}admin-reset-codes:`;
const ADMIN_DAYS_MODAL_ID = `${PREFIX}admin-days:`;
const ADMIN_DAYS_INPUT_ID = `${PREFIX}days`;
const ADMIN_ACTIVE_ID = `${PREFIX}admin-active`;
const ADMIN_EXPIRING_ID = `${PREFIX}admin-expiring`;
const ADMIN_CODES_ID = `${PREFIX}admin-codes`;
const RECENT_CODES = 20;

const PANEL_COLOUR = 0x2b8a3e;
const ADMIN_COLOUR = 0x1971c2;
const DAY_MS = 24 * 60 * 60 * 1000;
// A member who makes codes for this many different Zens within the window is flagged to the owner.
const SHARING_WINDOW_MS = 7 * DAY_MS;
const SHARING_ALERT_ZENS = 3;

let store: LicenseStore | null = null;

/** For tests: use these license records instead of opening the real ones. */
export function useLicenseStoreForTests(records: LicenseStore | null): void {
  store = records;
}

/** Generate code for this game's desk. */
export function generateButton(game: GameId, label = 'Generate code'): ButtonBuilder {
  return new ButtonBuilder().setCustomId(idForGame(LICENSE_BUTTON_ID, game)).setLabel(label).setStyle(ButtonStyle.Success);
}

/** My license on this game's desk. */
export function myLicenseButton(game: GameId): ButtonBuilder {
  return new ButtonBuilder().setCustomId(idForGame(MY_LICENCE_ID, game)).setLabel('My license').setStyle(ButtonStyle.Secondary);
}

/** The games with a license key: the only ones codes can be made for. */
function licensedGames(): Game[] {
  return GAMES.filter((game) => game.hasLicenseKey);
}

/** "DayZ " before a count or limit, when other games have codes too; nothing while DayZ is the only one. */
function gameLabel(game: Game): string {
  return licensedGames().length > 1 ? `${game.name} ` : '';
}

export function buildLicensePanel() {
  const embed = new EmbedBuilder()
    .setTitle('T.C.P. License Generator')
    .setColor(PANEL_COLOUR)
    .setDescription(
      [
        'Unlock your copy of **Tactical Competitive Pro**.',
        '',
        '**1.** Load the script on your Cronus Zen and press X (A on an Xbox controller). The screen shows a five-digit number.',
        '**2.** Press **Generate** below and type that number in.',
        '**3.** Enter the six-digit code you get back on the Zen.',
        '',
        'Your code only works with your number, so sharing it will not unlock anyone else.',
        'Every so often the script asks for a new code. Come back here and press **Generate** again.',
        '',
        'Codes are for **Elite Supporters** only.',
        'Press **My license** any time to see how many days you have left.',
        ...(gameById(DEFAULT_GAME_ID).hasDesk
          ? ['', `**New:** every game's license tools are in its script channel too (DayZ: <#${gameById(DEFAULT_GAME_ID).scriptChannelId}>). These buttons keep working here.`]
          : []),
        ...(paymentsEnabled()
          ? [
              '',
              `**T.C.P Premium${priceText() ? `: ${[priceText(), yearlyPriceText()].filter(Boolean).join(' or ')}` : ''}.** Press **Subscribe**${yearlyPriceText() ? ' (or **Yearly**)' : ''} to become an Elite Supporter: you get the role, the Premium script in your DMs and your codes. Every payment adds days to your license automatically; cancel any time with **Manage subscription**.`,
            ]
          : []),
      ].join('\n'),
    );
  return { embeds: [embed], components: licencePanelRows() };
}

/**
 * The panel's buttons, one purpose per row: what members use (green), the plans (blue), their account (grey).
 * Rows without buttons are left out, so with payments off it is Generate and My licence.
 */
export function licencePanelRows(): ActionRowBuilder<ButtonBuilder>[] {
  const use = [
    new ButtonBuilder().setCustomId(LICENSE_BUTTON_ID).setLabel('Generate').setStyle(ButtonStyle.Success),
    ...(paymentsEnabled() ? premiumDownloadButtons().slice(0, 4) : []),
  ];
  const plans = planButtons();
  const manage = manageButton();
  const account = [new ButtonBuilder().setCustomId(MY_LICENCE_ID).setLabel('My license').setStyle(ButtonStyle.Secondary), ...(manage ? [manage] : [])];
  return [use, plans, account].filter((row) => row.length > 0).map((row) => new ActionRowBuilder<ButtonBuilder>().addComponents(...row));
}

/** How a member renews: Subscribe when payments are on, else a ticket. */
function renewHint(): string {
  return paymentsEnabled() ? 'Press **Subscribe** on the license panel to renew.' : 'Open a support ticket to renew.';
}

/**
 * Adds paid days to a member's licence (a Stripe payment) and gives them the member role. Returns the new
 * end of their access, or null when the licence records are not open yet (Stripe then retries).
 */
export async function grantPaidDays(client: Client, discordUserId: string, days: number): Promise<number | null> {
  if (!store) return null;
  const now = Date.now();
  const expiresAt = extendExpiry(await store.getExpiry(discordUserId), days, now);
  await store.setExpiry(discordUserId, expiresAt);
  logger.info(`[TCP License] Payment added ${days} days for ${discordUserId}`);
  await giveLicensedRole(client, discordUserId);
  return expiresAt;
}

export type BoostGrant = { status: 'granted'; expiresAt: number } | { status: 'too-soon' } | { status: 'unavailable' };

/**
 * A server-boost reward: adds `days` to a member's licence (on top of the days they have, or from now) and gives
 * them the member role, unless they had a boost reward less than `everyMs` ago. 'unavailable' when the licence
 * records are not open yet, so a later check can try again.
 */
export async function grantBoostReward(client: Client, discordUserId: string, days: number, everyMs: number): Promise<BoostGrant> {
  if (!store) return { status: 'unavailable' };
  const now = Date.now();
  if (!(await store.claimBoostReward(discordUserId, now, everyMs))) return { status: 'too-soon' };
  const expiresAt = extendExpiry(await store.getExpiry(discordUserId), days, now);
  await store.setExpiry(discordUserId, expiresAt);
  logger.info(`[TCP License] Server boost added ${days} days for ${discordUserId}`);
  await giveLicensedRole(client, discordUserId, 'T.C.P Premium server boost');
  return { status: 'granted', expiresAt };
}

/** After a payment or a boost reward: the role in LICENSE_MEMBER_ROLE_ID, if set. Best effort. */
async function giveLicensedRole(client: Client, discordUserId: string, reason = 'T.C.P Premium payment'): Promise<void> {
  if (!env.LICENSE_MEMBER_ROLE_ID) return;
  try {
    const guild = client.guilds.cache.get(env.DISCORD_GUILD_ID) ?? (await client.guilds.fetch(env.DISCORD_GUILD_ID));
    const member = await guild.members.fetch(discordUserId);
    if (!member.roles.cache.has(env.LICENSE_MEMBER_ROLE_ID)) await member.roles.add(env.LICENSE_MEMBER_ROLE_ID, reason);
  } catch (error) {
    logger.warn({ err: error }, '[TCP License] Could not give the member role (left the server, or Manage Roles missing).');
  }
}

/**
 * Extends a member's licence to at least the given time (a plan change paid in Stripe) and gives them the
 * member role. The new end and the whole days added, or null when the licence records are not open yet.
 */
export async function grantPaidUntil(client: Client, discordUserId: string, until: number): Promise<{ expiresAt: number; addedDays: number } | null> {
  if (!store) return null;
  const now = Date.now();
  const current = await store.getExpiry(discordUserId);
  const from = Math.max(now, current ?? now);
  if (until <= from) return { expiresAt: Math.max(current ?? now, until), addedDays: 0 };
  await store.setExpiry(discordUserId, until);
  logger.info(`[TCP License] Plan change extended ${discordUserId} to ${new Date(until).toISOString()}`);
  await giveLicensedRole(client, discordUserId);
  return { expiresAt: until, addedDays: Math.round((until - from) / DAY_MS) };
}

export function buildAdminPanel() {
  const embed = new EmbedBuilder()
    .setTitle('T.C.P. License Admin')
    .setColor(ADMIN_COLOUR)
    .setDescription(
      [
        '**Members:** pick one below to see their subscription, add days, or end their access.',
        '**Reports:** who is subscribed, who runs out this week, and the latest codes.',
        '**Announce:** post patch notes to the announcement channel, with or without the flyer.',
        '',
        'Only the owner can use this panel.',
      ].join('\n'),
    );
  const members = new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
    new UserSelectMenuBuilder().setCustomId(ADMIN_USER_SELECT_ID).setPlaceholder('Pick a member').setMinValues(1).setMaxValues(1),
  );
  const reports = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(ADMIN_ACTIVE_ID).setLabel('Active subscriptions').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(ADMIN_EXPIRING_ID).setLabel('Expiring this week').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(ADMIN_CODES_ID).setLabel('Recent codes').setStyle(ButtonStyle.Secondary),
  );
  const announce = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(ANNOUNCE_BUTTON_ID).setLabel('Post announcement').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(ANNOUNCE_FLYER_BUTTON_ID).setLabel('Post announcement + flyer').setStyle(ButtonStyle.Primary),
  );
  return { embeds: [embed], components: [members, reports, announce] };
}

/** Opens the licence records and posts the member and owner panels unless ours are already there. */
/** Whether the license records are open (so a missing record really means no days). */
export function licenceRecordsOpen(): boolean {
  return store !== null;
}

/** When this member's license access ends (ms), or null when they have none or the records are not open. */
export async function licenceExpiry(discordUserId: string): Promise<number | null> {
  if (!store) return null;
  return store.getExpiry(discordUserId);
}

/** Members with license days left, and how many of them run out within a week. Null when the records are not open. */
export async function licenceCounts(now = Date.now()): Promise<{ active: number; expiringSoon: number } | null> {
  if (!store) return null;
  const summary = summarizeSubscriptions(await store.listSubscriptions(), now, env.LICENSE_TRIAL_DAYS);
  return { active: summary.active.length, expiringSoon: summary.expiringSoon.length };
}

/** Redraws the member panels (the license channel's and each game's desk), for example after a Premium upload adds
 *  Download Premium. Never posts a new one. */
export async function refreshLicensePanel(client: Client): Promise<void> {
  if (!store) return;
  if (env.LICENSE_CHANNEL_ID) await ensurePanel(client, env.LICENSE_CHANNEL_ID, LICENSE_BUTTON_ID, buildLicensePanel(), 'generator', { postIfMissing: false });
  await refreshDesks(client, { postIfMissing: false });
}

/** Posts (or refreshes) each game's license desk; set by gameDesk.ts so the two files do not import each other. */
let refreshDesks: (client: Client, options: { postIfMissing?: boolean }) => Promise<void> = async () => {};
export function onDesksRefresh(refresh: typeof refreshDesks): void {
  refreshDesks = refresh;
}

export async function ensureLicensePanel(client: Client): Promise<void> {
  if (licensedGames().length === 0) {
    logger.error('[TCP License ERROR] No license key is set (LICENSE_SECRET, LICENSE_SECRET_BF6, LICENSE_SECRET_GTA5), or it is malformed; license generator disabled.');
    return;
  }
  if (!env.LICENSE_SECRET) logger.warn('[TCP License] LICENSE_SECRET is not set: no DayZ codes can be made.');
  try {
    const opened = createLicenseStore();
    await opened.init();
    store = opened;
    logger.info(`[TCP License] Records ready (${opened.kind}).`);
    if (env.LICENSE_REMINDERS !== 'false') {
      startReminderLoop(client, opened, {
        ownerId: env.OWNER_USER_ID,
        trialDays: env.LICENSE_TRIAL_DAYS,
        guildId: env.DISCORD_GUILD_ID,
        licenceChannelId: licenseChannelId(),
        renewsAutomatically,
        canSubscribe: paymentsEnabled,
      });
    }
    if (opened.kind === 'sqlite' && env.NODE_ENV === 'production') {
      logger.warn('[TCP License] Using the local SQLite file in production; subscriptions will be lost on redeploy. Point DATABASE_URL at Postgres.');
    }
  } catch (error) {
    logger.error({ err: error }, '[TCP License ERROR] Could not open the license records; license generator disabled.');
    return;
  }

  // The one license channel, while it is still set; each game's desk is in its script channel.
  if (env.LICENSE_CHANNEL_ID && gameById(DEFAULT_GAME_ID).hasLicenseKey) await ensurePanel(client, env.LICENSE_CHANNEL_ID, LICENSE_BUTTON_ID, buildLicensePanel(), 'generator');
  await refreshDesks(client, {});
  if (!env.LICENSE_ADMIN_CHANNEL_ID) {
    logger.warn('[TCP License] LICENSE_ADMIN_CHANNEL_ID not set; there is no way to give members days yet.');
  } else if (!env.OWNER_USER_ID) {
    logger.warn('[TCP License] OWNER_USER_ID not set; the owner panel is disabled.');
  } else {
    await ensurePanel(client, env.LICENSE_ADMIN_CHANNEL_ID, ADMIN_USER_SELECT_ID, buildAdminPanel(), 'owner');
  }
}

/** Since when a member's codes count toward the daily limit and the sharing alert: the window's start, or the
 *  owner's last Reset code usage if that is later. */
async function usageSince(records: LicenseStore, userId: string, since: number): Promise<number> {
  return Math.max(since, await records.codeUsageResetAt(userId));
}

/** When each member paid for a reset (Reset now), newest last, per game: DayZ's under the member's ID (as before there
 *  were other games), another game's under "<member>:<game>". It clears that game's daily limit only, never the sharing check. */
const paidResets = jsonStore<Record<string, number | number[]>>('license.paidResets', () => ({}));
function paidResetKey(userId: string, game: GameId): string {
  return game === DEFAULT_GAME_ID ? userId : `${userId}:${game}`;
}
/** At most this many paid resets in PAID_RESET_WINDOW_MS (the owner's choice, 2026-11-16: 2 a week). */
export const PAID_RESETS_PER_WEEK = 2;
const PAID_RESET_WINDOW_MS = 7 * DAY_MS;

/** A member's paid resets, oldest first (one stored time from before the history was kept counts as one). */
export function paidResetTimes(stored: number | number[] | undefined): number[] {
  if (Array.isArray(stored)) return stored.filter((at) => Number(at) > 0).map(Number).sort((a, b) => a - b);
  return Number(stored) > 0 ? [Number(stored)] : [];
}

export async function paidResetsOf(userId: string, game: GameId): Promise<number[]> {
  return paidResetTimes((await paidResets.read().catch(() => ({}) as Record<string, number | number[]>))[paidResetKey(userId, game)]);
}

/** Since when a member's codes for this game count toward its daily limit: the last day, the owner's reset or a paid one. */
export async function dailySince(records: LicenseStore, userId: string, now: number, game: GameId): Promise<number> {
  const paid = (await paidResetsOf(userId, game)).at(-1) ?? 0;
  return Math.max(await usageSince(records, userId, now - DAY_MS), paid);
}

/** How many different Zens a member has made this game's codes for in the sharing window (since the owner's last reset). */
async function zensThisWeek(records: LicenseStore, userId: string, now: number, game: GameId): Promise<number> {
  return (await records.listCodesSince(userId, await usageSince(records, userId, now - SHARING_WINDOW_MS), game)).length;
}

/** Why a member cannot pay for a reset of this game's limit right now (code sharing, or the weekly cap), or null when they can. */
export async function paidResetRefusal(userId: string, game: GameId = DEFAULT_GAME_ID, now = Date.now()): Promise<string | null> {
  if (!store) return 'License records are not available right now. Try again in a minute.';
  if ((await zensThisWeek(store, userId, now, game)) >= SHARING_ALERT_ZENS) return sharingBlockText(game);
  const recent = (await paidResetsOf(userId, game)).filter((at) => now - at < PAID_RESET_WINDOW_MS);
  if (recent.length >= PAID_RESETS_PER_WEEK) {
    const next = recent[0]! + PAID_RESET_WINDOW_MS;
    const label = gameLabel(gameById(game));
    return `You have used your ${PAID_RESETS_PER_WEEK} paid ${label}resets for this week; you can buy another <t:${Math.floor(next / 1000)}:R>. Your daily limit also resets by itself, free, a day after your last code.`;
  }
  return null;
}

/** What decides whether a member may open a reset checkout. */
export interface ResetStanding {
  isOwner: boolean;
  isElite: boolean;
  roleName: string;
  daysLeft: number;
  /** Different Zens in the sharing window. */
  zens: number;
  /** Codes made inside the daily window, and how many it allows. */
  issuedToday: number;
  maxPerDay: number;
  /** The game the reset is for (DayZ when left out). */
  game?: GameId;
}

/**
 * Why a reset would be no use to this member, or null when it would be: the reset-code channel's button is always
 * there, so nobody may pay for a reset that cannot help them (no code to make, or a free one still left today).
 */
export function resetUselessReason(standing: ResetStanding, licenceChannelId?: string): string | null {
  if (standing.isOwner) return null;
  const panel = `the license panel${licenceChannelId ? ` in <#${licenceChannelId}>` : ''}`;
  if (!standing.isElite) return `Unlock codes are for **${standing.roleName}s** (T.C.P Premium members), so a reset would not help you yet. Press **Subscribe** on ${panel} to join. You have not been charged.`;
  if (standing.daysLeft <= 0) return `Your T.C.P Premium days have run out, so a reset would not get you a code. Press **Subscribe** on ${panel} to renew. You have not been charged.`;
  if (standing.zens >= SHARING_ALERT_ZENS) return sharingBlockText(standing.game);
  const left = standing.maxPerDay - standing.issuedToday;
  if (left > 0) return `You do not need a reset: you can still make ${left === 1 ? 'a code' : `${left} codes`} today, **free**. Press **Generate**. You have not been charged.`;
  return null;
}

/** Asked before any reset checkout opens: why this member may not buy a reset of this game's limit now, or null when they can. */
export async function resetCheckoutRefusal(client: Client, userId: string, game: GameId = DEFAULT_GAME_ID, now = Date.now()): Promise<string | null> {
  if (!store) return 'License records are not available right now. Try again in a minute.';
  if (!gameById(game).hasLicenseKey) return `There are no ${gameById(game).name} codes yet, so there is nothing to reset. You have not been charged.`;
  const useless = resetUselessReason(
    {
      isOwner: Boolean(env.OWNER_USER_ID) && userId === env.OWNER_USER_ID,
      isElite: await isEliteMember(client, userId),
      roleName: eliteRoleName(client),
      daysLeft: daysLeft(await store.getExpiry(userId), now),
      zens: await zensThisWeek(store, userId, now, game),
      issuedToday: await store.countCodesSince(userId, await dailySince(store, userId, now, game), game),
      maxPerDay: env.LICENSE_MAX_CODES,
      game,
    },
    licenseChannelId(game),
  );
  return useless ?? paidResetRefusal(userId, game, now);
}

function sharingBlockText(game: GameId = DEFAULT_GAME_ID): string {
  const label = gameLabel(gameById(game));
  return `You have made ${label}codes for ${SHARING_ALERT_ZENS} different Zens in the last 7 days, so new ${label}codes and paid resets are paused to protect T.C.P from code sharing. Your existing codes keep working. If you really need another one, open a support ticket and the team will help.`;
}

// One log line per member per few hours, however often they press Generate while blocked.
const blockLogged = new Map<string, number>();

/**
 * A paid reset went through (Stripe): the member's daily code limit for that game starts again from now, and they
 * get a DM. Throws when it cannot be recorded, so the payment's event is retried.
 */
export async function resetDailyLimitPaid(client: Client, userId: string, game: GameId = DEFAULT_GAME_ID): Promise<void> {
  const key = paidResetKey(userId, game);
  const thisWeek = await paidResets.update((resets, now) => {
    // Keep the last month: enough for the weekly cap.
    const times = [...paidResetTimes(resets[key]), now].filter((at) => now - at < 30 * DAY_MS);
    resets[key] = times;
    return times.filter((at) => now - at < PAID_RESET_WINDOW_MS).length;
  });
  const { name } = gameById(game);
  // Possible only with several checkout links paid at once: the payment is honoured, and the owner sees it.
  if (thisWeek > PAID_RESETS_PER_WEEK) logger.warn(`[TCP License] ${userId} has ${thisWeek} paid ${name} resets this week (several checkouts paid at once)`);
  const channel = licenseChannelId(game);
  const user = await client.users.fetch(userId).catch(() => null);
  await user
    ?.send({
      ...notice(
        `Your payment went through and your daily ${gameLabel(gameById(game))}code limit is reset. Press **Generate** on the license panel${channel ? ` in <#${channel}>` : ''} for your new code.`,
        { title: '✅ Code limit reset', tone: 'success' },
      ),
    })
    .catch(() => undefined);
}

function describeSubscription(expiresAt: number | null, now: number): string {
  const days = daysLeft(expiresAt, now);
  if (expiresAt === null) return 'No subscription.';
  const when = `<t:${Math.floor(expiresAt / 1000)}:D>`;
  if (days <= 0) return `Expired ${when}.`;
  return `${days} day${days === 1 ? '' : 's'} left (until ${when}).`;
}

function adminButtons(userId: string) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`${ADMIN_ADD_ID}${userId}`).setLabel('Add days').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`${ADMIN_RESET_CODES_ID}${userId}`).setLabel('Reset code usage').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`${ADMIN_REVOKE_ID}${userId}`).setLabel('End access').setStyle(ButtonStyle.Danger),
  );
}

async function handleAdmin(interaction: Interaction, records: LicenseStore): Promise<boolean> {
  if (!interaction.isUserSelectMenu() && !interaction.isButton() && !interaction.isModalSubmit()) return false;
  const id = interaction.customId;
  const isReport = id === ADMIN_ACTIVE_ID || id === ADMIN_EXPIRING_ID || id === ADMIN_CODES_ID;
  const isAdmin =
    isReport ||
    id === ADMIN_USER_SELECT_ID ||
    id.startsWith(ADMIN_ADD_ID) ||
    id.startsWith(ADMIN_REVOKE_ID) ||
    id.startsWith(ADMIN_RESET_CODES_ID) ||
    id.startsWith(ADMIN_DAYS_MODAL_ID);
  if (!isAdmin) return false;

  if (!env.OWNER_USER_ID || interaction.user.id !== env.OWNER_USER_ID) {
    await interaction.reply({ ...notice('Only the owner can use this panel.', { tone: 'danger' }), ephemeral: true });
    return true;
  }
  const now = Date.now();

  if (interaction.isButton() && isReport) {
    await interaction.deferReply({ ephemeral: true });
    const embed = new EmbedBuilder().setColor(ADMIN_COLOUR).setTimestamp();
    if (id === ADMIN_CODES_ID) {
      const codes = await records.listRecentCodes(RECENT_CODES);
      const several = licensedGames().length > 1;
      embed
        .setTitle(`Recent codes (latest ${RECENT_CODES})`)
        .setDescription(joinLines(codes.map((code) => codeLine(code, several ? gameById(code.game).name : undefined)), 'No codes have been generated yet.'));
    } else {
      const summary = summarizeSubscriptions(await records.listSubscriptions(), now, env.LICENSE_TRIAL_DAYS);
      const rows = id === ADMIN_EXPIRING_ID ? summary.expiringSoon : summary.active;
      const lines = rows.map((row) => subscriptionLine(row, now, env.LICENSE_TRIAL_DAYS));
      if (id === ADMIN_EXPIRING_ID) {
        embed.setTitle(`Expiring this week: ${rows.length}`).setDescription(joinLines(lines, 'Nobody runs out in the next 7 days.'));
      } else {
        embed
          .setTitle(`Active subscriptions: ${summary.active.length}`)
          .setDescription(joinLines(lines, 'No active subscriptions.'))
          .setFooter({ text: `${summary.trialCount} on the free trial · ${summary.expiredCount} expired` });
      }
    }
    await interaction.editReply({ embeds: [embed] });
    return true;
  }

  if (interaction.isUserSelectMenu()) {
    const userId = interaction.values[0]!;
    const expiresAt = await records.getExpiry(userId);
    const counts: string[] = [];
    for (const game of licensedGames()) {
      counts.push(`${licensedGames().length > 1 ? `${game.name} ` : ''}${await records.countCodesSince(userId, await dailySince(records, userId, now, game.id), game.id)}`);
    }
    const embed = new EmbedBuilder()
      .setTitle('Member license')
      .setColor(ADMIN_COLOUR)
      .setDescription(`<@${userId}>\n${describeSubscription(expiresAt, now)}\nCodes generated in the last day: ${counts.join(' · ')}`);
    await interaction.reply({ embeds: [embed], components: [adminButtons(userId)], ephemeral: true });
    return true;
  }

  if (interaction.isButton() && id.startsWith(ADMIN_ADD_ID)) {
    const userId = id.slice(ADMIN_ADD_ID.length);
    const input = new TextInputBuilder()
      .setCustomId(ADMIN_DAYS_INPUT_ID)
      .setLabel('Days to add')
      .setPlaceholder('For example 30')
      .setStyle(TextInputStyle.Short)
      .setMinLength(1)
      .setMaxLength(4)
      .setRequired(true);
    const modal = new ModalBuilder()
      .setCustomId(`${ADMIN_DAYS_MODAL_ID}${userId}`)
      .setTitle('Add subscription days')
      .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
    await interaction.showModal(modal);
    return true;
  }

  if (interaction.isButton() && id.startsWith(ADMIN_RESET_CODES_ID)) {
    const userId = id.slice(ADMIN_RESET_CODES_ID.length);
    await records.resetCodeUsage(userId, now);
    logger.info(`[TCP License] Owner reset the code usage of ${userId}`);
    await interaction.reply({
      ...notice(
        `Code usage reset for <@${userId}>. Their daily count is back to 0${licensedGames().length > 1 ? ' for every game' : ''}, so they can generate codes again now (up to ${env.LICENSE_MAX_CODES} in the next day), and the 7-day code-sharing check starts again from now. The codes they already have keep working, and they stay in **Recent codes**. A Zen's own power-up count lives on the Zen: a new code gives it a full count.`,
        { title: 'Code usage reset', tone: 'success' },
      ),
      ephemeral: true,
      allowedMentions: { parse: [] },
    });
    return true;
  }

  if (interaction.isButton() && id.startsWith(ADMIN_REVOKE_ID)) {
    const userId = id.slice(ADMIN_REVOKE_ID.length);
    await records.setExpiry(userId, now);
    const roleTaken = await setEliteRole(interaction.client, userId, false, 'Owner ended access');
    logger.info(`[TCP License] Owner ended access for ${userId}`);
    const roleNote = roleTaken ? ` The ${eliteRoleName(interaction.client)} role was taken away.` : '';
    const stripeNote = (await renewsAutomatically(userId)) ? ' They still have a Stripe subscription: cancel it in Stripe, or their next payment gives access back.' : '';
    await interaction.reply({
      ...notice(`Access ended for <@${userId}>. They cannot generate new codes. A code already on their Zen keeps working until its power-ups run out.${roleNote}${stripeNote}`, {
        title: 'Access ended',
        tone: 'danger',
      }),
      ephemeral: true,
      allowedMentions: { parse: [] },
    });
    return true;
  }

  if (interaction.isModalSubmit() && id.startsWith(ADMIN_DAYS_MODAL_ID)) {
    const userId = id.slice(ADMIN_DAYS_MODAL_ID.length);
    const days = parseDays(interaction.fields.getTextInputValue(ADMIN_DAYS_INPUT_ID));
    if (days === null) {
      await interaction.reply({ ...notice('Enter a whole number of days between 1 and 3650.', { tone: 'warning' }), ephemeral: true });
      return true;
    }
    const expiresAt = extendExpiry(await records.getExpiry(userId), days, now);
    await records.setExpiry(userId, expiresAt);
    // Codes are for Elite Supporters, so days the owner gives come with the role.
    const roleGiven = await setEliteRole(interaction.client, userId, true, 'Owner added days');
    logger.info(`[TCP License] Owner added ${days} days for ${userId}`);
    const roleNote = roleGiven
      ? ` They have the ${eliteRoleName(interaction.client)} role.`
      : ` Could not give them the ${eliteRoleName(interaction.client)} role, so they cannot generate yet: give it by hand.`;
    await interaction.reply({
      ...notice(`Added ${days} day${days === 1 ? '' : 's'} for <@${userId}>. ${describeSubscription(expiresAt, now)}${roleNote}`, { title: 'Days added', tone: 'success' }),
      ephemeral: true,
      allowedMentions: { parse: [] },
    });
    return true;
  }
  return false;
}

/** Only Elite Supporters and the owner can generate codes; MYTHRIL's codes only its own members. */
async function mayGenerate(client: Client, userId: string, game: Game): Promise<boolean> {
  if (env.OWNER_USER_ID && userId === env.OWNER_USER_ID) return true;
  if (game.addOn) return isMythrilMember(client, userId);
  return isEliteMember(client, userId);
}

/** The refusal for a member who may not make this game's codes. */
function notAllowedReply(client: Client, game: Game) {
  if (!game.addOn) return eliteOnlyReply(client);
  return notice(`${game.name} codes are for **${game.name}** members. Press **Upgrade** on the Upgrade panel to join.`, { title: `${game.name} members only`, tone: 'muted' });
}

function eliteOnlyReply(client: Client) {
  const role = eliteRoleName(client);
  const payments = paymentButtons();
  return {
    ...notice(
      paymentsEnabled()
        ? `Unlock codes are for **${role}s** (T.C.P Premium members). Press **Subscribe** to join: you get the role, the Premium script in your DMs and your codes.`
        : `Unlock codes are for **${role}s** (T.C.P Premium members). Open a support ticket to join.`,
      { title: `${role}s only`, tone: 'muted' },
    ),
    components: payments ? [payments] : [],
  };
}

/**
 * Tells the owner when a member has made codes for several different Zens in a week: a sign they are
 * handing codes to friends. Every new number after the limit is flagged again. Never throws.
 */
async function flagSharing(client: Client, records: LicenseStore, userId: string, now: number, game: Game): Promise<void> {
  if (!env.LOG_CHANNEL_ID) return;
  try {
    const codes = await records.listCodesSince(userId, await usageSince(records, userId, now - SHARING_WINDOW_MS), game.id);
    if (codes.length < SHARING_ALERT_ZENS) return;
    logger.warn(`[TCP License] ${userId} has made ${game.name} codes for ${codes.length} different Zens in 7 days`);
    const channel = await client.channels.fetch(env.LOG_CHANNEL_ID);
    if (!channel || !channel.isTextBased() || !('send' in channel)) return;
    const numbers = codes.map((code) => `\`${code.challenge}\` <t:${Math.floor(code.createdAt / 1000)}:R>`).join('\n');
    await channel.send({
      ...notice(
        `<@${userId}> has generated ${gameLabel(game)}codes for **${codes.length} different Zens** in the last 7 days. One player rarely needs more than one or two, so they may be sharing codes.\n\n${numbers}\n\nUse **End access** on the owner panel if they are.`,
        { title: 'Possible code sharing', tone: 'warning' },
      ),
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    logger.warn({ err: error }, '[TCP License] Could not flag possible code sharing');
  }
}

/** Give the member the licensed-member role. Best effort: needs Manage Roles and the right hierarchy. */
async function grantMemberRole(interaction: Interaction, userId: string): Promise<void> {
  if (!env.LICENSE_MEMBER_ROLE_ID || !interaction.guild) return;
  try {
    const member = await interaction.guild.members.fetch(userId);
    if (!member.roles.cache.has(env.LICENSE_MEMBER_ROLE_ID)) {
      await member.roles.add(env.LICENSE_MEMBER_ROLE_ID);
      logger.info(`[TCP License] Gave the member role to ${userId}`);
    }
  } catch (error) {
    logger.warn(
      { err: error },
      '[TCP License] Could not assign the member role; check the bot has Manage Roles and its own role sits above the member role.',
    );
  }
}

/**
 * A member's licence as an embed: days left, power-ups a new code would get, codes used. For the My licence
 * button and for licence tickets. Null when the licence records are not open.
 */
export async function memberLicenceEmbed(userId: string, heading: string, game: GameId = DEFAULT_GAME_ID): Promise<EmbedBuilder | null> {
  if (!store) return null;
  const now = Date.now();
  const subscription = await store.getSubscription(userId);
  const label = gameLabel(gameById(game));
  const summary = describeMemberLicence({
    expiresAt: subscription?.expiresAt ?? null,
    hadTrial: subscription?.trialGrantedAt != null,
    onTrial: subscription !== null && isOnTrial(subscription, env.LICENSE_TRIAL_DAYS),
    codesToday: await store.countCodesSince(userId, await dailySince(store, userId, now, game), game),
    maxPerDay: env.LICENSE_MAX_CODES,
    latest: await store.latestCodeFor(userId, game),
    codesLabel: label,
    now,
    isOwner: Boolean(env.OWNER_USER_ID) && userId === env.OWNER_USER_ID,
    renewHint: renewHint(),
    joinHint: paymentsEnabled() ? 'Press **Subscribe** on the license panel to join.' : 'Open a support ticket to join.',
  });
  const payment = await subscriptionSummary(userId);
  return new EmbedBuilder()
    .setTitle(`${heading}: ${summary.title}`)
    .setColor(summary.active ? (game === DEFAULT_GAME_ID ? PANEL_COLOUR : gameById(game).colour) : 0x868e96)
    .setDescription([...summary.lines, ...(payment ? ['', `**Subscription:** ${payment}`] : [])].join('\n'));
}

/** Handles the licence panels' buttons, menus and forms. Returns true when the interaction was one of ours. */
export async function handleLicenseInteraction(interaction: Interaction): Promise<boolean> {
  if (!interaction.isButton() && !interaction.isModalSubmit() && !interaction.isUserSelectMenu()) return false;
  if (!interaction.customId.startsWith(PREFIX)) return false;

  if (!store) {
    await interaction.reply({ ...notice('The license generator is not set up yet. Please let the owner know.', { tone: 'muted' }), ephemeral: true });
    return true;
  }
  if (await handleAdmin(interaction, store)) return true;

  const mine = interaction.isButton() ? gameOfId(interaction.customId, MY_LICENCE_ID) : null;
  if (mine && interaction.isButton()) {
    await interaction.deferReply({ ephemeral: true });
    const embed = await memberLicenceEmbed(interaction.user.id, mine === DEFAULT_GAME_ID && licensedGames().length <= 1 ? 'Your license' : `Your ${gameById(mine).name} license`, mine);
    const payments = paymentButtons();
    await interaction.editReply({
      embeds: embed ? [embed] : notice('The license generator is not set up yet.', { tone: 'muted' }).embeds,
      components: payments ? [payments] : [],
    });
    return true;
  }

  const pressed = interaction.isButton() ? gameOfId(interaction.customId, LICENSE_BUTTON_ID) : null;
  if (pressed && interaction.isButton()) {
    const game = gameById(pressed);
    if (!game.hasLicenseKey) {
      await interaction.reply({ ...notice(`${game.name} codes are not available yet. Watch this channel: they open with the ${game.name} release.`, { tone: 'muted' }), ephemeral: true });
      return true;
    }
    if (!(await mayGenerate(interaction.client, interaction.user.id, game))) {
      await interaction.reply({ ...notAllowedReply(interaction.client, game), ephemeral: true });
      return true;
    }
    const input = new TextInputBuilder()
      .setCustomId(LICENSE_INPUT_ID)
      .setLabel('Number shown on your Zen')
      .setPlaceholder('5 digits, for example 48213')
      .setStyle(TextInputStyle.Short)
      .setMinLength(5)
      .setMaxLength(7)
      .setRequired(true);
    const modal = new ModalBuilder()
      // The form carries the game the same way the button did.
      .setCustomId(interaction.customId === LICENSE_BUTTON_ID ? LICENSE_MODAL_ID : idForGame(LICENSE_MODAL_ID, pressed))
      .setTitle(pressed === DEFAULT_GAME_ID ? 'T.C.P. License' : `T.C.P. ${game.name} License`)
      .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
    await interaction.showModal(modal);
    return true;
  }

  const formGame = interaction.isModalSubmit() ? gameOfId(interaction.customId, LICENSE_MODAL_ID) : null;
  if (!interaction.isModalSubmit() || !formGame) return false;
  const game = gameById(formGame);
  const licenseKey = game.licenseKey();
  if (!licenseKey) {
    await interaction.reply({ ...notice(`${game.name} codes are not available yet.`, { tone: 'muted' }), ephemeral: true });
    return true;
  }

  const challenge = parseChallenge(interaction.fields.getTextInputValue(LICENSE_INPUT_ID));
  if (challenge === null) {
    await interaction.reply({
      ...notice('That is not the number from the Zen. It is exactly five digits, shown on the lock screen. Press **Generate** to try again.', {
        tone: 'warning',
      }),
      ephemeral: true,
    });
    return true;
  }

  await interaction.deferReply({ ephemeral: true });
  const userId = interaction.user.id;
  const now = Date.now();
  const isOwner = Boolean(env.OWNER_USER_ID) && userId === env.OWNER_USER_ID;

  // Codes are for Elite Supporters. Checked again here: the role may have gone while the form was open.
  if (!(await mayGenerate(interaction.client, userId, game))) {
    logger.info(`[TCP License] Refused ${userId}: not allowed ${game.name} codes`);
    await interaction.editReply(notAllowedReply(interaction.client, game));
    return true;
  }
  const days = daysLeft(await store.getExpiry(userId), now);

  // The owner always gets the longest-lasting code, with or without a subscription of their own.
  const tier = isOwner ? 5 : tierForDaysLeft(days);
  if (tier === null) {
    logger.info(`[TCP License] Refused ${userId}: no days left`);
    const payments = paymentButtons();
    await interaction.editReply({
      ...notice(`Your T.C.P Premium days have run out, so no new code can be generated. ${renewHint()}`, {
        title: 'Subscription ended',
        tone: 'muted',
      }),
      components: payments ? [payments] : [],
    });
    return true;
  }

  // Mark them as a licensed member in the server.
  await grantMemberRole(interaction, userId);

  const alreadyIssued = await store.hasCode(userId, challenge, game.id);

  // Codes for 3 different Zens in 7 days (per game): no code for another Zen (the same Zen's code can still be sent again).
  if (!alreadyIssued && !isOwner && (await zensThisWeek(store, userId, now, game.id)) >= SHARING_ALERT_ZENS) {
    logger.info(`[TCP License] Refused ${userId}: ${game.name} codes for ${SHARING_ALERT_ZENS}+ Zens this week`);
    await interaction.editReply(notice(sharingBlockText(game.id), { title: 'New codes paused', tone: 'warning' }));
    if (env.LOG_CHANNEL_ID && now - (blockLogged.get(userId) ?? 0) > 6 * 60 * 60 * 1000) {
      blockLogged.set(userId, now);
      const channel = await interaction.client.channels.fetch(env.LOG_CHANNEL_ID).catch(() => null);
      if (channel && channel.isTextBased() && 'send' in channel) {
        await channel
          .send({
            ...notice(
              `<@${userId}> tried to make a ${gameLabel(game)}code for another Zen (number \`${challenge}\`) after codes for ${SHARING_ALERT_ZENS} different Zens in 7 days, and was refused. Paid resets are paused for them too. If it is genuine, **Reset code usage** on the owner panel lifts it.`,
              { title: '🛑 Code sharing blocked', tone: 'danger' },
            ),
            allowedMentions: { parse: [] },
          })
          .catch(() => undefined);
      }
    }
    return true;
  }

  const issuedToday = await store.countCodesSince(userId, await dailySince(store, userId, now, game.id), game.id);
  const decision = decideLicense({ alreadyIssued, issuedToday, maxPerDay: env.LICENSE_MAX_CODES, isOwner });
  if (decision === 'LIMIT') {
    logger.info(`[TCP License] Daily ${game.name} limit reached for ${userId}`);
    const refusal = isOwner ? null : await paidResetRefusal(userId, game.id, now);
    // The legacy form keeps the legacy reset button; a desk's form gets its game's.
    const reset = refusal ? null : resetButton(interaction.customId === LICENSE_MODAL_ID ? undefined : game.id);
    const limit = `You have generated ${issuedToday} ${gameLabel(game)}code${issuedToday === 1 ? '' : 's'} in the last day, which is the limit.`;
    await interaction.editReply({
      ...notice(
        reset
          ? `${limit} Try again tomorrow, or press **Reset now** (${resetPriceText()}, one payment) and you can generate a new code straight away.`
          : refusal
            ? `${limit} Try again tomorrow.\n\n${refusal}`
            : `${limit} Try again tomorrow, or open a support ticket.`,
        { tone: 'warning' },
      ),
      components: reset ? [new ActionRowBuilder<ButtonBuilder>().addComponents(reset)] : [],
    });
    return true;
  }
  if (decision === 'ISSUE') await store.recordCode(userId, challenge, tier, game.id);
  if (decision === 'ISSUE' && !isOwner) await flagSharing(interaction.client, store, userId, now, game);

  const code = computeLicenseCode(challenge, licenseKey, tier);
  const embed = new EmbedBuilder()
    .setTitle(game.id === DEFAULT_GAME_ID ? 'Your T.C.P. license code' : `Your T.C.P. ${game.name} license code`)
    .setColor(game.id === DEFAULT_GAME_ID ? PANEL_COLOUR : game.colour)
    .addFields(
      { name: 'Your number', value: `\`${challenge}\``, inline: true },
      { name: 'Your code', value: `\`${code}\``, inline: true },
    )
    .setDescription(
      [
        'Enter the code on your Zen: Up/Down changes a digit, Left/Right moves along, X confirms (A on an Xbox controller).',
        '',
        `This code lasts **${TIER_USES[tier]} power-ups** of the script. After that the Zen shows a new number; come back and press **Generate** again.`,
        ...(game.id === DEFAULT_GAME_ID ? [] : ['', `It only unlocks the ${game.name} script.`]),
      ].join('\n'),
    )
    .setFooter({ text: isOwner ? 'Owner' : `Subscription: ${days} day${days === 1 ? '' : 's'} left` });
  await interaction.editReply({ embeds: [embed] });
  logger.info(`[TCP License] ${decision === 'REISSUE' ? 'Re-sent' : 'Issued'} tier ${tier} ${game.name} code to ${userId} for number ${challenge}`);

  if (decision === 'ISSUE' && env.LOG_CHANNEL_ID) {
    try {
      const logChannel = await interaction.client.channels.fetch(env.LOG_CHANNEL_ID);
      if (logChannel && logChannel.isTextBased() && 'send' in logChannel) {
        await logChannel.send({
          ...notice(`${game.name} license generated by <@${userId}> for number \`${challenge}\`: ${TIER_USES[tier]} power-ups, ${isOwner ? 'owner' : `${days} days left`}.`, {
            tone: 'success',
          }),
          allowedMentions: { parse: [] },
        });
      }
    } catch (error) {
      logger.warn({ err: error }, '[TCP License] Could not write to the log channel');
    }
  }
  return true;
}
