import { env } from '../config/env.js';
import { computeLicenseCode, parseLicenseKey, type LicenseKey, type LicenseTier } from '../license/licenseCode.js';
import { scriptOf } from '../scripts/scriptStatusRules.js';

/**
 * Every game T.C.P has a script for. One Premium membership covers them all; each game's script has its own
 * license key, so a code made for one game never unlocks another. A game's license tools live in its script
 * channel (the one its status card is in). To add a game, add it here and to SCRIPTS in scriptStatusRules.ts.
 */
export type GameId = 'dayz' | 'bf6' | 'gta5' | 'mythril';

export class Game {
  constructor(
    /** Stored with every code and Premium file, and in button IDs: never change it once used. */
    readonly id: GameId,
    readonly name: string,
    /** The game's colour on its cards. */
    readonly colour: number,
    /** The environment variable holding this game's license key. */
    private readonly secret: () => string | undefined,
    /**
     * Sold on its own rather than part of Premium (T.C.P MYTHRIL): its file and codes are for its own role only,
     * it is never sent to Premium members, and its tools live on the Upgrade panel instead of a script channel.
     */
    readonly addOn = false,
  ) {}

  /** This game's license key, or null when it is not set (or malformed): then no codes can be made for it. */
  licenseKey(): LicenseKey | null {
    return parseLicenseKey(this.secret());
  }

  get hasLicenseKey(): boolean {
    return this.licenseKey() !== null;
  }

  /** The code that unlocks this game's script on the Zen showing this number, or null without a key. */
  codeFor(challenge: number, tier: LicenseTier): number | null {
    const key = this.licenseKey();
    return key ? computeLicenseCode(challenge, key, tier) : null;
  }

  /** Where this game's Premium file is kept (DayZ keeps the key it had before there were other games). */
  get premiumFileKey(): string {
    return this.id === DEFAULT_GAME_ID ? 'release' : `release:${this.id}`;
  }

  /** The product's name on cards and DMs: "T.C.P Premium" for DayZ (as it always was), "T.C.P Battlefield 6" otherwise. */
  get premiumName(): string {
    return this.id === DEFAULT_GAME_ID ? 'T.C.P Premium' : `T.C.P ${this.name}`;
  }

  /** The scrambled release the owner uploads with /tcp release, as its build tool names it. */
  get releaseFileName(): string {
    return this.id === DEFAULT_GAME_ID ? 'T.C.P Premium.gpc' : `T.C.P ${this.name} Premium.gpc`;
  }

  /**
   * The words the game's build tool writes in the first line of its scrambled release ("T.C.P BATTLEFIELD 6"), by
   * which an upload is checked to be for this game. DayZ's release has no such line; a DayZ upload must carry no
   * other game's.
   */
  get releaseHeader(): string | null {
    return this.id === DEFAULT_GAME_ID ? null : `T.C.P ${this.name.toUpperCase()}`;
  }

  /** The game's script channel, where its status card and license tools are. */
  get scriptChannelId(): string | undefined {
    if (this.addOn) return env.UPGRADE_CHANNEL_ID;
    return scriptOf(this.id)?.channelId;
  }

  /** Whether this game's license tools are posted in its script channel: desks on, a key, and a channel. */
  get hasDesk(): boolean {
    return !this.addOn && desksEnabled() && this.hasLicenseKey && Boolean(this.scriptChannelId);
  }
}

/** The game every record made before there were other games belongs to. */
export const DEFAULT_GAME_ID: GameId = 'dayz';

export const GAMES: readonly Game[] = [
  new Game('dayz', 'DayZ', 0xe8352b, () => env.LICENSE_SECRET),
  new Game('bf6', 'Battlefield 6', 0x4c9bff, () => env.LICENSE_SECRET_BF6),
  new Game('gta5', 'GTA V', 0x57c84d, () => env.LICENSE_SECRET_GTA5),
  new Game('mythril', 'MYTHRIL', 0x266eff, () => env.LICENSE_SECRET_MYTHRIL, true),
];

/** T.C.P MYTHRIL, the add-on sold on the Upgrade panel. */
export const MYTHRIL_GAME_ID: GameId = 'mythril';

export function isGameId(value: string): value is GameId {
  return GAMES.some((game) => game.id === value);
}

export function gameById(id: GameId): Game {
  const game = GAMES.find((candidate) => candidate.id === id);
  if (!game) throw new Error(`Unknown game ${id}`);
  return game;
}

export function defaultGame(): Game {
  return gameById(DEFAULT_GAME_ID);
}

/** Whether each game's license tools live in its script channel (LICENSE_DESKS, on unless "false"). */
export function desksEnabled(): boolean {
  return env.LICENSE_DESKS !== 'false';
}

/**
 * Where a member is sent to press Generate for this game; every message that sends members to their code links
 * here. For DayZ, the one license channel while LICENSE_CHANNEL_ID is still set (everyone can see it, and its
 * panel keeps working); otherwise the game's script channel, when it has a desk there. A script channel is seen
 * only by members who joined that game's community.
 */
export function licenseChannelId(game: GameId = DEFAULT_GAME_ID): string | undefined {
  if (game === DEFAULT_GAME_ID && env.LICENSE_CHANNEL_ID) return env.LICENSE_CHANNEL_ID;
  const found = gameById(game);
  // MYTHRIL's Generate and Download buttons are on the Upgrade panel.
  if (found.addOn) return found.hasLicenseKey ? found.scriptChannelId : undefined;
  return found.hasDesk ? found.scriptChannelId : undefined;
}

/**
 * The game a button ID is for: the base ID alone is DayZ (the buttons from before there were other games),
 * "<base>:<game>" that game. Null when the ID is not this button's, or names no game.
 */
export function gameOfId(customId: string, base: string): GameId | null {
  if (customId === base) return DEFAULT_GAME_ID;
  if (!customId.startsWith(`${base}:`)) return null;
  const game = customId.slice(base.length + 1);
  return isGameId(game) ? game : null;
}

/** The button ID for this game: "<base>:<game>". */
export function idForGame(base: string, game: GameId): string {
  return `${base}:${game}`;
}
