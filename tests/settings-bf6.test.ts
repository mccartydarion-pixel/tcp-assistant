import { describe, expect, it } from 'vitest';

// Battlefield 6 on the settings cards (2026-12-10): its one list menu, five slots, the weapon list.
process.env.DISCORD_TOKEN ??= 'test-token';
process.env.DISCORD_CLIENT_ID ??= 'test-client';
process.env.DISCORD_GUILD_ID ??= 'test-guild';
const { CHANGED_MARK, applyGuide, buildSettingsCard, cardVersion, groupButtonRows, groupModal, readSetupForm, templateDraft, valuesForVersion } =
  await import('../src/settings/settingsPanel.js');
const { BF6_GROUPS, BF6_GUNS, applyGroupForm, defaultValues, editParts, findSetting, locationOf, parseValue, settingsOf } = await import(
  '../src/settings/settingsCatalogue.js'
);

const now = 1_700_000_000_000;
const author = { name: 'Player' };
const BF6 = 'Battlefield 6' as const;

function draft(values: Record<string, number | string> = {}) {
  return {
    version: BF6,
    playstyle: 'Mid range',
    weapon: 'Carbine',
    name: 'Mid range M4A1',
    inGame: 'Aim 40 / ADS 100%',
    notes: '',
    values: { ...defaultValues(BF6), ...values },
    typed: {},
    createdAt: now,
  };
}

describe('the Battlefield 6 catalogue', () => {
  it('has the script’s defaults and ranges', () => {
    const values = defaultValues(BF6);
    for (const slot of ['p1', 'p2', 'p3', 'p4', 'p5']) {
      expect(values[`${slot}Rpm`]).toBe(750);
      expect(values[`${slot}Irf`]).toBe('OFF');
      expect(values[`${slot}Ar`]).toBe('ON');
      expect(values[`${slot}V`]).toBe(20);
      expect(values[`${slot}H`]).toBe(0);
    }
    expect(values.p1Gun).toBe('MANUAL');
    expect(values.p2Gun).toBe('MANUAL');
    expect(values.p3Gun).toBeUndefined(); // only PRIMARY and SECONDARY have the weapon list
    expect(values).toMatchObject({ jumpFire: 'OFF', crouchFire: 'OFF', autoRun: 'ON', adsSpeed: 100, swapTo: 'SECONDARY' });
    expect(findSetting(BF6, 'p1Rpm')).toMatchObject({ min: 300, max: 1200 });
    expect(findSetting(BF6, 'p3H')).toMatchObject({ min: -50, max: 50 });
    expect(findSetting(BF6, 'adsSpeed')).toMatchObject({ min: 25, max: 100, step: 5 });
    expect(BF6_GUNS).toHaveLength(44);
    expect(new Set(settingsOf(BF6).map((setting) => setting.label)).size).toBe(settingsOf(BF6).length);
  });

  it('reads a weapon however it is typed, and refuses one the Zen does not list', () => {
    const gun = findSetting(BF6, 'p1Gun')!;
    expect(parseValue(gun, 'm4a1')).toEqual({ value: 'M4A1' });
    expect(parseValue(gun, ' kts100 mk8 ')).toEqual({ value: 'KTS100 MK8' });
    expect(parseValue(gun, 'manual')).toEqual({ value: 'MANUAL' });
    expect(parseValue(gun, 'AK-47')).toHaveProperty('error');
    expect(parseValue(findSetting(BF6, 'adsSpeed')!, '62')).toHaveProperty('error');
    expect(parseValue(findSetting(BF6, 'p2Rpm')!, '1300')).toHaveProperty('error');
  });

  it('says where each setting is', () => {
    expect(locationOf(BF6, 'p1V')).toBe('Slot PRIMARY');
    expect(locationOf(BF6, 'p4Irf')).toBe('Slot PROFILE 4');
    expect(locationOf(BF6, 'crouchFire')).toBe('Any slot');
  });
});

