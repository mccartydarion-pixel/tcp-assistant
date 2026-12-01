import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, type Client, type Guild, type TextChannel } from 'discord.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { findPanel } from '../bot/panels.js';
import { plainName } from '../bot/roles.js';
import { COLOURS, FOOTER_TEXT, getBrandIcon } from '../bot/embeds.js';
import { jsonStore } from '../database/jsonStore.js';
import { LICENSE_BUTTON_ID, PAID_RESETS_PER_WEEK } from '../license/licensePanel.js';
import { RESET_ID, bigResetButton, paymentsEnabled, resetPriceText } from '../payments/stripeBilling.js';
import { eliteHubPermissions } from './eliteHub.js';
import { eliteRole, eliteWelcomeChannel } from './premium.js';

// The reset-code channel: one big red button that buys a reset of the daily code limit, under an animated banner
// (assets/reset/tcp-reset-button.gif, rendered by branding/make_resetbutton_gif.ps1 in the script project), and
// Generate under it. The buttons are the payment and license panels' own, so they behave exactly as they do there.
// Only Elite Supporters (and the owner) see it: nobody else can make a code, so a reset would be no use to them.
export const RESET_CHANNEL_NAME = '🔄・reset-code';
const BANNER = 'tcp-reset-button.gif';
const BANNER_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'reset', BANNER);

const store = jsonStore<{ messageId?: string; signature?: string }>('premium.resetPanel', () => ({}));

/** A channel name the button can live in: "reset" and "code" in it, whatever the emoji or separators. */
export function isResetChannelName(name: string): boolean {
  const plain = plainName(name);
  return plain.includes('reset') && plain.includes('code');
}

/** The panel, or null while payments are off (there is then nothing to press). */
export function buildResetPanel() {
  const reset = bigResetButton();
  if (!reset) return null;
  const price = resetPriceText();
  const icon = getBrandIcon();
  const embed = new EmbedBuilder()
    .setColor(COLOURS.brand)
    .setTitle('🔄 RESET YOUR CODE')
    .setDescription(
      [
        'Hit your daily code limit? **Press the big red button** and make a new code right away.',
        '',
        `**1.** Press **RESET MY CODE** and pay **${price}**. One payment, nothing recurring.`,
        '**2.** Your daily limit resets by itself and the bot sends you a DM.',
        '**3.** Press **Generate** for your new code.',
        '',
        '🆓 Not in a hurry? The limit resets by itself, free, a day after your last code.',
        '🛡️ You can never pay for nothing: if you still have a free code today, the bot tells you instead of charging you.',
        '',
        `-# Up to ${PAID_RESETS_PER_WEEK} resets a week. Codes for 3 different Zens in 7 days pause new codes and resets; a support ticket sorts out a genuine case.`,
      ].join('\n'),
    )
    .setImage(`attachment://${BANNER}`)
    .setFooter(icon ? { text: FOOTER_TEXT, iconURL: icon } : { text: FOOTER_TEXT });
  const generate = new ButtonBuilder().setCustomId(LICENSE_BUTTON_ID).setLabel('Generate').setStyle(ButtonStyle.Secondary);
  return {
    embeds: [embed],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(reset), new ActionRowBuilder<ButtonBuilder>().addComponents(generate)],
  };
}

/** The reset-code channel in this server if there is one (RESET_CHANNEL_ID, or by name). Never creates one. */
export function resetChannelOf(guild: Guild | undefined): TextChannel | null {
  if (!guild) return null;
  const channel = env.RESET_CHANNEL_ID
    ? guild.channels.cache.get(env.RESET_CHANNEL_ID)
    : guild.channels.cache.find((c) => c.type === ChannelType.GuildText && isResetChannelName(c.name));
  return channel && channel.type === ChannelType.GuildText ? channel : null;
}

/** RESET_CHANNEL_ID, else a "reset code" text channel, else a new one beside the license panel. */
async function resetChannel(client: Client): Promise<TextChannel | null> {
  const guild = client.guilds.cache.get(env.DISCORD_GUILD_ID) ?? (await client.guilds.fetch(env.DISCORD_GUILD_ID));
  await guild.channels.fetch();
  const found = resetChannelOf(guild);
  if (found || env.RESET_CHANNEL_ID) return found;

  await guild.roles.fetch();
  const role = eliteRole(guild);
  if (!role || !client.user) {
    logger.warn('[TCP Reset] No Elite Supporter role found, so the reset-code channel was not created (it would not be private).');
    return null;
  }
  const licence = env.LICENSE_CHANNEL_ID ? guild.channels.cache.get(env.LICENSE_CHANNEL_ID) : undefined;
  const beside = licence && licence.type === ChannelType.GuildText ? licence : null;
  const created = await guild.channels.create({
    name: RESET_CHANNEL_NAME,
    type: ChannelType.GuildText,
    parent: beside?.parentId ?? eliteWelcomeChannel(guild)?.parentId ?? undefined,
    ...(beside ? { position: beside.rawPosition + 1 } : {}),
    topic: 'Hit your daily code limit? Press the big red button.',
    permissionOverwrites: eliteHubPermissions(guild, role.id, client.user.id, env.OWNER_USER_ID),
    reason: 'T.C.P reset-code channel for Elite Supporters',
  });
  logger.info(`[TCP Reset] Created the reset-code channel (${created.id}).`);
  return created;
}

/** Startup: finds or creates the channel and posts (or refreshes) its button. Never throws. */
export async function ensureResetChannel(client: Client): Promise<void> {
  try {
    const panel = buildResetPanel();
    if (!paymentsEnabled() || !panel) {
      logger.info('[TCP Reset] Payments are off, so there is no reset-code button.');
      return;
    }
    const channel = await resetChannel(client);
    if (!channel) return;
    const signature = createHash('sha1')
      .update(JSON.stringify([panel.embeds.map((e) => e.toJSON()), panel.components.map((c) => c.toJSON()), statSync(BANNER_PATH).size]))
      .digest('hex');
    const stored = await store.read();
    const known = stored.messageId ? await channel.messages.fetch(stored.messageId).catch(() => undefined) : undefined;
    const message = known ?? (await findPanel(client, channel, RESET_ID));
    if (message && stored.signature === signature) {
      logger.info('[TCP Reset] Reset button is up to date.');
      return;
    }
    const view = { ...panel, files: [new AttachmentBuilder(BANNER_PATH, { name: BANNER })] };
    const posted = message ? await message.edit({ ...view, attachments: [] }) : await channel.send(view);
    await store.update((value) => {
      value.messageId = posted.id;
      value.signature = signature;
    });
    logger.info(`[TCP Reset] Reset button ${message ? 'updated' : 'posted'}.`);
  } catch (error) {
    logger.error({ err: error }, '[TCP Reset ERROR] Could not set up the reset-code channel; check the bot has Manage Channels.');
  }
}
