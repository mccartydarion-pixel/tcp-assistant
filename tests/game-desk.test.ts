import Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';
import type { Client, Interaction } from 'discord.js';
import type { PaymentStore } from '../src/payments/paymentStore.js';
import { memoryConnection } from './helpers/databases.js';

// Made-up keys and IDs for tests only. The real keys live in the bot's environment variables.
process.env.DISCORD_TOKEN ??= 'test-token';
process.env.DISCORD_CLIENT_ID ??= 'test-client';
process.env.DISCORD_GUILD_ID ??= 'test-guild';
process.env.STRIPE_PRICE_ID = 'price_test';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';
process.env.LICENSE_SECRET = '1234,5678,2345,6789,3456,7890';
process.env.LICENSE_SECRET_BF6 = '4321,8765,5432,9876,6543,1098';
delete process.env.LICENSE_SECRET_GTA5;
process.env.LICENSE_CHANNEL_ID = 'c-license';
process.env.ELITE_ROLE_ID = 'role-elite';
delete process.env.OWNER_USER_ID;
delete process.env.LOG_CHANNEL_ID;
delete process.env.LICENSE_MEMBER_ROLE_ID;
const { env } = await import('../src/config/env.js');
const { useMemoryStateForTests } = await import('../src/database/stateStore.js');
const { gameById, gameOfId, licenseChannelId } = await import('../src/games/registry.js');
const { buildGameDesk, deskMarker } = await import('../src/license/gameDesk.js');
const { LicenseRecords } = await import('../src/license/licenseStore.js');
const { handleLicenseInteraction, paidResetRefusal, resetDailyLimitPaid, useLicenseStoreForTests } = await import('../src/license/licensePanel.js');
const { RESET_ID, handlePaymentInteraction, handleStripeWebhook, resetIdFor, usePaymentsForTests } = await import('../src/payments/stripeBilling.js');
const { tierForDaysLeft } = await import('../src/license/licenseCode.js');

const DAY = 24 * 60 * 60 * 1000;
const DAYZ_CHANNEL = '1569631205987590254';

type Button = { custom_id?: string; url?: string; label?: string; style: number };
const rowsOf = (desk: ReturnType<typeof buildGameDesk>) => desk.components.map((row) => row.toJSON().components as Button[]);
const idsOf = (row: Button[]) => row.map((button) => button.custom_id ?? `link:${button.label}`);

function usePayments(canPayReset: (user: string, game: string) => Promise<string | null> = async () => null) {
  const create = vi.fn(async (_options: Record<string, unknown>) => ({ url: 'https://checkout.stripe.com/c/pay/test' }));
  const stripe = { checkout: { sessions: { create } } } as unknown as Stripe;
  const store = { getByUser: async () => null } as unknown as PaymentStore;
  usePaymentsForTests({ stripe, store, grantDays: async () => 0, canPayReset });
  return create;
}

function paymentsOff() {
  usePaymentsForTests({ stripe: null as never, store: null as never, grantDays: async () => 0 });
}

describe('where each game’s license tools live', () => {
  it('is the game’s script channel once it has a key', () => {
    expect(gameById('dayz').hasDesk).toBe(true);
    expect(gameById('dayz').scriptChannelId).toBe(DAYZ_CHANNEL);
    // DayZ's messages keep sending members to the one license channel until it is retired (everyone can see it).
    expect(licenseChannelId()).toBe('c-license');
    env.LICENSE_CHANNEL_ID = undefined;
    try {
      expect(licenseChannelId()).toBe(DAYZ_CHANNEL);
    } finally {
      env.LICENSE_CHANNEL_ID = 'c-license';
    }
    expect(licenseChannelId('bf6')).toBe(gameById('bf6').scriptChannelId);
    // GTA V has no key yet: no desk, nowhere to send anyone.
    expect(gameById('gta5').hasDesk).toBe(false);
    expect(licenseChannelId('gta5')).toBeUndefined();
  });

  it('is the one license channel again with LICENSE_DESKS=false', () => {
    env.LICENSE_DESKS = 'false';
    try {
      expect(gameById('dayz').hasDesk).toBe(false);
      expect(licenseChannelId()).toBe('c-license');
      expect(licenseChannelId('bf6')).toBeUndefined();
    } finally {
      env.LICENSE_DESKS = 'true';
    }
  });

  it('reads the game from a button ID, the base alone being DayZ', () => {
    expect(gameOfId(RESET_ID, RESET_ID)).toBe('dayz');
    expect(gameOfId(`${RESET_ID}:bf6`, RESET_ID)).toBe('bf6');
    expect(gameOfId(`${RESET_ID}:rust`, RESET_ID)).toBeNull();
    expect(gameOfId(`${RESET_ID}x`, RESET_ID)).toBeNull();
    expect(resetIdFor()).toBe(RESET_ID);
    expect(resetIdFor('dayz')).toBe(`${RESET_ID}:dayz`);
    expect(deskMarker('bf6')).toBe('tcp-license:generate:bf6');
  });
});

