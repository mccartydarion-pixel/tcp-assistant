import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  LabelBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type APIEmbedField,
  type ChatInputCommandInteraction,
  type Client,
  type Interaction,
} from 'discord.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { ensurePanel, fetchSendableChannel, repostPanel } from '../bot/panels.js';
import { finalNotice, notice, tcpEmbed } from '../bot/embeds.js';
import { isOwnerId } from '../bot/staff.js';
import {
  GAME_OF,
  VERSIONS,
  VERSION_LABEL,
  changedKeys,
  defaultValues,
  displayValue,
  editParts,
  applyGroupForm,
  groupsOf,
  locationOf,
  parseValue,
  settingsOf,
  type GroupPart,
  type SettingDef,
  type SettingValue,
  type Version,
} from './settingsCatalogue.js';

export { VERSIONS, type Version } from './settingsCatalogue.js';

// Settings sharing, as a short wizard in one private message that updates as the member goes:
//   1. version (DayZ Premium, DayZ Free or Battlefield 6), playstyle and weapon
//   2. the setup's name, the game's in-game sensitivity and notes
//   3. every setting of that version, starting at the factory defaults: a button per menu group opens its form.
// The posted card shows every setting, grouped as on the Zen, with the ones changed from the default marked, and a
// "How to apply" button that says where each changed value goes. /tcp settings-template posts the factory defaults.
const PREFIX = 'tcp-settings:';
export const SETTINGS_BUTTON_ID = `${PREFIX}share`;
const VERSION_SELECT_ID = `${PREFIX}version`;
const STYLE_SELECT_ID = `${PREFIX}style`;
const WEAPON_SELECT_ID = `${PREFIX}weapon`;
const NEXT_ID = `${PREFIX}next`;
const EDIT_SETUP_ID = `${PREFIX}edit-setup`;
const DEFAULTS_ID = `${PREFIX}defaults`;
const GROUP_BUTTON_PREFIX = `${PREFIX}g:`;
const GROUP_MODAL_PREFIX = `${PREFIX}mg:`;
const POST_ID = `${PREFIX}post`;
const CANCEL_ID = `${PREFIX}cancel`;
export const APPLY_ID = `${PREFIX}apply`;
const SETUP_MODAL_ID = `${PREFIX}m-setup`;

const SETTINGS_COLOUR = 0xe8352b;
export const SHARE_COOLDOWN_MS = 10 * 60 * 1000;
const DRAFT_LIFETIME_MS = 30 * 60 * 1000;
export const CHANGED_MARK = '✦';
/** The card's field for the game's own sensitivity: "DayZ in-game sensitivity" (the cards posted before). */
const inGameField = (version: Version) => `${GAME_OF[version]} in-game sensitivity`;
const IN_GAME_FIELDS = new Set(VERSIONS.map(inGameField));
const NOTES_FIELD = 'Notes';

export const PLAYSTYLES = ['Close range', 'Mid range', 'Long range', 'All-round'] as const;
export const WEAPONS = ['Assault rifle', 'Carbine', 'SMG', 'LMG', 'DMR', 'Sniper', 'Shotgun', 'Pistol', 'Any gun'] as const;

export interface SettingsDraft {
  version?: Version;
  playstyle?: string;
  weapon?: string;
  name: string;
  inGame: string;
  notes: string;
  /** Every setting of the version, from its factory defaults. */
  values: Record<string, SettingValue>;
  /** Numbers as typed into a form that was refused, so the form reopens with them. */
  typed: Record<string, string>;
  createdAt: number;
  /** The owner's factory-defaults template. */
  template?: boolean;
}

const drafts = new Map<string, SettingsDraft>();
const lastShare = new Map<string, number>();

function newDraft(now: number): SettingsDraft {
  return { name: '', inGame: '', notes: '', values: {}, typed: {}, createdAt: now };
}

