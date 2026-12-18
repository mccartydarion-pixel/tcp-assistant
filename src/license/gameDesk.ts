import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type Client } from 'discord.js';
import { logger } from '../utils/logger.js';
import { ensurePanel } from '../bot/panels.js';
import { FOOTER_TEXT, getBrandIcon } from '../bot/embeds.js';
import { DEFAULT_GAME_ID, GAMES, idForGame, type Game, type GameId } from '../games/registry.js';
import { findGame } from '../games/gameScripts.js';
import { LICENSE_BUTTON_ID, generateButton, myLicenseButton } from './licensePanel.js';
import { bigResetButton, manageButton, paymentsEnabled, resetPriceText, storeButtons } from '../payments/stripeBilling.js';
import { premiumAvailable, premiumDownloadButton } from '../premium/premium.js';

// Each game's license desk, in its script channel under the status card: the store (what Premium has, Get Premium,
// Yearly, the free version) and the license tools (Generate code, My license, Download Premium, the big reset
// button), one message with two cards in the game's colour. Every button answers privately. A game gets a desk
// once it has a license key (LICENSE_SECRET for DayZ, LICENSE_SECRET_BF6, LICENSE_SECRET_GTA5): before that its
// codes cannot be made. LICENSE_DESKS=false keeps the one license channel instead.

interface DeskContent {
  /** One line under the title: what the script is. */
  summary: string;
  /** What T.C.P Premium has for this game. */
  premium: readonly string[];
  /** What the free version has (left out: Premium only). */
  free?: readonly string[];
  /** The script's name on the Zen, for step 1. */
  scriptName: string;
}

export const DESK_CONTENT: Record<GameId, DeskContent> = {
  dayz: {
    summary: "The all-in-one DayZ script for Cronus Zen, set up from the menu on the Zen's own screen.",
    premium: ['Weapon Workshop + Fine Tune', 'Gen 8 recoil engine with ACG', 'F.A.S.T. 2.0 aim shaping', 'Drop Roll · Instant Drop · Moonwalk', 'Rapid Fire'],
    free: ['Anti-recoil · ADS Accuracy', 'Drop Shot · Lean Spam', 'Weapon Profiles'],
    scriptName: 'T.C.P Premium',
  },
  bf6: {
    summary: "Recoil and fire control for Battlefield 6 on Cronus Zen, set up from the menu on the Zen's screen.",
    premium: ['Anti-Recoil with gun presets', 'Intelligent Rapid Fire (each gun’s RPM)', 'Jump Fire · Crouch Fire', 'Auto Run · ADS Speed', 'Primary and secondary profiles'],
    scriptName: 'T.C.P Battlefield 6',
  },
  gta5: {
    summary: 'T.C.P for GTA V on Cronus Zen, set up from the menu on the Zen’s screen.',
    premium: [],
    scriptName: 'T.C.P GTA V',
  },
  // MYTHRIL has no desk (its tools are on the Upgrade panel); this is here for completeness only.
  mythril: {
    summary: 'T.C.P MYTHRIL: M.A.R.S., the Mythril Anti-Recoil System, with Premium included.',
    premium: ['M.A.R.S. recoil engine', 'Premium included'],
    scriptName: 'T.C.P MYTHRIL',
  },
};

const bullets = (items: readonly string[]) => items.map((item) => `▸ ${item}`).join('\n');

/** The store card: what Premium has, and for another game than DayZ that one membership covers it too. */
function storeCard(game: Game): EmbedBuilder {
  const content = DESK_CONTENT[game.id];
  const icon = getBrandIcon();
  const embed = new EmbedBuilder()
    .setColor(game.colour)
    .setAuthor(icon ? { name: `T.C.P · ${game.name}`, iconURL: icon } : { name: `T.C.P · ${game.name}` })
    .setTitle(`T.C.P for ${game.name}`)
    .setDescription(
      [
        content.summary,
        ...(game.id === DEFAULT_GAME_ID ? [] : ['', `**Already Premium?** Your subscription covers ${game.name} too. Press **Generate code** below.`]),
      ].join('\n'),
    );
  if (content.premium.length > 0) embed.addFields({ name: '💎 Premium', value: bullets(content.premium), inline: true });
  if (content.free?.length) embed.addFields({ name: '🆓 Free version', value: bullets(content.free), inline: true });
  return embed;
}

/** The license card: the three steps, and what a code is for. */
function licenseCard(game: Game): EmbedBuilder {
  const content = DESK_CONTENT[game.id];
  const icon = getBrandIcon();
  const reset = paymentsEnabled()
    ? `Hit your daily limit? **RESET MY CODE** (${resetPriceText()}) lets you make a new ${game.name} code right away, or it resets by itself, free, a day after your last code.`
    : '';
  return new EmbedBuilder()
    .setColor(game.colour)
    .setTitle(`🔑 Your ${game.name} license`)
    .setDescription(
      [
        `**1.** Load ${content.scriptName} and press **X** (**A** on Xbox): your Zen shows a 5-digit number.`,
        '**2.** Press **Generate code** and type that number.',
        '**3.** Enter the 6-digit code on the Zen.',
        '',
        game.id === DEFAULT_GAME_ID
          ? 'Codes are for **Elite Supporters**. One Premium covers every T.C.P game.'
          : `${game.name} codes only open the ${game.name} script. One Premium covers every T.C.P game.`,
        ...(reset ? ['', reset] : []),
      ].join('\n'),
    )
    .setFooter(icon ? { text: FOOTER_TEXT, iconURL: icon } : { text: FOOTER_TEXT });
}

/** The desk message for this game: two cards and up to three rows of buttons (store, license, reset). */
export function buildGameDesk(game: Game) {
  const freeUrl = game.id === DEFAULT_GAME_ID ? findGame('dayz')?.downloadUrl : undefined;
  const store = [
    ...storeButtons(),
    ...(freeUrl ? [new ButtonBuilder().setURL(freeUrl).setLabel('Download Free').setEmoji('🆓').setStyle(ButtonStyle.Link)] : []),
  ];
  const manage = manageButton();
  const license = [
    generateButton(game.id),
    myLicenseButton(game.id),
    // The Premium file is DayZ's for now; another game's download comes with its own upload.
    ...(premiumAvailable(game.id) ? [premiumDownloadButton(game.id)] : []),
    ...(manage ? [manage] : []),
  ];
  const reset = bigResetButton(game.id);
  const rows = [store, license, reset ? [reset] : []]
    .filter((row) => row.length > 0)
    .map((row) => new ActionRowBuilder<ButtonBuilder>().addComponents(...row));
  return { embeds: [storeCard(game), licenseCard(game)], components: rows };
}

/** The ID the bot finds a game's desk by in its channel: its Generate code button. */
export function deskMarker(game: GameId): string {
  return idForGame(LICENSE_BUTTON_ID, game);
}

/** Posts each game's desk in its script channel, or refreshes it (postIfMissing false: refresh only). Never throws. */
export async function ensureGameDesks(client: Client, options: { postIfMissing?: boolean } = {}): Promise<void> {
  for (const game of GAMES) {
    if (!game.hasDesk) continue;
    try {
      await ensurePanel(client, game.scriptChannelId!, deskMarker(game.id), buildGameDesk(game), `${game.name} license desk`, options);
    } catch (error) {
      logger.warn({ err: error }, `[TCP License] Could not post the ${game.name} license desk`);
    }
  }
}
