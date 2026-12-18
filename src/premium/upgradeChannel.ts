import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, type Client, type Guild, type TextChannel } from 'discord.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { findPanel } from '../bot/panels.js';
import { plainName } from '../bot/roles.js';
import { FOOTER_TEXT, getBrandIcon } from '../bot/embeds.js';
import { jsonStore } from '../database/jsonStore.js';
import { MYTHRIL_GAME_ID, idForGame } from '../games/registry.js';
import { LICENSE_BUTTON_ID } from '../license/licensePanel.js';
import { UPGRADE_ID, mythrilEnabled, mythrilPriceText, upgradeButton } from '../payments/stripeBilling.js';
import { premiumDownloadButton } from './premium.js';

// The Upgrade channel (owner, 2026-12-18): T.C.P MYTHRIL's storefront and home. An animated banner
// (assets/upgrade/tcp-upgrade.gif, rendered by branding/make_upgrade_gif.ps1 in the MYTHRIL project, the owner's
// chrome M at its centre), one big Upgrade button (MYTHRIL's $10/month plan, Premium included; see handleUpgrade
// in stripeBilling.ts), and for members Generate and Download MYTHRIL. Anyone can see the panel; the member
// buttons check the MYTHRIL role. The price comes from Stripe at start-up.
const BANNER = 'tcp-upgrade.gif';
const BANNER_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'upgrade', BANNER);
/** The embed's colour: the banner's electric blue. */
export const UPGRADE_COLOUR = 0x266eff;

const store = jsonStore<{ messageId?: string; signature?: string }>('premium.upgradePanel', () => ({}));

/** A channel name the panel can live in: "upgrade" in it, whatever the emoji or separators. */
export function isUpgradeChannelName(name: string): boolean {
  return plainName(name).includes('upgrade');
}

/** The panel, or null while MYTHRIL is not on sale (there is then nothing to press). */
export function buildUpgradePanel() {
  const button = upgradeButton();
  if (!button) return null;
  const price = mythrilPriceText();
  const icon = getBrandIcon();
  const embed = new EmbedBuilder()
    .setColor(UPGRADE_COLOUR)
    .setAuthor(icon ? { name: 'T.C.P MYTHRIL', iconURL: icon } : { name: 'T.C.P MYTHRIL' })
    .setTitle('💎  UPGRADE TO MYTHRIL')
    .setDescription(
      [
        '### M.A.R.S. · the Mythril Anti-Recoil System',
        price ? `# ${price.replace('.00', '').replace('/', ' / ')}` : '',
        '-# Premium included. Renews automatically. Cancel any time.',
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .addFields(
      { name: '🎯  M.A.R.S. recoil', value: 'The new recoil engine, built from the ground up.', inline: true },
      { name: '💎  Premium included', value: 'Every T.C.P Premium script and feature comes with it.', inline: true },
      { name: '🛠️  Weapon Workshop', value: 'Record each gun on your own Zen; it fires that pull for you.', inline: true },
      { name: '⚡  F.A.S.T. 2.0', value: 'Steadier micro aim, cleaner tracking, instant turns.', inline: true },
      { name: '🔁  Updates', value: 'Every new MYTHRIL build is yours the day it ships.', inline: true },
      { name: '👑  MYTHRIL role', value: 'The MYTHRIL role, plus the Elite role and hub.', inline: true },
      {
        name: '🚀  How it works',
        value: [
          "**1.** Press **Upgrade** and pay on Stripe's secure page. On Premium already? It switches your plan: you only pay the difference.",
          '**2.** The roles, your license days and the MYTHRIL script arrive by themselves; the bot DMs you.',
          '**3.** Load it on your Zen and press **Generate** here for your code.',
        ].join('\n'),
      },
    )
    .setImage(`attachment://${BANNER}`)
    .setFooter(icon ? { text: `${FOOTER_TEXT}  ·  Payments by Stripe`, iconURL: icon } : { text: `${FOOTER_TEXT}  ·  Payments by Stripe` });
  const members = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(idForGame(LICENSE_BUTTON_ID, MYTHRIL_GAME_ID)).setLabel('Generate code').setStyle(ButtonStyle.Secondary),
    premiumDownloadButton(MYTHRIL_GAME_ID, 'Download MYTHRIL').setStyle(ButtonStyle.Secondary),
  );
  return { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button), members] };
}

/** The Upgrade channel in this server: UPGRADE_CHANNEL_ID, else a text channel named "upgrade". Never creates one. */
export function upgradeChannelOf(guild: Guild | undefined): TextChannel | null {
  if (!guild) return null;
  const channel = env.UPGRADE_CHANNEL_ID
    ? guild.channels.cache.get(env.UPGRADE_CHANNEL_ID)
    : guild.channels.cache.find((c) => c.type === ChannelType.GuildText && isUpgradeChannelName(c.name));
  return channel && channel.type === ChannelType.GuildText ? channel : null;
}

/** Startup: posts (or refreshes) the Upgrade panel in its channel. Never throws. */
export async function ensureUpgradeChannel(client: Client): Promise<void> {
  try {
    const panel = buildUpgradePanel();
    if (!mythrilEnabled() || !panel) {
      logger.info('[TCP Upgrade] MYTHRIL is not on sale (STRIPE_MYTHRIL_PRICE_ID), so there is no Upgrade panel.');
      return;
    }
    const guild = client.guilds.cache.get(env.DISCORD_GUILD_ID) ?? (await client.guilds.fetch(env.DISCORD_GUILD_ID));
    await guild.channels.fetch();
    const channel = upgradeChannelOf(guild);
    if (!channel) {
      logger.info('[TCP Upgrade] No Upgrade channel (set UPGRADE_CHANNEL_ID), so the Upgrade panel was not posted.');
      return;
    }
    const signature = createHash('sha1')
      .update(JSON.stringify([panel.embeds.map((e) => e.toJSON()), panel.components.map((c) => c.toJSON()), statSync(BANNER_PATH).size]))
      .digest('hex');
    const stored = await store.read();
    const known = stored.messageId ? await channel.messages.fetch(stored.messageId).catch(() => undefined) : undefined;
    const message = known ?? (await findPanel(client, channel, UPGRADE_ID));
    if (message && stored.signature === signature) {
      logger.info('[TCP Upgrade] Upgrade panel is up to date.');
      return;
    }
    const view = { ...panel, files: [new AttachmentBuilder(BANNER_PATH, { name: BANNER })] };
    const posted = message ? await message.edit({ ...view, attachments: [] }) : await channel.send(view);
    await store.update((value) => {
      value.messageId = posted.id;
      value.signature = signature;
    });
    logger.info(`[TCP Upgrade] Upgrade panel ${message ? 'updated' : 'posted'} in #${channel.name}.`);
  } catch (error) {
    logger.error({ err: error }, '[TCP Upgrade ERROR] Could not post the Upgrade panel; check the bot can send messages and attach files there.');
  }
}