describe('the license desk', () => {
  it('DayZ: the store with the free version, the license tools, and its own reset', () => {
    usePayments();
    const desk = buildGameDesk(gameById('dayz'));
    const [store, license] = desk.embeds.map((embed) => embed.toJSON());
    expect(store!.title).toBe('T.C.P for DayZ');
    expect(store!.color).toBe(0xe8352b);
    expect(store!.fields!.map((field) => field.name)).toEqual(['💎 Premium', '🆓 Free version']);
    expect(store!.fields![0]!.value).toContain('Weapon Workshop');
    expect(license!.title).toBe('🔑 Your DayZ license');
    expect(license!.description).toContain('Load T.C.P Premium and press **X**');
    expect(license!.description).toContain('One Premium covers every T.C.P game');
    expect(license!.description).toContain('RESET MY CODE');

    const rows = rowsOf(desk);
    expect(idsOf(rows[0]!)).toEqual(['tcp-pay:subscribe', 'link:Download Free']);
    expect(rows[0]![1]!.url).toContain('gpclib');
    expect(idsOf(rows[1]!)).toEqual(['tcp-license:generate:dayz', 'tcp-license:mine:dayz', 'tcp-pay:manage']);
    expect(rows[1]![0]!.label).toBe('Generate code');
    expect(rows[2]).toHaveLength(1);
    expect(rows[2]![0]).toMatchObject({ custom_id: 'tcp-pay:reset:dayz', style: 4 });
    expect(rows[2]![0]!.label).toContain('RESET MY CODE');
  });

  it('Battlefield 6: Premium only, covered by the same membership, its own buttons', () => {
    usePayments();
    const desk = buildGameDesk(gameById('bf6'));
    const [store, license] = desk.embeds.map((embed) => embed.toJSON());
    expect(store!.title).toBe('T.C.P for Battlefield 6');
    expect(store!.color).toBe(0x4c9bff);
    expect(store!.description).toContain('Your subscription covers Battlefield 6 too');
    expect(store!.fields!.map((field) => field.name)).toEqual(['💎 Premium']);
    expect(license!.description).toContain('Battlefield 6 codes only open the Battlefield 6 script');
    const rows = rowsOf(desk);
    expect(idsOf(rows[0]!)).toEqual(['tcp-pay:subscribe']);
    expect(idsOf(rows[1]!)).toEqual(['tcp-license:generate:bf6', 'tcp-license:mine:bf6', 'tcp-pay:manage']);
    expect(rows[2]![0]!.custom_id).toBe('tcp-pay:reset:bf6');
  });

  it('without payments: no plans, no reset, the license tools still there', () => {
    paymentsOff();
    const rows = rowsOf(buildGameDesk(gameById('dayz')));
    expect(rows.map(idsOf)).toEqual([['link:Download Free'], ['tcp-license:generate:dayz', 'tcp-license:mine:dayz']]);
    expect(buildGameDesk(gameById('dayz')).embeds[1]!.toJSON().description).not.toContain('RESET MY CODE');
  });
});