/** A version's defaults, keeping what the member changed on the other version for the settings both have. */
export function valuesForVersion(version: Version, previous: Record<string, SettingValue> = {}, from?: Version): Record<string, SettingValue> {
  const values = defaultValues(version);
  if (!from) return values;
  for (const key of changedKeys(from, previous)) {
    const setting = settingsOf(version).find((candidate) => candidate.key === key);
    const old = previous[key];
    if (!setting) continue;
    if (setting.kind === 'number' ? 'value' in parseValue(setting, String(old)) : setting.choices?.includes(String(old))) values[key] = old;
  }
  return values;
}

/** Reads the setup form. The name and the in-game sensitivity are required, the notes are not. */
export function readSetupForm(
  form: { name: string; inGame: string; notes: string },
  version: Version = 'Premium',
): { name: string; inGame: string; notes: string } | { error: string } {
  const name = form.name.trim();
  const inGame = form.inGame.trim();
  if (!name) return { error: 'Give your setup a name, for example "Long range M4".' };
  if (!inGame) return { error: `Add your ${GAME_OF[version]} in-game aiming sensitivity. The values only work with it.` };
  return { name, inGame, notes: form.notes.trim() };
}

/** Minutes until this member may share again, or 0 if they can share now. */
export function cooldownMinutesLeft(last: number | undefined, now: number): number {
  if (last === undefined) return 0;
  const left = SHARE_COOLDOWN_MS - (now - last);
  return left > 0 ? Math.ceil(left / 60_000) : 0;
}

/** One line of a group on the card: `Vertical \`26\` ✦` (a Battlefield 6 slot's rows by their short name). */
function settingLine(setting: SettingDef, value: SettingValue, changed: boolean): string {
  return `${setting.short ?? setting.label} \`${displayValue(value)}\`${changed ? ` ${CHANGED_MARK}` : ''}`;
}

/** Pads a row of inline fields to three, so the next section starts on a fresh row. */
function padRow(fields: APIEmbedField[]): APIEmbedField[] {
  const padded = [...fields];
  while (padded.length % 3 !== 0) padded.push({ name: '​', value: '​', inline: true });
  return padded;
}

/** The shared card: every setting of the version, grouped as on the Zen, changed values marked. */
export function buildSettingsCard(draft: SettingsDraft, author: { name: string; iconURL?: string }): EmbedBuilder {
  const version = draft.version ?? 'Premium';
  const values = { ...defaultValues(version), ...draft.values };
  const changed = new Set(changedKeys(version, values));
  const tags = [version, draft.template ? 'Template' : draft.playstyle, draft.template ? undefined : draft.weapon]
    .filter(Boolean)
    .map((tag) => `**${tag}**`)
    .join('  ·  ');
  const intro = draft.template
    ? 'The factory defaults: what a factory reset gives you. Start here, then tune one setting at a time.'
    : changed.size > 0
      ? `${CHANGED_MARK} marks what this setup changed from the factory defaults.`
      : 'Everything on this setup is the factory default.';
  const embed = new EmbedBuilder()
    .setColor(SETTINGS_COLOUR)
    .setAuthor({ name: author.name, iconURL: author.iconURL })
    .setTitle(draft.name || 'Untitled setup')
    .setDescription(`${tags}\n${intro}`)
    .setFooter({
      text: draft.template
        ? `T.C.P ${version} · Factory defaults · Press How to apply to see where each setting is.`
        : `T.C.P ${version} · Values assume a similar ${GAME_OF[version]} sensitivity. Tune one setting at a time.`,
    })
    .setTimestamp();

  const groups: APIEmbedField[] = groupsOf(version).map((group) => ({
    name: group.title,
    value: group.info ?? group.items.map((setting) => settingLine(setting, values[setting.key], changed.has(setting.key))).join('\n'),
    inline: true,
  }));
  const fields = padRow(groups);
  fields.push({ name: inGameField(version), value: draft.inGame || '—', inline: false });
  if (draft.notes) fields.push({ name: NOTES_FIELD, value: draft.notes, inline: false });
  return embed.addFields(fields);
}

/** Which version a card was made for, from its tag line; null for cards from before the version pick. */
export function cardVersion(description: string | null | undefined): Version | null {
  return VERSIONS.find((version) => (description ?? '').includes(`**${version}**`)) ?? null;
}

