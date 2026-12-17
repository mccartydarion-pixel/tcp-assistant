// Every setting a player can set on the Zen, per version, with the script's own defaults and ranges.
//
// Premium is laid out as its Menu 2.0 groups (13, in the order LEFT/RIGHT steps through them; L1/R1 steps the items
// of a group). The free version keeps its 27 numbered pages. Defaults are what a factory reset gives (the debug
// script's factory_reset_settings() and its DEFAULT_* defines, checked 2026-12-01); ranges and steps are the menu's.
// Labels are unique within a version and match the field names of the cards posted before this layout, so those
// cards still get a How to apply guide.
//
// Battlefield 6 (2026-12-10) is its own version: its one list menu, as tools/check_bf6.py's DEFAULTS and RANGE and
// the script's defines have it (T.C.P_Battlefield6_Gen1_Licensed.gpc). Its five slots each have the same rows, so
// their labels carry the slot ("PRIMARY · Vertical") and the card's line the row alone (short).

export const VERSIONS = ['Premium', 'Free', 'Battlefield 6'] as const;
export type Version = (typeof VERSIONS)[number];
export type SettingValue = number | string;

/** The game a version is for. */
export const GAME_OF: Record<Version, string> = { Premium: 'DayZ', Free: 'DayZ', 'Battlefield 6': 'Battlefield 6' };
/** How a version is named where the game is not obvious (the version pick). */
export const VERSION_LABEL: Record<Version, string> = { Premium: 'DayZ Premium', Free: 'DayZ Free', 'Battlefield 6': 'Battlefield 6 Premium' };

export interface SettingDef {
  key: string;
  /** The name on the card. */
  label: string;
  /** The name on the Zen's menu. */
  menu: string;
  kind: 'toggle' | 'number' | 'choice';
  /** The name on the card's line, where the group's title already says where it is (Battlefield 6's slots). */
  short?: string;
  def: SettingValue;
  min?: number;
  max?: number;
  /** The menu's step; a value must be on it (counted from min). */
  step?: number;
  choices?: readonly string[];
  /** Free version only: the menu page (1-based), and on a page with several items the item's position, "5/7". */
  page?: number;
  pageItem?: string;
  /** A short hint for the edit form. */
  hint?: string;
}

export interface SettingGroup {
  id: string;
  /** As on the Zen: the Menu 2.0 group's header on Premium. */
  title: string;
  items: SettingDef[];
  /** A group with nothing to share (the Workshop, the Weapon Profiles): shown on the card as this line. */
  info?: string;
}

const ON_OFF = ['ON', 'OFF'] as const;

function toggle(key: string, label: string, def: 'ON' | 'OFF', menu = label): SettingDef {
  return { key, label, menu, kind: 'toggle', def, choices: ON_OFF };
}

function number(key: string, label: string, def: number, min: number, max: number, extra: Partial<SettingDef> = {}): SettingDef {
  return { key, label, menu: label, kind: 'number', def, min, max, ...extra };
}

function choice(key: string, label: string, def: string, choices: readonly string[]): SettingDef {
  return { key, label, menu: label, kind: 'choice', def, choices };
}

function onPage<T extends SettingDef>(page: number, setting: T, pageItem?: string): T {
  return { ...setting, page, ...(pageItem ? { pageItem } : {}) };
}

