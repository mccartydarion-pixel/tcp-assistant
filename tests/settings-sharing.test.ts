import { describe, expect, it } from 'vitest';

// The settings module reads the bot's environment when it loads, so give it the required values first.
process.env.DISCORD_TOKEN ??= 'test-token';
process.env.DISCORD_CLIENT_ID ??= 'test-client';
process.env.DISCORD_GUILD_ID ??= 'test-guild';
const {
  CHANGED_MARK,
  SHARE_COOLDOWN_MS,
  applyGuide,
  buildSettingsCard,
  cardVersion,
  cooldownMinutesLeft,
  groupButtonRows,
  groupModal,
  readCard,
  readSetupForm,
  settingFormLabel,
  templateDraft,
  valuesForVersion,
} = await import('../src/settings/settingsPanel.js');
const { FREE_GROUPS, PREMIUM_GROUPS, applyGroupForm, changedKeys, defaultValues, editParts, findSetting, locationOf, parseValue, settingsOf } = await import(
  '../src/settings/settingsCatalogue.js'
);

const now = 1_700_000_000_000;
const author = { name: 'Player' };

function draft(version: 'Premium' | 'Free', values: Record<string, number | string> = {}) {
  return {
    version,
    playstyle: 'Long range',
    weapon: 'Assault rifle',
    name: 'Long range M4',
    inGame: 'Vertical 3 / Horizontal 5',
    notes: '',
    values: { ...defaultValues(version), ...values },
    typed: {},
    createdAt: now,
  };
}