const LINE = /^(.+?) `([^`]+)`/;

/**
 * Reads a card back: the value shown for each setting label. Cards with every setting have one field per group,
 * a line per setting; the cards posted before (a field per value) are read too. A line is also kept under
 * "GROUP · name", which is how Battlefield 6's slot rows are labelled (each slot has a Vertical).
 */
export function readCard(fields: { name: string; value: string }[]): { values: Map<string, string>; inGame?: string; full: boolean } {
  const values = new Map<string, string>();
  let inGame: string | undefined;
  let full = false;
  for (const field of fields) {
    if (IN_GAME_FIELDS.has(field.name)) {
      inGame = field.value;
      continue;
    }
    if (field.name === NOTES_FIELD) continue;
    const lines = field.value.split('\n').map((line) => line.match(LINE)).filter((match): match is RegExpMatchArray => Boolean(match));
    if (lines.length > 0 && !/^`[^`]+`$/.test(field.value.trim())) {
      full = true;
      for (const match of lines) {
        values.set(match[1].trim(), match[2].trim());
        values.set(`${field.name} · ${match[1].trim()}`, match[2].trim());
      }
      continue;
    }
    const plain = field.value.replace(/`/g, '').trim();
    if (plain && plain !== '​') values.set(field.name, plain);
  }
  return { values, inGame, full };
}

/** The version a card without a tag was made for, from the settings it shows; null when both versions have them. */
function inferVersion(labels: string[]): Version | null {
  const premium = new Set(settingsOf('Premium').map((setting) => setting.label));
  const free = new Set(settingsOf('Free').map((setting) => setting.label));
  if (labels.some((label) => premium.has(label) && !free.has(label))) return 'Premium';
  if (labels.some((label) => free.has(label) && !premium.has(label))) return 'Free';
  return null;
}

const MENU_HOW: Record<Version, string> = {
  'Battlefield 6':
    '**On your Zen:** hold L2 + OPTIONS (LT + Menu on Xbox) to open the menu: one list. Set the **Slot** on its first row, then UP/DOWN moves between rows, LEFT/RIGHT changes a value (hold X/A for steps of 10), X/A switches ON/OFF or opens the weapon list on **Gun**, and Circle/B saves.',
  Premium:
    '**On your Zen:** hold L2 + OPTIONS (LT + Menu on Xbox) to open the menu. LEFT/RIGHT picks the group (its name is in the header), L1/R1 (LB/RB) the item, UP/DOWN sets a value (hold X/A for bigger steps), X/A switches ON/OFF, and Circle/B saves.',
  Free:
    '**On your Zen:** hold L2 + OPTIONS (LT + Menu on Xbox) to open the menu. LEFT/RIGHT picks the page, L1/R1 (LB/RB) the item on Lean Spam, Drop Shot and Auto Movement, UP/DOWN sets a value (hold X/A for steps of 10), X/A switches ON/OFF, and Circle/B saves.',
};

const FACTORY_RESET: Record<Version, string> = {
  'Battlefield 6': 'A factory reset sets every default at once, for all five slots: in the menu, hold L1 + R1 + X for 2 seconds (LB + RB + A on Xbox).',
  Premium: 'A factory reset sets every default at once: in the menu, hold L1 + R1 + X for 2 seconds (LB + RB + A on Xbox). It keeps your Workshop recordings.',
  Free: 'A factory reset sets every default at once: in the menu, hold L1 + R1 + X for 2 seconds (LB + RB + A on Xbox). It keeps your Weapon Profiles.',
};

/** Where a setting goes; for an untagged card whose settings both versions have, both places. */
function guideLine(version: Version | null, setting: SettingDef, value: string): string {
  const location = version
    ? locationOf(version, setting.key)
    : (['Premium', 'Free'] as const).map((v) => [v, locationOf(v, setting.key)] as const)
        .filter(([, where]) => where)
        .map(([v, where]) => `${v} ${where}`)
        .join(' · ');
  return `\`${location}\` ${setting.menu} → **${value}**`;
}