export const PREMIUM_GROUPS: SettingGroup[] = [
  { id: 'master', title: 'MASTER', items: [toggle('master', 'Master', 'ON', 'Master Controls')] },
  {
    id: 'recoil',
    title: 'RECOIL',
    items: [
      toggle('antiRecoil', 'Anti Recoil', 'ON'),
      number('vertical', 'Vertical', 25, 0, 100, { menu: 'Vertical Recoil' }),
      number('horizontal', 'Horizontal', 3, -50, 50, { menu: 'Horizontal Recoil' }),
      number('turn', 'Turn Strength', 100, 0, 100),
    ],
  },
  {
    id: 'aim',
    title: 'AIM',
    items: [
      number('adsProfile', 'ADS Profile', 1, 1, 2, { hint: 'The values below are this profile’s.' }),
      number('adsSens', 'ADS Sens', 90, 0, 100),
      number('adsHorizontal', 'ADS Horizontal', 100, 25, 100, { step: 5, hint: 'Left/right ADS aim only.' }),
      number('fireSens', 'Fire Sens', 100, 20, 100, { hint: 'Aim speed while firing; 100 is off.' }),
    ],
  },
  {
    id: 'fast',
    title: 'F.A.S.T.',
    items: [
      toggle('fast', 'F.A.S.T.', 'ON'),
      number('microPrecision', 'Micro Precision', 50, 0, 100),
      number('trackResponse', 'Track Response', 50, 0, 100),
      number('turnRelease', 'Turn Release', 50, 0, 100),
      number('recoverySpeed', 'Recovery Speed', 50, 0, 100),
    ],
  },
  { id: 'stick', title: 'STICK', items: [number('deadzone', 'Deadzone', 0, 0, 30), toggle('hairTriggers', 'Hair Triggers', 'OFF')] },
  {
    id: 'assists',
    title: 'ASSISTS',
    items: [toggle('autoRun', 'Auto Run', 'ON'), toggle('autoAim', 'Automatic Aim', 'ON'), toggle('followLean', 'Follow Lean', 'ON'), toggle('handsFreeRun', 'Hands-Free Run', 'OFF')],
  },
  {
    id: 'rapid',
    title: 'FIRE MODS',
    items: [
      toggle('rapidFire', 'Rapid Fire', 'OFF'),
      number('rapidPress', 'Press ms', 40, 20, 200, { step: 5 }),
      number('rapidRelease', 'Release ms', 40, 20, 200, { step: 5 }),
      toggle('crouchSpam', 'Crouch Spam', 'OFF'),
      number('crouchMs', 'Crouch ms', 300, 150, 1000, { step: 10 }),
    ],
  },
  {
    id: 'lean',
    title: 'LEAN SPAM',
    items: [
      toggle('leanSpam', 'Lean Spam', 'OFF'),
      toggle('leanFireOnly', 'Fire Only', 'ON'),
      choice('leanDirection', 'Direction', 'BOTH', ['BOTH', 'LEFT', 'RIGHT']),
      number('leanTime', 'Lean Time ms', 200, 80, 600),
    ],
  },
  {
    id: 'drop',
    title: 'DROP SHOT',
    items: [
      toggle('dropShot', 'Drop Shot', 'ON'),
      toggle('doubleTap', 'Double Tap', 'OFF'),
      toggle('dropOnFire', 'Drop on Fire', 'OFF'),
      toggle('standUpAfter', 'Stand Up After', 'ON'),
      number('holdTime', 'Hold Time ms', 700, 300, 1500),
      number('cooldown', 'Cooldown ms', 1500, 0, 5000),
      choice('stance', 'Stance', 'PRONE', ['PRONE', 'CROUCH']),
    ],
  },
  {
    id: 'roll',
    title: 'DROP ROLL',
    items: [toggle('dropRoll', 'Drop Roll', 'OFF'), toggle('dropRollStand', 'Stand Up', 'OFF')],
  },
  { id: 'instant', title: 'INSTANT DROP', items: [toggle('instantDrop', 'Instant Drop', 'OFF')] },
  {
    id: 'moonwalk',
    title: 'MOONWALK',
    items: [
      toggle('moonwalk', 'Moonwalk', 'ON'),
      toggle('stopOnAds', 'Stop on ADS', 'ON'),
      number('do180', 'Do 180 ms', 0, 0, 2000, { step: 10, menu: 'Do 180', hint: '0 is off.' }),
      number('leftTime', 'Left Time ms', 200, 40, 600),
      number('rightTime', 'Right Time ms', 200, 40, 600),
      number('strafeAmount', 'Strafe Amount', 100, 10, 100),
    ],
  },
  { id: 'workshop', title: 'WORKSHOP', items: [], info: 'Weapon `OFF` · record your own guns' },
];