describe('the settings catalogue', () => {
  it("has Premium's 13 Menu 2.0 groups in the Zen's order, with their items", () => {
    expect(PREMIUM_GROUPS.map((group) => group.title)).toEqual([
      'MASTER', 'RECOIL', 'AIM', 'F.A.S.T.', 'STICK', 'ASSISTS', 'RAPID FIRE', 'LEAN SPAM', 'DROP SHOT', 'DROP ROLL', 'INSTANT DROP', 'MOONWALK', 'WORKSHOP',
    ]);
    expect(PREMIUM_GROUPS.map((group) => group.items.length)).toEqual([1, 4, 4, 5, 2, 3, 3, 4, 7, 2, 1, 6, 0]);
    expect(PREMIUM_GROUPS.find((group) => group.id === 'recoil')?.items.map((s) => s.menu)).toEqual([
      'Anti Recoil', 'Vertical Recoil', 'Horizontal Recoil', 'Turn Strength',
    ]);
    // The settings cut from Premium on 2026-11-28 are not on it.
    const premium = settingsOf('Premium').map((setting) => setting.key);
    for (const cut of ['hipFire', 'antiDeadzone', 'adsVertical', 'hipSpeed', 'calibrate']) expect(premium).not.toContain(cut);
  });

  it('puts every free setting on its own page, 1 to 26', () => {
    const pages = new Set(settingsOf('Free').map((setting) => setting.page));
    for (let page = 1; page <= 26; page += 1) if (page !== 14) expect(pages.has(page)).toBe(true); // 14 is Calibrate Recoil, an action
    expect(FREE_GROUPS.at(-1)?.info).toContain('page 27');
  });

  it("uses the script's factory defaults", () => {
    const premium = defaultValues('Premium');
    expect(premium).toMatchObject({ master: 'ON', vertical: 25, horizontal: 3, turn: 100, adsSens: 90, adsHorizontal: 100, fireSens: 100, fast: 'ON' });
    expect(premium).toMatchObject({ microPrecision: 50, deadzone: 0, rapidFire: 'OFF', rapidPress: 40, leanDirection: 'BOTH', holdTime: 700, cooldown: 1500 });
    expect(premium).toMatchObject({ stance: 'PRONE', dropRoll: 'OFF', instantDrop: 'OFF', moonwalk: 'ON', do180: 0, leftTime: 200, rightTime: 200, strafeAmount: 100 });
    const free = defaultValues('Free');
    expect(free).toMatchObject({ adsAccuracy: 'ON', precision: 0, response: 100, easing: 0, steadyHold: 0, hipFire: 0, antiDeadzone: 0, adsVertical: 100 });
    expect(free).toMatchObject({ leftTime: 180, rightTime: 180, motionIntel: 'OFF' });
    expect(findSetting('Free', 'do180')?.min).toBe(-1);
    expect(findSetting('Premium', 'do180')).toMatchObject({ min: 0, max: 2000, step: 10 });
  });

  it("keeps each label unique within a version", () => {
    for (const version of ['Premium', 'Free'] as const) {
      const labels = settingsOf(version).map((setting) => setting.label);
      expect(new Set(labels).size).toBe(labels.length);
    }
  });

  it('says where each setting is on the Zen', () => {
    expect(locationOf('Premium', 'master')).toBe('1 MASTER');
    expect(locationOf('Premium', 'vertical')).toBe('2 RECOIL · 2/4');
    expect(locationOf('Premium', 'adsHorizontal')).toBe('3 AIM · 3/4');
    expect(locationOf('Premium', 'holdTime')).toBe('9 DROP SHOT · 5/7');
    expect(locationOf('Premium', 'instantDrop')).toBe('11 INSTANT DROP');
    expect(locationOf('Premium', 'strafeAmount')).toBe('12 MOONWALK · 6/6');
    expect(locationOf('Free', 'vertical')).toBe('Page 10');
    expect(locationOf('Free', 'holdTime')).toBe('Page 8 · 5/7');
    expect(locationOf('Free', 'strafeAmount')).toBe('Page 25 · 6/6');
    expect(locationOf('Premium', 'easing')).toBe('');
  });

  it('checks values against the menu: range, step and words', () => {
    const premium = (key: string) => findSetting('Premium', key)!;
    expect(parseValue(premium('horizontal'), '-3')).toEqual({ value: -3 });
    expect(parseValue(premium('horizontal'), '51')).toEqual({ error: 'Horizontal Recoil must be between -50 and 50.' });
    expect(parseValue(premium('vertical'), '')).toEqual({ error: 'Vertical Recoil is needed.' });
    expect('error' in parseValue(premium('vertical'), '25.5')).toBe(true);
    expect(parseValue(premium('adsHorizontal'), '35')).toEqual({ value: 35 });
    expect(parseValue(premium('adsHorizontal'), '33')).toEqual({ error: 'ADS Horizontal goes in steps of 5 (like 100).' });
    expect(parseValue(premium('do180'), '1250')).toEqual({ value: 1250 });
    expect('error' in parseValue(premium('do180'), '1255')).toBe(true);
    expect(parseValue(premium('rapidFire'), 'on')).toEqual({ value: 'ON' });
    expect(parseValue(premium('stance'), 'crouch')).toEqual({ value: 'CROUCH' });
    expect(parseValue(premium('leanDirection'), 'up')).toEqual({ error: 'Direction must be BOTH or LEFT or RIGHT.' });
    expect(parseValue(findSetting('Free', 'do180')!, '-1')).toEqual({ value: -1 });
  });

  it('splits a group into forms of at most five', () => {
    const premium = editParts('Premium');
    expect(premium).toHaveLength(14);
    expect(premium.every((part) => part.items.length >= 1 && part.items.length <= 5)).toBe(true);
    expect(premium.filter((part) => part.group.id === 'drop').map((part) => [part.part, part.items.length])).toEqual([['1/2', 4], ['2/2', 3]]);
    expect(premium.filter((part) => part.group.id === 'moonwalk').map((part) => part.items.length)).toEqual([3, 3]);
    expect(editParts('Free')).toHaveLength(11);
    // Every setting is in exactly one form.
    for (const version of ['Premium', 'Free'] as const) {
      expect(editParts(version).flatMap((part) => part.items.map((s) => s.key)).sort()).toEqual(settingsOf(version).map((s) => s.key).sort());
    }
  });

  it('reads a group form, and keeps Drop Roll and Instant Drop to one at a time as the script does', () => {
    const values = defaultValues('Premium');
    const recoil = applyGroupForm('Premium', 'recoil', { antiRecoil: 'ON', vertical: '28', horizontal: '-2', turn: '60' }, values);
    expect(recoil).toEqual({ values: { ...values, vertical: 28, horizontal: -2, turn: 60 } });
    expect(applyGroupForm('Premium', 'recoil', { antiRecoil: 'ON', vertical: '128', horizontal: '0', turn: '60' }, values)).toEqual({
      error: 'Vertical Recoil must be between 0 and 100.',
    });
    const withInstant = { ...values, instantDrop: 'ON' };
    const roll = applyGroupForm('Premium', 'roll', { dropRoll: 'ON', dropRollStand: 'OFF' }, withInstant);
    expect(roll).toMatchObject({ values: { dropRoll: 'ON', instantDrop: 'OFF' } });
    expect('note' in roll && roll.note).toContain('Instant Drop was switched OFF');
    const instant = applyGroupForm('Premium', 'instant', { instantDrop: 'ON' }, { ...values, dropRoll: 'ON' });
    expect(instant).toMatchObject({ values: { dropRoll: 'OFF', instantDrop: 'ON' } });
    expect('error' in applyGroupForm('Free', 'rapid', {}, defaultValues('Free'))).toBe(true);
  });
});