/** Every setting of a version, or of both DayZ versions (by label, Premium's first) for an untagged card. */
function catalogueFor(version: Version | null): SettingDef[] {
  if (version) return settingsOf(version);
  const premium = settingsOf('Premium');
  const labels = new Set(premium.map((setting) => setting.label));
  return [...premium, ...settingsOf('Free').filter((setting) => !labels.has(setting.label))];
}

/** "How to apply": where each value on a card goes on the Zen. Full cards list only what differs from the defaults. */
export function applyGuide(fields: { name: string; value: string }[], description?: string | null): string {
  const card = readCard(fields);
  const version = cardVersion(description) ?? inferVersion([...card.values.keys()]);
  const shown = catalogueFor(version).filter((setting) => card.values.has(setting.label));
  // The free version's settings in page order, as LEFT/RIGHT reaches them (Premium's groups already are).
  if (version === 'Free') shown.sort((a, b) => (a.page ?? 0) - (b.page ?? 0) || (a.pageItem ?? '').localeCompare(b.pageItem ?? ''));
  if (shown.length === 0) return 'This card has no values to apply.';
  const template = (description ?? '').includes('**Template**');
  const listed = card.full && !template ? shown.filter((setting) => displayValue(setting.def) !== card.values.get(setting.label)) : shown;
  const how = MENU_HOW[version ?? 'Premium'];
  const made =
    version === 'Premium'
      ? 'Made for **T.C.P Premium**. On the free version, copy Vertical, Horizontal and Turn Strength only.'
      : version === 'Free'
        ? 'Made for the **free version**. On Premium, copy Vertical, Horizontal and Turn Strength only.'
        : version === 'Battlefield 6'
          ? 'Made for **T.C.P Battlefield 6**. Set each slot’s rows with that slot picked on the first row.'
          : '';
  const lines = listed.map((setting) => guideLine(version, setting, card.values.get(setting.label) ?? ''));
  const body = template
    ? ['**Where every setting is** (with its factory default):', ...lines, '', FACTORY_RESET[version ?? 'Premium']]
    : card.full
    ? lines.length > 0
      ? ['**Change these from the factory defaults:**', ...lines, '', `Everything else on the card is the default. ${FACTORY_RESET[version ?? 'Premium']}`]
      : [`**This card is the factory defaults.** ${FACTORY_RESET[version ?? 'Premium']}`]
    : lines;
  const inGame = !template && card.inGame && card.inGame !== '—' ? card.inGame : undefined;
  return [
    how,
    ...(made ? ['', made] : []),
    '',
    ...body,
    '',
    inGame
      ? `Made with a ${GAME_OF[version ?? 'Premium']} in-game aiming sensitivity of **${inGame}**. If yours is different, expect to adjust Vertical.`
      : '',
  ]
    .join('\n')
    .trim();
}

export function buildSettingsPanel() {
  const embed = new EmbedBuilder()
    .setTitle('Share your T.C.P settings')
    .setColor(SETTINGS_COLOUR)
    .setDescription(
      [
        'Found a setup that works? Share it and help the community dial in.',
        '',
        '**How it works**',
        '`1` Pick the version (**DayZ Premium**, **DayZ Free** or **Battlefield 6**), your playstyle and weapon',
        '`2` Name your setup and add your in-game sensitivity',
        '`3` Every setting starts at its factory default: open the groups you changed on your Zen and set them',
        '`4` Check the preview and post it',
        '',
        `Every card shows **every setting**, grouped as on the Zen, with ${CHANGED_MARK} on what was changed, and a **How to apply** button that says exactly where each one goes.`,
      ].join('\n'),
    );
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(SETTINGS_BUTTON_ID).setLabel('Share my settings').setStyle(ButtonStyle.Success),
  );
  return { embeds: [embed], components: [row] };
}

