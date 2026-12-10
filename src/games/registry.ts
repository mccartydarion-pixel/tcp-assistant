import { env } from '../config/env.js';
import { computeLicenseCode, parseLicenseKey, type LicenseKey, type LicenseTier } from '../license/licenseCode.js';

/**
 * Every game T.C.P has a script for. One Premium membership covers them all; each game's script has its own
 * license key, so a code made for one game never unlocks another. To add a game, add it here.
 */
export type GameId = 'dayz' | 'bf6' | 'gtav';

export class Game {
  constructor(
    /** Stored with every code and Premium file; never change it once used. */
    readonly id: GameId,
    readonly name: string,
    /** The game's colour on its cards. */
    readonly colour: number,
    /** The environment variable holding this game's license key. */
    private readonly secret: () => string | undefined,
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
}

/** The game every record made before there were other games belongs to. */
export const DEFAULT_GAME_ID: GameId = 'dayz';

export const GAMES: readonly Game[] = [
  new Game('dayz', 'DayZ', 0xe8352b, () => env.LICENSE_SECRET),
  new Game('bf6', 'Battlefield 6', 0x4c9bff, () => env.LICENSE_SECRET_BF6),
  new Game('gtav', 'GTA V', 0x57c84d, () => env.LICENSE_SECRET_GTAV),
];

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