describe('the settings card', () => {
  it('shows every setting of the version, grouped as on the Zen, with the changed ones marked', () => {
    const card = buildSettingsCard(draft('Premium', { vertical: 28, rapidFire: 'ON' }), author).toJSON();
    expect(card.description?.split('\n')[0]).toBe('**Premium**  ·  **Long range**  ·  **Assault rifle**');
    const groups = (card.fields ?? []).filter((field) => field.inline && field.name !== '​');
    expect(groups.map((field) => field.name)).toEqual(PREMIUM_GROUPS.map((group) => group.title));
    const recoil = groups.find((field) => field.name === 'RECOIL')?.value;
    expect(recoil).toBe(`Anti Recoil \`ON\`\nVertical \`28\` ${CHANGED_MARK}\nHorizontal \`3\`\nTurn Strength \`100\``);
    expect(groups.find((field) => field.name === 'RAPID FIRE')?.value).toContain(`Rapid Fire \`ON\` ${CHANGED_MARK}`);
    // Every setting is on it once.
    const lines = groups.flatMap((field) => field.value.split('\n'));
    expect(lines.filter((line) => /`/.test(line))).toHaveLength(settingsOf('Premium').length + 1); // + the Workshop line
    expect(card.fields?.at(-1)).toEqual({ name: 'DayZ in-game sensitivity', value: 'Vertical 3 / Horizontal 5', inline: false });
    expect(card.footer?.text).toMatch(/^T\.C\.P Premium · /);
  });

  it('fits within Discord’s embed limits on both versions', () => {
    for (const version of ['Premium', 'Free'] as const) {
      const full = { ...draft(version), notes: 'n'.repeat(500), name: 'x'.repeat(60) };
      const card = buildSettingsCard(full, author).toJSON();
      expect((card.fields ?? []).length).toBeLessThanOrEqual(25);
      const length =
        (card.title ?? '').length +
        (card.description ?? '').length +
        (card.footer?.text ?? '').length +
        (card.author?.name ?? '').length +
        (card.fields ?? []).reduce((sum, field) => sum + field.name.length + field.value.length, 0);
      expect(length).toBeLessThan(6000);
      expect((card.fields ?? []).every((field) => field.value.length <= 1024)).toBe(true);
    }
  });

  it('lays the free version out with its own groups and pages', () => {
    const card = buildSettingsCard(draft('Free', { easing: 12 }), author).toJSON();
    const names = (card.fields ?? []).map((field) => field.name);
    expect(names).toEqual(expect.arrayContaining(['ADS ACCURACY', 'AUTO MOVEMENT', 'WEAPON PROFILES']));
    expect(names).not.toContain('F.A.S.T.');
    expect(cardVersion(card.description)).toBe('Free');
  });

  it('posts the owner template as the factory defaults, nothing marked', () => {
    const card = buildSettingsCard(templateDraft('Premium', now), { name: 'T.C.P. Assistant' }).toJSON();
    expect(card.title).toBe('T.C.P Premium · Default settings');
    expect(card.description).toContain('**Premium**  ·  **Template**');
    expect(card.description).toContain('factory defaults');
    expect(JSON.stringify(card.fields)).not.toContain(CHANGED_MARK);
    expect(cardVersion(card.description)).toBe('Premium');
  });
});

describe('How to apply', () => {
  it("lists only what a card changed, with each value's group and item", () => {
    const card = buildSettingsCard(draft('Premium', { vertical: 28, holdTime: 900, instantDrop: 'ON' }), author).toJSON();
    const guide = applyGuide(card.fields ?? [], card.description);
    expect(guide.split('\n').filter((line) => line.startsWith('`'))).toEqual([
      '`2 RECOIL · 2/4` Vertical Recoil → **28**',
      '`9 DROP SHOT · 5/7` Hold Time ms → **900**',
      '`11 INSTANT DROP` Instant Drop → **ON**',
    ]);
    expect(guide).toContain('Everything else on the card is the default.');
    expect(guide).toContain('hold L1 + R1 + X for 2 seconds');
    expect(guide).toContain('Vertical 3 / Horizontal 5');
    expect(guide).toContain('L1/R1 (LB/RB) the item');
  });

  it('maps every setting on a template card, and says a card with nothing changed is the factory defaults', () => {
    const plain = buildSettingsCard(draft('Premium'), author).toJSON();
    expect(applyGuide(plain.fields ?? [], plain.description)).toContain('**This card is the factory defaults.**');
    const card = buildSettingsCard(templateDraft('Free', now), author).toJSON();
    const guide = applyGuide(card.fields ?? [], card.description);
    expect(guide).toContain('**Where every setting is** (with its factory default):');
    const lines = guide.split('\n').filter((line) => line.startsWith('`'));
    expect(lines).toHaveLength(settingsOf('Free').length);
    expect(lines[0]).toBe('`Page 1` Master Controls → **ON**');
    expect(lines).toContain('`Page 8 · 7/7` Stance → **PRONE**');
    expect(guide).toContain('It keeps your Weapon Profiles.');
    expect(guide.length).toBeLessThan(4096);
    const premium = buildSettingsCard(templateDraft('Premium', now), author).toJSON();
    const premiumGuide = applyGuide(premium.fields ?? [], premium.description);
    expect(premiumGuide.split('\n').filter((line) => line.startsWith('`'))).toHaveLength(settingsOf('Premium').length);
    expect(premiumGuide).toContain('`12 MOONWALK · 3/6` Do 180 → **0**');
    expect(premiumGuide.length).toBeLessThan(4096);
    expect(guide).not.toContain('Made with a DayZ in-game aiming sensitivity of **Any');
  });

  it('gives a free card its page numbers', () => {
    const card = buildSettingsCard(draft('Free', { vertical: 30, leanTime: 250 }), author).toJSON();
    const lines = applyGuide(card.fields ?? [], card.description).split('\n').filter((line) => line.startsWith('`'));
    expect(lines).toEqual(['`Page 7 · 4/4` Lean Time ms → **250**', '`Page 10` Vertical Recoil → **30**']);
  });

  it('still reads the cards posted before every setting was on them', () => {
    const old = [
      { name: 'ANTI-RECOIL', value: '​' },
      { name: 'Vertical', value: '`28`' },
      { name: 'Turn Strength', value: '`40`' },
      { name: 'F.A.S.T. 2.0', value: '​' },
      { name: 'Micro Precision', value: '`35`' },
      { name: '​', value: '​' },
      { name: 'DayZ in-game sensitivity', value: 'V3 / H5' },
    ];
    expect(readCard(old).full).toBe(false);
    const lines = applyGuide(old, '**Premium**  ·  **Long range**').split('\n').filter((line) => line.startsWith('`'));
    expect(lines).toEqual([
      '`2 RECOIL · 2/4` Vertical Recoil → **28**',
      '`2 RECOIL · 4/4` Turn Strength → **40**',
      '`4 F.A.S.T. · 2/5` Micro Precision → **35**',
    ]);
    // An untagged card is read by its settings: Easing is the free version's.
    const free = applyGuide([{ name: 'Vertical', value: '`26`' }, { name: 'Easing', value: '`12`' }], '**Long range**');
    expect(free).toContain('`Page 23` Easing → **12**');
    // With only settings both versions have, both places are given.
    expect(applyGuide([{ name: 'Vertical', value: '`26`' }], null)).toContain('`Premium 2 RECOIL · 2/4 · Free Page 10` Vertical Recoil → **26**');
    expect(applyGuide([])).toBe('This card has no values to apply.');
  });
});