export async function ensureSettingsPanel(client: Client): Promise<void> {
  if (!env.SETTINGS_CHANNEL_ID) {
    logger.info('[TCP Settings] SETTINGS_CHANNEL_ID not set; settings sharing disabled.');
    return;
  }
  await ensurePanel(client, env.SETTINGS_CHANNEL_ID, SETTINGS_BUTTON_ID, buildSettingsPanel(), 'settings');
}

function applyRow() {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(APPLY_ID).setLabel('How to apply').setStyle(ButtonStyle.Secondary),
  );
}

// ---- wizard screens --------------------------------------------------------------------------

function selectRow(id: string, placeholder: string, options: readonly string[], chosen?: string, labels: Record<string, string> = {}) {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(id)
      .setPlaceholder(placeholder)
      .addOptions(options.map((option) => ({ label: labels[option] ?? option, value: option, default: option === chosen }))),
  );
}

function stepOne(draft: SettingsDraft) {
  return {
    content: '',
    embeds: [
      tcpEmbed({
        title: 'Share my settings · Step 1 of 3',
        description:
          'Pick the version your setup is for (**DayZ Premium**, **DayZ Free** or **Battlefield 6**: their menus differ), your playstyle and weapon, then press **Next**.',
      }),
    ],
    components: [
      selectRow(VERSION_SELECT_ID, 'Version: DayZ Premium, DayZ Free or Battlefield 6', VERSIONS, draft.version, VERSION_LABEL),
      selectRow(STYLE_SELECT_ID, 'Playstyle', PLAYSTYLES, draft.playstyle),
      selectRow(WEAPON_SELECT_ID, 'Weapon', WEAPONS, draft.weapon),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(NEXT_ID)
          .setLabel('Next: name your setup')
          .setStyle(ButtonStyle.Primary)
          .setDisabled(!draft.version || !draft.playstyle || !draft.weapon),
        new ButtonBuilder().setCustomId(CANCEL_ID).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
      ),
    ],
  };
}

/** The group buttons, five to a row: highlighted where the member changed something. */
export function groupButtonRows(version: Version, values: Record<string, SettingValue>) {
  const changed = new Set(changedKeys(version, values));
  const buttons = editParts(version).map((part) =>
    new ButtonBuilder()
      .setCustomId(`${GROUP_BUTTON_PREFIX}${part.id}`)
      .setLabel(part.part ? `${part.group.title} ${part.part}` : part.group.title)
      .setStyle(part.items.some((setting) => changed.has(setting.key)) ? ButtonStyle.Primary : ButtonStyle.Secondary),
  );
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let i = 0; i < buttons.length; i += 5) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(buttons.slice(i, i + 5)));
  return rows;
}

function editorScreen(draft: SettingsDraft, author: { name: string; iconURL?: string }, message = '', tone: 'brand' | 'warning' = 'brand') {
  const version = draft.version ?? 'Premium';
  const changes = changedKeys(version, draft.values).length;
  const lead = draft.template
    ? 'Every setting is at its factory default.'
    : `Every setting starts at its factory default. Press a group to set it as it is on your Zen (${changes} changed so far: blue groups).`;
  return {
    content: '',
    embeds: [
      tcpEmbed({
        title: 'Share my settings · Step 3 of 3',
        description: [message, lead, 'When the preview matches your Zen, press **Post it**.'].filter(Boolean).join('\n\n'),
        tone,
      }),
      buildSettingsCard(draft, author),
    ],
    components: [
      ...groupButtonRows(version, draft.values),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(POST_ID).setLabel('Post it').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(EDIT_SETUP_ID).setLabel('Name & notes').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(DEFAULTS_ID).setLabel('Back to defaults').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(CANCEL_ID).setLabel('Cancel').setStyle(ButtonStyle.Danger),
      ),
    ],
  };
}

function textInput(id: string, label: string, required: boolean, placeholder: string, value: string | undefined, style = TextInputStyle.Short, max = 60) {
  const box = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required).setMaxLength(max).setPlaceholder(placeholder);
  if (value) box.setValue(value);
  return new ActionRowBuilder<TextInputBuilder>().addComponents(box);
}

