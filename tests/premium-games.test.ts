import { describe, expect, it } from 'vitest';

// These modules read the bot's environment when they load, so give them the values they need first.
process.env.DISCORD_TOKEN ??= 'test-token';
process.env.DISCORD_CLIENT_ID ??= 'test-client';
process.env.DISCORD_GUILD_ID ??= 'test-guild';
const { PREMIUM_DOWNLOAD_ID, checkRelease, premiumDownloadButton, premiumFileMessage, whatsNewEmbed } = await import('../src/premium/premium.js');
const { releaseCard } = await import('../src/premium/releaseAlerts.js');
const { gameById, gameOfId } = await import('../src/games/registry.js');

const body = Array.from({ length: 80 }, (_, index) => `define z${index.toString(16)} = ${index};`).join('\n') + '\nmain {\nset_val(PS4_R2, 100);\n}\n';
const dayz = body;
const bf6 = '/* T.C.P BATTLEFIELD 6 Gen 1 - Tactical Competitive Pro for Battlefield 6 (scrambled Premium build) */\n' + body;

describe('one Premium file per game', () => {
  it('names each game’s release and the line that tells them apart', () => {
    expect(gameById('dayz').releaseFileName).toBe('T.C.P Premium.gpc');
    expect(gameById('bf6').releaseFileName).toBe('T.C.P Battlefield 6 Premium.gpc');
    expect(gameById('dayz').releaseHeader).toBeNull();
    expect(gameById('bf6').releaseHeader).toBe('T.C.P BATTLEFIELD 6');
    expect(gameById('dayz').premiumName).toBe('T.C.P Premium');
    expect(gameById('bf6').premiumName).toBe('T.C.P Battlefield 6');
  });

  it('takes each game’s scrambled release for that game only', () => {
    expect(checkRelease('T.C.P Premium.gpc', dayz)).toEqual({ ok: true });
    expect(checkRelease('T.C.P Battlefield 6 Premium.gpc', bf6, 'bf6')).toEqual({ ok: true });
    const wrongWay = checkRelease('T.C.P Battlefield 6 Premium.gpc', bf6, 'dayz');
    expect(wrongWay.ok).toBe(false);
    if (!wrongWay.ok) expect(wrongWay.reason).toContain('Battlefield 6 script, not the DayZ one');
    const otherWay = checkRelease('T.C.P Premium.gpc', dayz, 'bf6');
    expect(otherWay.ok).toBe(false);
    if (!otherWay.ok) expect(otherWay.reason).toContain('DayZ script, not the Battlefield 6 one');
  });

  it('refuses a readable Battlefield 6 build, which carries the key', () => {
    const readable = checkRelease('T.C.P Battlefield 6 Premium (readable).gpc', bf6 + 'define LICENSE_KEY_A1 = 1234;\n', 'bf6');
    expect(readable.ok).toBe(false);
    if (!readable.ok) expect(readable.reason).toContain('T.C.P Battlefield 6 Premium.gpc');
  });

  it('gives each game its own Download Premium, the old ID staying DayZ’s', () => {
    expect(premiumDownloadButton().toJSON()).toMatchObject({ custom_id: PREMIUM_DOWNLOAD_ID, label: 'Download Premium' });
    expect(premiumDownloadButton('bf6').toJSON()).toMatchObject({ custom_id: `${PREMIUM_DOWNLOAD_ID}:bf6` });
    expect(gameOfId(PREMIUM_DOWNLOAD_ID, PREMIUM_DOWNLOAD_ID)).toBe('dayz');
    expect(gameOfId(`${PREMIUM_DOWNLOAD_ID}:bf6`, PREMIUM_DOWNLOAD_ID)).toBe('bf6');
  });

  it('names the game on the DM, the notes and the Elite Hub card', () => {
    const dm = premiumFileMessage({ fileName: 'T.C.P Battlefield 6 Premium.gpc', content: Buffer.from(bf6) }, '42', 'bf6');
    const embed = dm.embeds[0]!.toJSON();
    expect(embed.title).toBe('Your T.C.P Battlefield 6 script');
    expect(embed.description).toContain('<#42>');
    expect(embed.description).toContain('your own Battlefield 6 code');
    expect(premiumFileMessage({ fileName: 'T.C.P Premium.gpc', content: Buffer.from(dayz) }).embeds[0]!.toJSON().title).toBe('Your T.C.P Premium script');
    expect(whatsNewEmbed('Faster swaps', undefined, 'bf6')!.toJSON().title).toBe("What's new in T.C.P Battlefield 6");

    const card = releaseCard({ game: 'bf6', notes: 'First release', fileName: 'T.C.P Battlefield 6 Premium.gpc', uploadedAt: Date.UTC(2026, 11, 12) });
    expect(card.embeds[0]!.toJSON().title).toBe('🚀 T.C.P Battlefield 6 updated');
    expect((card.components[0]!.toJSON().components[0] as { custom_id: string }).custom_id).toBe(`${PREMIUM_DOWNLOAD_ID}:bf6`);
    const old = releaseCard({ notes: '', fileName: 'T.C.P Premium.gpc', uploadedAt: Date.UTC(2026, 11, 12) });
    expect(old.embeds[0]!.toJSON().title).toBe('🚀 T.C.P Premium updated');
    expect((old.components[0]!.toJSON().components[0] as { custom_id: string }).custom_id).toBe(PREMIUM_DOWNLOAD_ID);
  });
});