describe('the paid reset is for one game', () => {
  function press(customId: string) {
    const editReply = vi.fn(async (_message: Record<string, unknown>) => undefined);
    const interaction = {
      isButton: () => true,
      customId,
      guildId: 'g1',
      channelId: 'c-desk',
      user: { id: 'u1' },
      deferReply: async () => undefined,
      editReply,
    } as unknown as Interaction;
    return { interaction, editReply };
  }

  it('asks about, and charges for, the game whose button was pressed', async () => {
    const asked: [string, string][] = [];
    const create = usePayments(async (user, game) => {
      asked.push([user, game]);
      return null;
    });
    await handlePaymentInteraction(press('tcp-pay:reset:bf6').interaction);
    await handlePaymentInteraction(press(RESET_ID).interaction);
    expect(asked).toEqual([
      ['u1', 'bf6'],
      ['u1', 'dayz'],
    ]);
    const [bf6, dayz] = create.mock.calls.map(([options]) => options as { metadata: Record<string, string>; line_items: { price_data: { product_data: { name: string } } }[] });
    expect(bf6!.metadata).toMatchObject({ discord_user_id: 'u1', kind: 'license-reset', game: 'bf6' });
    expect(bf6!.line_items[0]!.price_data.product_data.name).toBe('T.C.P license reset · Battlefield 6');
    expect(dayz!.metadata.game).toBe('dayz');
    expect(dayz!.line_items[0]!.price_data.product_data.name).toBe('T.C.P license reset');
  });

  it('resets the game the payment was for (DayZ when the payment names none)', async () => {
    const stripe = new Stripe('sk_test_not_used');
    const resets: [string, string][] = [];
    const events = new Set<string>();
    const store = {
      getByUser: async () => null,
      claimEvent: async (id: string) => (events.has(id) ? false : (events.add(id), true)),
      releaseEvent: async (id: string) => void events.delete(id),
    } as unknown as PaymentStore;
    usePaymentsForTests({ stripe, store, grantDays: async () => 0, onResetPaid: async (user, game) => void resets.push([user, game]) });
    const paid = (id: string, metadata: Record<string, string>) => {
      const payload = JSON.stringify({
        id,
        object: 'event',
        type: 'checkout.session.completed',
        data: { object: { id: `cs_${id}`, object: 'checkout.session', mode: 'payment', payment_status: 'paid', client_reference_id: 'u9', customer: null, amount_total: 299, currency: 'usd', metadata } },
      });
      return handleStripeWebhook(Buffer.from(payload), stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_test_secret' }));
    };
    await paid('evt_1', { discord_user_id: 'u9', kind: 'license-reset', game: 'bf6' });
    await paid('evt_2', { discord_user_id: 'u9', kind: 'license-reset' });
    await paid('evt_3', { discord_user_id: 'u9', kind: 'license-reset', game: 'rust' });
    expect(resets).toEqual([
      ['u9', 'bf6'],
      ['u9', 'dayz'],
      ['u9', 'dayz'],
    ]);
  });
});

describe('each game has its own daily code limit', () => {
  const eliteRole = { id: 'role-elite', name: 'Elite Supporter', managed: false, permissions: { any: () => false } };
  const guild = {
    roles: { cache: { get: (id: string) => (id === 'role-elite' ? eliteRole : undefined) } },
    members: { fetch: async () => ({ roles: { cache: { has: (id: string) => id === 'role-elite' } } }) },
  };
  const client = {
    guilds: { cache: { get: () => guild } },
    users: { fetch: async () => ({ send: async () => undefined }) },
  } as unknown as Client;

  function submit(customId: string, challenge: number) {
    const editReply = vi.fn(async (_message: Record<string, unknown>) => undefined);
    const interaction = {
      isButton: () => false,
      isModalSubmit: () => true,
      isUserSelectMenu: () => false,
      customId,
      user: { id: 'u1' },
      client,
      guild: null,
      fields: { getTextInputValue: () => String(challenge) },
      deferReply: async () => undefined,
      reply: vi.fn(async () => undefined),
      editReply,
    } as unknown as Interaction;
    return { interaction, editReply };
  }

  type Reply = { embeds?: { toJSON(): { title?: string; description?: string; fields?: { name: string; value: string }[] } }[]; components?: { toJSON(): { components: Button[] } }[] };
  async function generate(customId: string, challenge: number): Promise<{ title: string; text: string; code?: string; buttons: string[] }> {
    const { interaction, editReply } = submit(customId, challenge);
    expect(await handleLicenseInteraction(interaction)).toBe(true);
    const reply = editReply.mock.calls.at(-1)![0] as Reply;
    const embed = reply.embeds![0]!.toJSON();
    return {
      title: embed.title ?? '',
      text: embed.description ?? '',
      code: embed.fields?.find((field) => field.name === 'Your code')?.value.replace(/`/g, ''),
      buttons: (reply.components ?? []).flatMap((row) => row.toJSON().components.map((button) => button.custom_id ?? '')),
    };
  }

  it('counts DayZ and Battlefield 6 codes apart, with each game’s own key and reset', async () => {
    useMemoryStateForTests();
    usePayments();
    const records = new LicenseRecords(memoryConnection());
    await records.init();
    await records.setExpiry('u1', Date.now() + 30 * DAY);
    useLicenseStoreForTests(records);
    const tier = tierForDaysLeft(30)!;
    try {
      // One DayZ code a day (LICENSE_MAX_CODES 1): the second Zen hits the limit, from the old panel's form too.
      const first = await generate('tcp-license:modal:dayz', 11111);
      expect(first.title).toBe('Your T.C.P. license code');
      expect(first.code).toBe(String(gameById('dayz').codeFor(11111, tier)));
      const limited = await generate('tcp-license:modal', 22222);
      expect(limited.text).toContain('1 DayZ code in the last day');
      expect(limited.buttons).toEqual([RESET_ID]);

      // Battlefield 6 has its own count, and its own key: the same number gets a different code.
      const bf6 = await generate('tcp-license:modal:bf6', 11111);
      expect(bf6.title).toBe('Your T.C.P. Battlefield 6 license code');
      expect(bf6.code).toBe(String(gameById('bf6').codeFor(11111, tier)));
      expect(bf6.code).not.toBe(first.code);
      expect(bf6.text).toContain('only unlocks the Battlefield 6 script');
      const bf6Limited = await generate('tcp-license:modal:bf6', 33333);
      expect(bf6Limited.text).toContain('1 Battlefield 6 code in the last day');
      expect(bf6Limited.buttons).toEqual(['tcp-pay:reset:bf6']);

      expect((await records.listCodesSince('u1', 0, 'dayz')).map((code) => code.challenge)).toEqual([11111]);
      expect((await records.listCodesSince('u1', 0, 'bf6')).map((code) => code.challenge)).toEqual([11111]);

      // A paid Battlefield 6 reset frees Battlefield 6 only.
      await resetDailyLimitPaid(client, 'u1', 'bf6');
      expect((await generate('tcp-license:modal:bf6', 33333)).code).toBe(String(gameById('bf6').codeFor(33333, tier)));
      expect((await generate('tcp-license:modal:dayz', 22222)).text).toContain('which is the limit');

      // The weekly cap on paid resets counts per game too.
      await resetDailyLimitPaid(client, 'u1', 'bf6');
      expect(await paidResetRefusal('u1', 'bf6')).toContain('2 paid Battlefield 6 resets');
      expect(await paidResetRefusal('u1', 'dayz')).toBeNull();
    } finally {
      useLicenseStoreForTests(null);
    }
  });

  it('refuses a game that has no key yet', async () => {
    const records = new LicenseRecords(memoryConnection());
    await records.init();
    useLicenseStoreForTests(records);
    try {
      const reply = vi.fn(async (_message: Record<string, unknown>) => undefined);
      const interaction = { isButton: () => true, isModalSubmit: () => false, isUserSelectMenu: () => false, customId: 'tcp-license:generate:gta5', user: { id: 'u1' }, client, reply } as unknown as Interaction;
      expect(await handleLicenseInteraction(interaction)).toBe(true);
      const embed = (reply.mock.calls[0]![0] as Reply).embeds![0]!.toJSON();
      expect(embed.description).toContain('GTA V codes are not available yet');
    } finally {
      useLicenseStoreForTests(null);
    }
  });
});