function setupModal(draft: SettingsDraft) {
  const game = GAME_OF[draft.version ?? 'Premium'];
  return new ModalBuilder()
    .setCustomId(SETUP_MODAL_ID)
    .setTitle('Step 2 of 3 · Your setup')
    .addComponents(
      textInput('name', 'Setup name', true, 'Long range M4', draft.name),
      textInput('inGame', `${game} in-game aiming sensitivity`, true, game === 'DayZ' ? 'Vertical 3 / Horizontal 5' : 'Your aim and ADS sensitivity', draft.inGame),
      textInput('notes', 'Notes (optional)', false, 'Gun, range, playstyle, anything that helps', draft.notes, TextInputStyle.Paragraph, 500),
    );
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** A setting's line in a form: its range and default, and the hint. */
export function settingFormLabel(setting: SettingDef): { label: string; description: string } {
  const range = setting.kind === 'number' ? ` (${setting.min} to ${setting.max})` : '';
  const steps = setting.step ? ` Steps of ${setting.step}.` : '';
  return {
    label: clip(`${setting.menu}${range}`, 45),
    description: clip(`Default ${displayValue(setting.def)}.${steps}${setting.hint ? ` ${setting.hint}` : ''}`, 100),
  };
}

/** A setting typed in a box: a number, or a word with more choices than a pick list holds (Battlefield 6's Gun). */
function typedIn(setting: SettingDef): boolean {
  return setting.kind === 'number' || (setting.choices?.length ?? 0) > 25;
}

/** A group's form: a number box or an ON/OFF (or word) pick per setting, filled with the current values. */
export function groupModal(version: Version, part: GroupPart, values: Record<string, SettingValue>, typed: Record<string, string> = {}): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(`${GROUP_MODAL_PREFIX}${part.id}`)
    .setTitle(clip(`${part.group.title}${part.part ? ` ${part.part}` : ''} · ${version}`, 45));
  for (const setting of part.items) {
    const { label, description } = settingFormLabel(setting);
    const current = values[setting.key] ?? setting.def;
    const row = new LabelBuilder().setLabel(label).setDescription(description);
    if (typedIn(setting)) {
      row.setTextInputComponent(
        new TextInputBuilder()
          .setCustomId(setting.key)
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(setting.kind === 'number' ? 5 : 16)
          .setPlaceholder(String(setting.def))
          .setValue(typed[setting.key] ?? displayValue(current)),
      );
    } else {
      row.setStringSelectMenuComponent(
        new StringSelectMenuBuilder()
          .setCustomId(setting.key)
          .setRequired(true)
          .setMinValues(1)
          .setMaxValues(1)
          .addOptions((setting.choices ?? []).map((option) => ({ label: option, value: option, default: option === displayValue(current) }))),
      );
    }
    modal.addLabelComponents(row);
  }
  return modal;
}

const ended = (text: string, tone: 'brand' | 'success' | 'warning' | 'danger' = 'brand') => finalNotice(text, { tone });

async function postCard(client: Client, draft: SettingsDraft, author: { name: string; iconURL?: string }) {
  const channel = await fetchSendableChannel(client, env.SETTINGS_CHANNEL_ID ?? '');
  if (!channel) throw new Error('SETTINGS_CHANNEL_ID is not a text channel');
  const message = await channel.send({ embeds: [buildSettingsCard(draft, author)], components: [applyRow()], allowedMentions: { parse: [] } });
  await repostPanel(client, channel, SETTINGS_BUTTON_ID, buildSettingsPanel());
  return message;
}

// ---- /tcp settings-template ------------------------------------------------------------------

/** The owner's template: a card with every setting of a version at its factory default. */
export function templateDraft(version: Version, now = Date.now()): SettingsDraft {
  return {
    ...newDraft(now),
    version,
    name: `T.C.P ${version} · Default settings`,
    inGame: 'Any: set Vertical by feel for your own sensitivity',
    values: defaultValues(version),
    template: true,
  };
}

