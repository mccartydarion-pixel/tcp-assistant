import { describe, expect, it } from 'vitest';

// Made-up keys for tests only. The real keys live in the bot's environment variables.
process.env.DISCORD_TOKEN ??= 'test-token';
process.env.DISCORD_CLIENT_ID ??= 'test-client';
process.env.DISCORD_GUILD_ID ??= 'test-guild';
process.env.LICENSE_SECRET = '1234,5678,2345,6789,3456,7890';
process.env.LICENSE_SECRET_BF6 = '4321,8765,5432,9876,6543,1098';
delete process.env.LICENSE_SECRET_GTA5;
const { GAMES, DEFAULT_GAME_ID, defaultGame, gameById, isGameId } = await import('../src/games/registry.js');
const { computeLicenseCode, parseLicenseKey } = await import('../src/license/licenseCode.js');

describe('the games', () => {
  it('lists DayZ, Battlefield 6, GTA V and MYTHRIL (sold on its own), DayZ first and the default', () => {
    expect(GAMES.map((game) => [game.id, game.name, game.addOn])).toEqual([
      ['dayz', 'DayZ', false],
      ['bf6', 'Battlefield 6', false],
      ['gta5', 'GTA V', false],
      ['mythril', 'MYTHRIL', true],
    ]);
    expect(DEFAULT_GAME_ID).toBe('dayz');
    expect(defaultGame().name).toBe('DayZ');
    expect(isGameId('bf6')).toBe(true);
    expect(isGameId('rust')).toBe(false);
    expect(() => gameById('rust' as never)).toThrow(/Unknown game/);
  });

  it('gives each game its own key, so a code for one game never unlocks another', () => {
    const dayz = gameById('dayz');
    const bf6 = gameById('bf6');
    expect(dayz.codeFor(54256, 5)).toBe(computeLicenseCode(54256, parseLicenseKey(process.env.LICENSE_SECRET)!, 5));
    expect(bf6.codeFor(54256, 5)).toBe(computeLicenseCode(54256, parseLicenseKey(process.env.LICENSE_SECRET_BF6)!, 5));
    expect(bf6.codeFor(54256, 5)).not.toBe(dayz.codeFor(54256, 5));
    // No key set: no codes for that game.
    expect(gameById('gta5').hasLicenseKey).toBe(false);
    expect(gameById('gta5').codeFor(54256, 5)).toBeNull();
  });

  it('keeps DayZ Premium file where it always was, and each other game in its own place', () => {
    expect(GAMES.map((game) => game.premiumFileKey)).toEqual(['release', 'release:bf6', 'release:gta5', 'release:mythril']);
  });
});