export const FREE_GROUPS: SettingGroup[] = [
  { id: 'master', title: 'MASTER', items: [onPage(1, toggle('master', 'Master', 'ON', 'Master Controls'))] },
  {
    id: 'recoil',
    title: 'RECOIL',
    items: [
      onPage(2, toggle('antiRecoil', 'Anti Recoil', 'ON')),
      onPage(10, number('vertical', 'Vertical', 25, 0, 100, { menu: 'Vertical Recoil' })),
      onPage(11, number('horizontal', 'Horizontal', 3, -50, 50, { menu: 'Horizontal Recoil' })),
      onPage(12, number('turn', 'Turn Strength', 100, 0, 100)),
      onPage(13, number('hipFire', 'Hip Fire', 0, 0, 100, { menu: 'Hip Fire Recoil', hint: '0 is off.' })),
    ],
  },
  {
    id: 'aim',
    title: 'AIM',
    items: [
      onPage(17, number('adsProfile', 'ADS Profile', 1, 1, 2, { hint: 'The ADS values are this profile’s.' })),
      onPage(18, number('adsSens', 'ADS Sens', 90, 0, 100)),
      onPage(19, number('adsVertical', 'ADS Vertical', 100, 25, 200, { hint: 'Up/down ADS aim only.' })),
      onPage(20, number('fireSens', 'Fire Sens', 100, 20, 100, { hint: 'Aim speed while firing; 100 is off.' })),
    ],
  },
  {
    id: 'ads',
    title: 'ADS ACCURACY',
    items: [
      onPage(3, toggle('adsAccuracy', 'ADS Accuracy', 'ON')),
      onPage(21, number('precision', 'Precision', 0, 0, 100)),
      onPage(22, number('response', 'Response', 100, 0, 100)),
      onPage(23, number('easing', 'Easing', 0, 0, 100)),
      onPage(24, number('steadyHold', 'Steady Hold', 0, 0, 5)),
    ],
  },
  {
    id: 'stick',
    title: 'STICK',
    items: [
      onPage(15, number('deadzone', 'Deadzone', 0, 0, 30)),
      onPage(16, number('antiDeadzone', 'Anti Deadzone', 0, 0, 40)),
      onPage(9, toggle('hairTriggers', 'Hair Triggers', 'OFF')),
    ],
  },
  {
    id: 'assists',
    title: 'ASSISTS',
    items: [
      onPage(4, toggle('autoRun', 'Auto Run', 'ON')),
      onPage(5, toggle('autoAim', 'Automatic Aim', 'ON')),
      onPage(6, toggle('followLean', 'Follow Lean', 'ON')),
      onPage(26, toggle('motionIntel', 'Motion Intel', 'OFF')),
    ],
  },
  {
    id: 'lean',
    title: 'LEAN SPAM',
    items: [
      onPage(7, toggle('leanSpam', 'Lean Spam', 'OFF'), '1/4'),
      onPage(7, toggle('leanFireOnly', 'Fire Only', 'ON'), '2/4'),
      onPage(7, choice('leanDirection', 'Direction', 'BOTH', ['BOTH', 'LEFT', 'RIGHT']), '3/4'),
      onPage(7, number('leanTime', 'Lean Time ms', 200, 80, 600), '4/4'),
    ],
  },
  {
    id: 'drop',
    title: 'DROP SHOT',
    items: [
      onPage(8, toggle('dropShot', 'Drop Shot', 'ON'), '1/7'),
      onPage(8, toggle('doubleTap', 'Double Tap', 'OFF'), '2/7'),
      onPage(8, toggle('dropOnFire', 'Drop on Fire', 'OFF'), '3/7'),
      onPage(8, toggle('standUpAfter', 'Stand Up After', 'ON'), '4/7'),
      onPage(8, number('holdTime', 'Hold Time ms', 700, 300, 1500), '5/7'),
      onPage(8, number('cooldown', 'Cooldown ms', 1500, 0, 5000), '6/7'),
      onPage(8, choice('stance', 'Stance', 'PRONE', ['PRONE', 'CROUCH']), '7/7'),
    ],
  },
  {
    id: 'movement',
    title: 'AUTO MOVEMENT',
    items: [
      onPage(25, toggle('moonwalk', 'Auto Movement', 'ON'), '1/6'),
      onPage(25, toggle('stopOnAds', 'Stop on ADS', 'ON'), '2/6'),
      onPage(25, number('do180', 'Do 180 ms', 0, -1, 1000, { menu: 'Do 180', hint: '0 is off, -1 turns by hand.' }), '3/6'),
      onPage(25, number('leftTime', 'Left Time ms', 180, 40, 600), '4/6'),
      onPage(25, number('rightTime', 'Right Time ms', 180, 40, 600), '5/6'),
      onPage(25, number('strafeAmount', 'Strafe Amount', 100, 10, 100), '6/6'),
    ],
  },
  { id: 'profiles', title: 'WEAPON PROFILES', items: [], info: 'Weapon Profile `OFF` · page 27' },
];

// ---- Battlefield 6 ----------------------------------------------------------------------------------------