export async function handleSettingsTemplateCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!isOwnerId(interaction.user.id)) {
    await interaction.reply({ ...notice('Only the owner can use this command.', { tone: 'danger' }), ephemeral: true });
    return;
  }
  if (!env.SETTINGS_CHANNEL_ID) {
    await interaction.reply({ ...notice('Settings sharing is not set up yet (SETTINGS_CHANNEL_ID).', { tone: 'warning' }), ephemeral: true });
    return;
  }
  const version = VERSIONS.find((v) => v === interaction.options.getString('version')) ?? 'Premium';
  const notes = interaction.options.getString('notes')?.trim() ?? '';
  const draft = { ...templateDraft(version), notes };
  const bot = interaction.client.user;
  try {
    await interaction.deferReply({ ephemeral: true });
    const message = await postCard(interaction.client, draft, { name: bot?.displayName ?? 'T.C.P', iconURL: bot?.displayAvatarURL() });
    logger.info(`[TCP Settings] Owner posted the ${version} default settings template`);
    await interaction.editReply(notice(`Posted the ${version} default settings: ${message.url}`, { tone: 'success' }));
  } catch (error) {
    logger.error({ err: error }, '[TCP Settings ERROR] Could not post the settings template');
    await interaction.editReply(notice('Could not post the template. Check the bot can post in the settings channel.', { tone: 'danger' }));
  }
}

// ---- interaction handling ----------------------------------------------------------------------