describe('the share wizard', () => {
  it('needs a name and the in-game sensitivity', () => {
    expect(readSetupForm({ name: ' M4 ', inGame: ' V3 ', notes: ' x ' })).toEqual({ name: 'M4', inGame: 'V3', notes: 'x' });
    expect('error' in readSetupForm({ name: '', inGame: 'V3', notes: '' })).toBe(true);
    expect('error' in readSetupForm({ name: 'M4', inGame: ' ', notes: '' })).toBe(true);
  });

  it('starts a version at its defaults and keeps what both versions share', () => {
    const premium = { ...defaultValues('Premium'), vertical: 31, microPrecision: 70 };
    const free = valuesForVersion('Free', premium, 'Premium');
    expect(valuesForVersion('Free', premium)).toEqual(defaultValues('Free'));
    expect(free.vertical).toBe(31);
    expect(free.leftTime).toBe(180);
    expect(free).not.toHaveProperty('microPrecision');
    expect(changedKeys('Free', free)).toEqual(['vertical']);
  });

  it('builds a valid form for every group of both versions', () => {
    for (const version of ['Premium', 'Free'] as const) {
      for (const part of editParts(version)) {
        const json = groupModal(version, part, defaultValues(version)).toJSON();
        expect(json.title.length).toBeLessThanOrEqual(45);
        expect(json.components).toHaveLength(part.items.length);
      }
      for (const setting of settingsOf(version)) {
        const { label, description } = settingFormLabel(setting);
        expect(label.length).toBeLessThanOrEqual(45);
        expect(description.length).toBeLessThanOrEqual(100);
      }
    }
    const drop = editParts('Premium').find((part) => part.id === 'drop-2')!;
    const json = groupModal('Premium', drop, { ...defaultValues('Premium'), stance: 'CROUCH' }, { cooldown: '99999' }).toJSON() as unknown as {
      components: { component: { custom_id: string; value?: string; options?: { value: string; default?: boolean }[] } }[];
    };
    const cooldown = json.components.find((row) => row.component.custom_id === 'cooldown')!.component;
    expect(cooldown.value).toBe('99999');
    const stance = json.components.find((row) => row.component.custom_id === 'stance')!.component;
    expect(stance.options?.find((option) => option.default)?.value).toBe('CROUCH');
  });

  it('puts the group buttons in rows of five and highlights the changed groups', () => {
    const rows = groupButtonRows('Premium', { ...defaultValues('Premium'), vertical: 30 });
    expect(rows).toHaveLength(3);
    const buttons = rows.flatMap((row) => row.toJSON().components) as { label: string; style: number }[];
    expect(buttons).toHaveLength(14);
    expect(buttons.find((button) => button.label === 'RECOIL')?.style).toBe(1); // Primary
    expect(buttons.find((button) => button.label === 'AIM')?.style).toBe(2); // Secondary
    expect(buttons.map((button) => button.label)).toContain('DROP SHOT 2/2');
  });

  it('limits each member to one share every ten minutes', () => {
    expect(cooldownMinutesLeft(undefined, now)).toBe(0);
    expect(cooldownMinutesLeft(now - 60_000, now)).toBe(9);
    expect(cooldownMinutesLeft(now - SHARE_COOLDOWN_MS, now)).toBe(0);
  });
});