/** The weapons on the Zen's weapon list, as Battlefield 6 names them (the script's GUN_ strings), and MANUAL. */
export const BF6_GUNS = [
  'MANUAL',
  'AK4D', 'B36A4', 'EF88', 'KORD 6P67', 'L85A3', 'M433', 'MK 24', 'NVO-228E', 'SOR-556 MK2', 'TR-7', 'VCR-2',
  'AK-205', 'BROD 3', 'GRT-BC', 'M277', 'M417 A2', 'M4A1', 'NSW4', 'QBZ-192', 'SG 553R', 'SOR-300SC',
  'CZ3A1', 'KV9', 'PP-19', 'PW5A3', 'PW7A2', 'RSPR', 'SCW-10', 'SGX', 'SL9', 'UMG-40', 'USG-90',
  'DRS-IAR', 'KTS100 MK8', 'L110', 'M/60', 'M121 A2', 'M123K', 'M240L', 'M250', 'RPK-74M', 'RPKM', 'Z84M',
] as const;
export const BF6_SLOTS = ['PRIMARY', 'SECONDARY', 'PROFILE 3', 'PROFILE 4', 'PROFILE 5'] as const;

/** One of the five slots' rows; PRIMARY and SECONDARY also have the Gun row (the weapon list). */
function slotGroup(id: string, title: string, withGun: boolean): SettingGroup {
  const row = <T extends SettingDef>(setting: T, name: string): T => ({ ...setting, label: `${title} · ${name}`, menu: name, short: name });
  return {
    id,
    title,
    items: [
      ...(withGun
        ? [row({ ...choice(`${id}Gun`, 'Gun', 'MANUAL', BF6_GUNS), hint: 'MANUAL, or a weapon as the Zen lists it (like M4A1).' }, 'Gun')]
        : []),
      row(number(`${id}Rpm`, 'Fire Rate', 750, 300, 1200, { hint: withGun ? 'RPM. With a Gun picked, that gun’s own rate is used.' : 'The weapon’s rate of fire, RPM.' }), 'Fire Rate'),
      row(toggle(`${id}Irf`, 'Rapid Fire', 'OFF'), 'Rapid Fire'),
      row(toggle(`${id}Ar`, 'Anti-Recoil', 'ON'), 'Anti-Recoil'),
      row(number(`${id}V`, 'Vertical', 20, 0, 100), 'Vertical'),
      row(number(`${id}H`, 'Horizontal', 0, -50, 50), 'Horizontal'),
    ],
  };
}

export const BF6_GROUPS: SettingGroup[] = [
  slotGroup('p1', 'PRIMARY', true),
  slotGroup('p2', 'SECONDARY', true),
  slotGroup('p3', 'PROFILE 3', false),
  slotGroup('p4', 'PROFILE 4', false),
  slotGroup('p5', 'PROFILE 5', false),
  {
    id: 'shared',
    title: 'ALL SLOTS',
    items: [
      toggle('jumpFire', 'Jump Fire', 'OFF'),
      toggle('crouchFire', 'Crouch Fire', 'OFF'),
      toggle('autoRun', 'Auto Run', 'ON'),
      number('adsSpeed', 'ADS Speed', 100, 25, 100, { step: 5, hint: 'Left/right ADS aim only; 100 changes nothing.' }),
      { ...choice('swapTo', 'Swap To', 'SECONDARY', BF6_SLOTS), hint: 'The slot Triangle swaps PRIMARY with.' },
    ],
  },
];

export function groupsOf(version: Version): SettingGroup[] {
  return version === 'Premium' ? PREMIUM_GROUPS : version === 'Free' ? FREE_GROUPS : BF6_GROUPS;
}

export function settingsOf(version: Version): SettingDef[] {
  return groupsOf(version).flatMap((group) => group.items);
}

export function findSetting(version: Version, key: string): SettingDef | undefined {
  return settingsOf(version).find((setting) => setting.key === key);
}

export function defaultValues(version: Version): Record<string, SettingValue> {
  return Object.fromEntries(settingsOf(version).map((setting) => [setting.key, setting.def]));
}

/**
 * Where a setting is on the Zen: "2 RECOIL · 2/4" on Premium, "Page 8 · 5/7" on the free version, "Slot PRIMARY"
 * (or "Any slot") on Battlefield 6's one list.
 */
export function locationOf(version: Version, key: string): string {
  if (version === 'Battlefield 6') {
    const group = BF6_GROUPS.find((candidate) => candidate.items.some((item) => item.key === key));
    if (!group) return '';
    return group.id === 'shared' ? 'Any slot' : `Slot ${group.title}`;
  }
  if (version === 'Free') {
    const setting = findSetting('Free', key);
    if (!setting?.page) return '';
    return setting.pageItem ? `Page ${setting.page} · ${setting.pageItem}` : `Page ${setting.page}`;
  }
  const groups = PREMIUM_GROUPS;
  const index = groups.findIndex((group) => group.items.some((item) => item.key === key));
  if (index < 0) return '';
  const group = groups[index];
  const item = group.items.findIndex((setting) => setting.key === key);
  return group.items.length > 1 ? `${index + 1} ${group.title} · ${item + 1}/${group.items.length}` : `${index + 1} ${group.title}`;
}