describe('a Battlefield 6 card', () => {
  it('shows every slot and setting, with the changed ones marked', () => {
    const card = buildSettingsCard(draft({ p1Gun: 'M4A1', p1V: 26, crouchFire: 'ON' }), author).toJSON();
    expect(card.description?.split('\n')[0]).toBe('**Battlefield 6**  ·  **Mid range**  ·  **Carbine**');
    expect(cardVersion(card.description)).toBe(BF6);
    const groups = (card.fields ?? []).filter((field) => field.inline && field.name !== '​');
    expect(groups.map((field) => field.name)).toEqual(BF6_GROUPS.map((group) => group.title));
    expect(groups[0].value).toBe(
      `Gun \`M4A1\` ${CHANGED_MARK}\nFire Rate \`750\`\nRapid Fire \`OFF\`\nAnti-Recoil \`ON\`\nVertical \`26\` ${CHANGED_MARK}\nHorizontal \`0\``,
    );
    expect(groups.at(-1)?.value).toContain(`Crouch Fire \`ON\` ${CHANGED_MARK}`);
    expect(card.fields?.at(-1)).toEqual({ name: 'Battlefield 6 in-game sensitivity', value: 'Aim 40 / ADS 100%', inline: false });
    expect(card.footer?.text).toBe('T.C.P Battlefield 6 · Values assume a similar Battlefield 6 sensitivity. Tune one setting at a time.');
    expect(JSON.stringify(card).length).toBeLessThan(6000);
  });

  it('How to apply names the slot of each change', () => {
    const card = buildSettingsCard(draft({ p1Gun: 'M4A1', p1V: 26, p3H: -4, adsSpeed: 80 }), author).toJSON();
    const guide = applyGuide(card.fields ?? [], card.description);
    expect(guide.split('\n').filter((line) => line.startsWith('`'))).toEqual([
      '`Slot PRIMARY` Gun → **M4A1**',
      '`Slot PRIMARY` Vertical → **26**',
      '`Slot PROFILE 3` Horizontal → **-4**',
      '`Any slot` ADS Speed → **80**',
    ]);
    expect(guide).toContain('one list');
    expect(guide).toContain('Made for **T.C.P Battlefield 6**');
    expect(guide).toContain('Battlefield 6 in-game aiming sensitivity of **Aim 40 / ADS 100%**');
    expect(guide).toContain('for all five slots');
  });

  it('a template card lists every setting', () => {
    const card = buildSettingsCard(templateDraft(BF6, now), author).toJSON();
    const guide = applyGuide(card.fields ?? [], card.description);
    expect(guide.split('\n').filter((line) => line.startsWith('`'))).toHaveLength(settingsOf(BF6).length);
    expect(guide.length).toBeLessThan(4096);
  });
});

describe('the Battlefield 6 forms', () => {
  it('splits the six-row slots in two and fits the buttons in two rows', () => {
    const parts = editParts(BF6);
    expect(parts.map((part) => part.id)).toEqual(['p1-1', 'p1-2', 'p2-1', 'p2-2', 'p3', 'p4', 'p5', 'shared']);
    expect(parts.every((part) => part.items.length <= 5)).toBe(true);
    expect(groupButtonRows(BF6, defaultValues(BF6))).toHaveLength(2);
  });

  it('types the Gun in a box (the list is longer than a pick list holds) and reads it back', () => {
    const part = editParts(BF6)[0];
    const modal = groupModal(BF6, part, defaultValues(BF6)).toJSON();
    const json = JSON.stringify(modal);
    expect(json).toContain('"custom_id":"p1Gun"');
    expect(json).not.toContain('"options":[{"label":"MANUAL"');
    const result = applyGroupForm(BF6, part.id, { p1Gun: 'sg 553r', p1Rpm: '720', p1Irf: 'ON' }, defaultValues(BF6));
    expect(result).toMatchObject({ values: { p1Gun: 'SG 553R', p1Rpm: 720, p1Irf: 'ON' } });
  });

  it('asks for the Battlefield 6 sensitivity, and keeps what both versions share when switching', () => {
    expect(readSetupForm({ name: 'X', inGame: ' ', notes: '' }, BF6)).toEqual({
      error: 'Add your Battlefield 6 in-game aiming sensitivity. The values only work with it.',
    });
    const fromPremium = valuesForVersion(BF6, { ...defaultValues('Premium'), autoRun: 'OFF', vertical: 30 }, 'Premium');
    expect(fromPremium.autoRun).toBe('OFF');
    expect(fromPremium.p1V).toBe(20);
  });
});