export async function handleSettingsInteraction(interaction: Interaction): Promise<boolean> {
  if (!interaction.isButton() && !interaction.isModalSubmit() && !interaction.isStringSelectMenu()) return false;
  const id = interaction.customId;
  if (!id.startsWith(PREFIX)) return false;

  // "How to apply" on a posted card works for anyone, any time.
  if (interaction.isButton() && id === APPLY_ID) {
    const card = interaction.message.embeds[0];
    await interaction.reply({ ...notice(applyGuide(card?.fields ?? [], card?.description), { title: 'How to apply this setup' }), ephemeral: true });
    return true;
  }

  if (!env.SETTINGS_CHANNEL_ID) {
    await interaction.reply({ ...notice('Settings sharing is not set up yet.', { tone: 'muted' }), ephemeral: true });
    return true;
  }
  const userId = interaction.user.id;
  const owner = isOwnerId(userId);
  const now = Date.now();
  const author = { name: interaction.user.displayName ?? interaction.user.username, iconURL: interaction.user.displayAvatarURL() };

  if (interaction.isButton() && id === SETTINGS_BUTTON_ID) {
    const wait = owner ? 0 : cooldownMinutesLeft(lastShare.get(userId), now);
    if (wait > 0) {
      await interaction.reply({
        ...notice(`You shared a setup recently. You can share another in ${wait} minute${wait === 1 ? '' : 's'}.`, { tone: 'warning' }),
        ephemeral: true,
      });
      return true;
    }
    const draft = newDraft(now);
    drafts.set(userId, draft);
    await interaction.reply({ ...stepOne(draft), ephemeral: true });
    return true;
  }

  const draft = drafts.get(userId);
  if (!draft || now - draft.createdAt > DRAFT_LIFETIME_MS) {
    drafts.delete(userId);
    const message = ended('This form has expired. Press **Share my settings** to start again.');
    if (interaction.isModalSubmit()) {
      if (interaction.isFromMessage()) await interaction.update(message);
      else await interaction.reply({ ...message, ephemeral: true });
    } else {
      await interaction.update(message);
    }
    return true;
  }
  const version = draft.version ?? 'Premium';

  if (interaction.isStringSelectMenu()) {
    if (id === VERSION_SELECT_ID) {
      const picked = VERSIONS.find((v) => v === interaction.values[0]);
      if (picked && picked !== draft.version) {
        draft.values = valuesForVersion(picked, draft.values, draft.version);
        draft.typed = {};
      }
      draft.version = picked;
    }
    if (id === STYLE_SELECT_ID) draft.playstyle = interaction.values[0];
    if (id === WEAPON_SELECT_ID) draft.weapon = interaction.values[0];
    await interaction.update(stepOne(draft));
    return true;
  }

  if (interaction.isButton()) {
    if (id === CANCEL_ID) {
      drafts.delete(userId);
      await interaction.update(ended('Cancelled. Nothing was posted.'));
      return true;
    }
    if (id === NEXT_ID || id === EDIT_SETUP_ID) {
      await interaction.showModal(setupModal(draft));
      return true;
    }
    if (id === DEFAULTS_ID) {
      draft.values = defaultValues(version);
      draft.typed = {};
      await interaction.update(editorScreen(draft, author, 'Every setting is back at its factory default.'));
      return true;
    }
    if (id.startsWith(GROUP_BUTTON_PREFIX)) {
      const part = editParts(version).find((candidate) => candidate.id === id.slice(GROUP_BUTTON_PREFIX.length));
      if (!part) return false;
      await interaction.showModal(groupModal(version, part, draft.values, draft.typed));
      return true;
    }
    if (id === POST_ID) {
      const wait = owner ? 0 : cooldownMinutesLeft(lastShare.get(userId), now);
      if (wait > 0) {
        await interaction.update(ended(`You shared a setup recently. You can share another in ${wait} minute${wait === 1 ? '' : 's'}.`, 'warning'));
        return true;
      }
      try {
        const message = await postCard(interaction.client, draft, author);
        lastShare.set(userId, now);
        drafts.delete(userId);
        logger.info(`[TCP Settings] ${userId} shared "${draft.name}"`);
        await interaction.update(ended(`Posted! Thanks for sharing: ${message.url}`, 'success'));
      } catch (error) {
        logger.error({ err: error }, '[TCP Settings ERROR] Could not post a shared setup');
        await interaction.update(ended('Something went wrong posting your setup. Please try again later.', 'danger'));
      }
      return true;
    }
    return false;
  }

  if (!interaction.isModalSubmit() || !interaction.isFromMessage()) return false;

  if (id === SETUP_MODAL_ID) {
    const form = {
      name: interaction.fields.getTextInputValue('name'),
      inGame: interaction.fields.getTextInputValue('inGame'),
      notes: interaction.fields.getTextInputValue('notes'),
    };
    Object.assign(draft, { name: form.name.trim(), inGame: form.inGame.trim(), notes: form.notes.trim() });
    const result = readSetupForm(form, version);
    if ('error' in result) {
      await interaction.update({
        content: '',
        embeds: [tcpEmbed({ title: 'Share my settings · Step 2 of 3', description: `${result.error} Press the button to fix it; what you typed is kept.`, tone: 'warning' })],
        components: [
          new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId(EDIT_SETUP_ID).setLabel('Fix it').setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId(CANCEL_ID).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
          ),
        ],
      });
      return true;
    }
    if (Object.keys(draft.values).length === 0) draft.values = defaultValues(version);
    await interaction.update(editorScreen(draft, author));
    return true;
  }

  if (id.startsWith(GROUP_MODAL_PREFIX)) {
    const part = editParts(version).find((candidate) => candidate.id === id.slice(GROUP_MODAL_PREFIX.length));
    if (!part) return false;
    const form: Record<string, string> = {};
    for (const setting of part.items) {
      form[setting.key] = typedIn(setting)
          ? interaction.fields.getTextInputValue(setting.key)
          : (interaction.fields.getStringSelectValues(setting.key)[0] ?? '');
    }
    const result = applyGroupForm(version, part.id, form, { ...defaultValues(version), ...draft.values });
    if ('error' in result) {
      for (const setting of part.items) if (setting.kind === 'number') draft.typed[setting.key] = form[setting.key];
      await interaction.update(editorScreen(draft, author, `${result.error} Press **${part.group.title}${part.part ? ` ${part.part}` : ''}** again to fix it.`, 'warning'));
      return true;
    }
    for (const setting of part.items) delete draft.typed[setting.key];
    draft.values = result.values;
    await interaction.update(editorScreen(draft, author, result.note ?? ''));
    return true;
  }
  return false;
}