/** The text a value is shown as: numbers as they are, switches and words in capitals. */
export function displayValue(value: SettingValue): string {
  return typeof value === 'number' ? String(value) : value.toUpperCase();
}

/** Reads one typed or picked value against the setting's range, step or words. Blank keeps nothing (an error). */
export function parseValue(setting: SettingDef, raw: string): { value: SettingValue } | { error: string } {
  const text = raw.trim();
  if (setting.kind !== 'number') {
    const word = text.toUpperCase();
    const found = setting.choices?.find((option) => option === word);
    if (found) return { value: found };
    const choices = setting.choices ?? [];
    return {
      error:
        choices.length > 6
          ? `${setting.menu} must be one of the names the Zen lists (like ${choices[choices.length > 1 ? 1 : 0]}), or ${choices[0]}.`
          : `${setting.menu} must be ${choices.join(' or ')}.`,
    };
  }
  const min = setting.min ?? 0;
  const max = setting.max ?? 100;
  if (!text) return { error: `${setting.menu} is needed.` };
  if (!/^[+-]?\d{1,4}$/.test(text)) return { error: `${setting.menu} must be a whole number, like ${setting.def}.` };
  const value = Number(text);
  if (value < min || value > max) return { error: `${setting.menu} must be between ${min} and ${max}.` };
  if (setting.step && (value - min) % setting.step !== 0) return { error: `${setting.menu} goes in steps of ${setting.step} (like ${setting.def}).` };
  return { value };
}

/** The forms a group is edited in: at most five settings each, the most a Discord form holds. */
export interface GroupPart {
  id: string;
  group: SettingGroup;
  items: SettingDef[];
  /** "1/2" when the group needs two forms. */
  part?: string;
}

export function editParts(version: Version): GroupPart[] {
  const parts: GroupPart[] = [];
  for (const group of groupsOf(version)) {
    if (group.items.length === 0) continue;
    const count = Math.ceil(group.items.length / 5);
    const size = Math.ceil(group.items.length / count);
    for (let i = 0; i < count; i += 1) {
      parts.push({
        id: count > 1 ? `${group.id}-${i + 1}` : group.id,
        group,
        items: group.items.slice(i * size, (i + 1) * size),
        ...(count > 1 ? { part: `${i + 1}/${count}` } : {}),
      });
    }
  }
  return parts;
}

/**
 * Reads a group form into the values. Drop Roll and Instant Drop share the double L1 press, so switching one ON
 * switches the other OFF, as the script does; the note says so.
 */
export function applyGroupForm(
  version: Version,
  partId: string,
  form: Record<string, string>,
  values: Record<string, SettingValue>,
): { values: Record<string, SettingValue>; note?: string } | { error: string } {
  const part = editParts(version).find((candidate) => candidate.id === partId);
  if (!part) return { error: 'That group is not on this version.' };
  const next = { ...values };
  for (const setting of part.items) {
    const parsed = parseValue(setting, form[setting.key] ?? '');
    if ('error' in parsed) return parsed;
    next[setting.key] = parsed.value;
  }
  let note: string | undefined;
  if (version === 'Premium') {
    const keys = part.items.map((setting) => setting.key);
    if (keys.includes('dropRoll') && next.dropRoll === 'ON' && next.instantDrop === 'ON') {
      next.instantDrop = 'OFF';
      note = 'Instant Drop was switched OFF: it shares the double L1 press with Drop Roll, so only one can be ON.';
    }
    if (keys.includes('instantDrop') && next.instantDrop === 'ON' && next.dropRoll === 'ON') {
      next.dropRoll = 'OFF';
      note = 'Drop Roll was switched OFF: it shares the double L1 press with Instant Drop, so only one can be ON.';
    }
  }
  return { values: next, ...(note ? { note } : {}) };
}

/** Keys whose value is not the factory default. */
export function changedKeys(version: Version, values: Record<string, SettingValue>): string[] {
  return settingsOf(version)
    .filter((setting) => values[setting.key] !== undefined && displayValue(values[setting.key]) !== displayValue(setting.def))
    .map((setting) => setting.key);
}
