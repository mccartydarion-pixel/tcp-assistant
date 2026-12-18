import { existsSync, statSync } from 'node:fs';
import Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';
import type { Interaction } from 'discord.js';
import type { PaymentStore } from '../src/payments/paymentStore.js';
import type { SubscriptionRecord } from '../src/payments/paymentRules.js';

// These modules read the bot's environment when they load, so give them the values they need first.
process.env.DISCORD_TOKEN ??= 'test-token';
process.env.DISCORD_CLIENT_ID ??= 'test-client';
process.env.DISCORD_GUILD_ID ??= 'test-guild';
process.env.STRIPE_PRICE_ID = 'price_premium';
process.env.STRIPE_MYTHRIL_PRICE_ID = 'price_mythril';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';
process.env.UPGRADE_CHANNEL_ID = 'c-upgrade';
process.env.LICENSE_SECRET_MYTHRIL = '1234,5678,2345,6789,3456,7890';
const { buildUpgradePanel, isUpgradeChannelName, UPGRADE_COLOUR } = await import('../src/premium/upgradeChannel.js');
const { handlePaymentInteraction, handleStripeWebhook, mythrilEnabled, usePaymentsForTests } = await import('../src/payments/stripeBilling.js');
const { GAMES, MYTHRIL_GAME_ID, gameById, licenseChannelId } = await import('../src/games/registry.js');
const { checkRelease } = await import('../src/premium/premium.js');

function memoryStore(record: SubscriptionRecord | null = null): PaymentStore {
  const records = new Map<string, SubscriptionRecord>(record ? [[record.discordUserId, record]] : []);
  const events = new Set<string>();
  return {
    kind: 'sqlite',
    async init() {},
    async getByUser(id: string) {
      return records.get(id) ?? null;
    },
    async getByCustomer(customerId: string) {
      return [...records.values()].find((r) => r.customerId === customerId) ?? null;
    },
    async save(r: SubscriptionRecord) {
      records.set(r.discordUserId, r);
    },
    async claimEvent(id: string) {
      if (events.has(id)) return false;
      events.add(id);
      return true;
    },
    async releaseEvent(id: string) {
      events.delete(id);
    },
  } as unknown as PaymentStore;
}

const live = (subscriptionId = 'sub_1'): SubscriptionRecord => ({
  discordUserId: 'u1',
  customerId: 'cus_1',
  subscriptionId,
  status: 'active',
  cancelAtPeriodEnd: false,
  currentPeriodEnd: 1_900_000_000,
  updatedAt: 0,
});

const subscription = (price: string, interval: 'month' | 'year' = 'month') => ({
  id: 'sub_1',
  status: 'active',
  metadata: { discord_user_id: 'u1' },
  items: { data: [{ id: 'si_1', price: { id: price, recurring: { interval, interval_count: 1 } } }] },
});

function usePayments(options: { record?: SubscriptionRecord | null; current?: ReturnType<typeof subscription> | null } = {}) {
  const create = vi.fn(async (_options: Record<string, unknown>) => ({ url: 'https://checkout.stripe.com/c/pay/test' }));
  const update = vi.fn(async (_id: string, _options: Record<string, unknown>) => ({}));
  const portal = vi.fn(async (_options: Record<string, unknown>) => ({ url: 'https://billing.stripe.com/p/session/test' }));
  const onMythril = vi.fn(async (_user: string, _on: boolean) => undefined);
  const stripe = {
    checkout: { sessions: { create } },
    subscriptions: { retrieve: async () => options.current ?? null, update },
    billingPortal: { sessions: { create: portal } },
  } as unknown as Stripe;
  usePaymentsForTests({ stripe, store: memoryStore(options.record ?? null), grantDays: async () => 0, onMythril });
  return { create, update, portal, onMythril };
}

function press(customId: string) {
  const editReply = vi.fn(async (_message: Record<string, unknown>) => undefined);
  const interaction = {
    isButton: () => true,
    customId,
    guildId: 'g1',
    channelId: 'c-upgrade',
    user: { id: 'u1', username: 'member' },
    deferReply: async () => undefined,
    editReply,
  } as unknown as Interaction;
  return { interaction, editReply };
}

const replyText = (editReply: ReturnType<typeof press>['editReply']) => JSON.stringify(editReply.mock.calls.at(-1)?.[0] ?? {});

describe('Upgrade panel (T.C.P MYTHRIL)', () => {
  it('finds its channel by name, whatever the emoji', () => {
    expect(isUpgradeChannelName('💎・upgrade')).toBe(true);
    expect(isUpgradeChannelName('upgrade-now')).toBe(true);
    expect(isUpgradeChannelName('elite-hub')).toBe(false);
  });

  it('has the Upgrade button, then Generate and Download for members, and the animated banner', () => {
    usePayments();
    expect(mythrilEnabled()).toBe(true);
    const panel = buildUpgradePanel()!;
    const rows = panel.components.map((row) => row.toJSON().components as { custom_id: string; label: string; style: number }[]);
    expect(rows[0]).toEqual([expect.objectContaining({ custom_id: 'tcp-pay:mythril', label: 'Upgrade', style: 1 })]);
    expect(rows[1]!.map((button) => button.custom_id)).toEqual(['tcp-license:generate:mythril', 'tcp-premium:download:mythril']);
    const embed = panel.embeds[0]!.toJSON();
    expect(embed.title).toContain('MYTHRIL');
    expect(JSON.stringify(embed)).toContain('M.A.R.S.');
    expect(JSON.stringify(embed)).toContain('$10 / month');
    expect(embed.image?.url).toBe('attachment://tcp-upgrade.gif');
    expect(embed.color).toBe(UPGRADE_COLOUR);
    expect(existsSync('assets/upgrade/tcp-upgrade.gif')).toBe(true);
    // Discord's attachment limit for a bot without server boosts is 10 MB.
    expect(statSync('assets/upgrade/tcp-upgrade.gif').size).toBeLessThan(8 * 1024 * 1024);
  });
});

describe('Upgrade button', () => {
  it('opens a $10 MYTHRIL Checkout for a member with no subscription', async () => {
    const { create, update } = usePayments();
    const { interaction, editReply } = press('tcp-pay:mythril');
    expect(await handlePaymentInteraction(interaction)).toBe(true);
    expect(update).not.toHaveBeenCalled();
    const options = create.mock.calls[0]![0] as { mode: string; line_items: { price: string }[]; client_reference_id: string; metadata: Record<string, string>; subscription_data: { metadata: Record<string, string> } };
    expect(options.mode).toBe('subscription');
    expect(options.line_items).toEqual([{ price: 'price_mythril', quantity: 1 }]);
    expect(options.client_reference_id).toBe('u1');
    expect(options.metadata.plan).toBe('mythril');
    expect(options.subscription_data.metadata).toMatchObject({ discord_user_id: 'u1', plan: 'mythril' });
    expect(replyText(editReply)).toContain('checkout.stripe.com');
  });

  it('asks a monthly Premium member to confirm, then switches their own subscription (never a second one)', async () => {
    const first = usePayments({ record: live(), current: subscription('price_premium') });
    const ask = press('tcp-pay:mythril');
    await handlePaymentInteraction(ask.interaction);
    expect(first.create).not.toHaveBeenCalled();
    expect(first.update).not.toHaveBeenCalled();
    expect(replyText(ask.editReply)).toContain('tcp-pay:mythril-confirm');

    const confirm = usePayments({ record: live(), current: subscription('price_premium') });
    const yes = press('tcp-pay:mythril-confirm');
    await handlePaymentInteraction(yes.interaction);
    expect(confirm.create).not.toHaveBeenCalled();
    expect(confirm.update).toHaveBeenCalledTimes(1);
    const [id, options] = confirm.update.mock.calls[0]! as [string, Record<string, unknown>];
    expect(id).toBe('sub_1');
    expect(options).toMatchObject({
      items: [{ id: 'si_1', price: 'price_mythril' }],
      proration_behavior: 'always_invoice',
      payment_behavior: 'error_if_incomplete',
      metadata: { discord_user_id: 'u1', plan: 'mythril' },
    });
  });

  it('says so, and changes nothing, when the card is declined on the switch', async () => {
    const payments = usePayments({ record: live(), current: subscription('price_premium') });
    payments.update.mockRejectedValueOnce(new Error('card_declined'));
    const yes = press('tcp-pay:mythril-confirm');
    await handlePaymentInteraction(yes.interaction);
    expect(replyText(yes.editReply)).toContain('Upgrade not done');
  });

  it('opens their own Stripe page for a member already on MYTHRIL', async () => {
    const { create, update, portal } = usePayments({ record: live(), current: subscription('price_mythril') });
    for (const id of ['tcp-pay:mythril', 'tcp-pay:mythril-confirm']) {
      const { interaction, editReply } = press(id);
      await handlePaymentInteraction(interaction);
      expect(replyText(editReply)).toContain('billing.stripe.com');
    }
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(portal).toHaveBeenCalledTimes(2);
  });

  it('sends a yearly Premium member to a ticket instead of switching them', async () => {
    const { create, update } = usePayments({ record: live(), current: subscription('price_premium_yearly', 'year') });
    const { interaction, editReply } = press('tcp-pay:mythril-confirm');
    await handlePaymentInteraction(interaction);
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(replyText(editReply)).toContain('ticket');
  });
});

describe('MYTHRIL role follows the subscription', () => {
  const stripe = new Stripe('sk_test_not_used');
  const signed = (event: object) => {
    const payload = JSON.stringify(event);
    return { body: Buffer.from(payload), signature: stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_test_secret' }) };
  };
  const changed = (id: string, price: string, type = 'customer.subscription.updated', status = 'active') =>
    signed({
      id,
      object: 'event',
      type,
      data: {
        object: {
          id: 'sub_1',
          object: 'subscription',
          customer: 'cus_1',
          status,
          cancel_at_period_end: false,
          cancel_at: null,
          metadata: { discord_user_id: 'u1' },
          items: { data: [{ id: 'si_1', price: { id: price }, current_period_end: 1_900_000_000 }] },
        },
      },
    });

  it('on for the MYTHRIL price, off for Premium, off when it ends', async () => {
    const { onMythril } = usePayments({ record: live() });
    const realStripe = { webhooks: stripe.webhooks } as unknown as Stripe;
    usePaymentsForTests({ stripe: realStripe, store: memoryStore(live()), grantDays: async () => 0, onMythril });
    for (const [event, expected] of [
      [changed('evt_1', 'price_mythril'), true],
      [changed('evt_2', 'price_premium'), false],
      [changed('evt_3', 'price_mythril', 'customer.subscription.deleted', 'canceled'), false],
      [changed('evt_4', 'price_mythril', 'customer.subscription.updated', 'incomplete'), false],
    ] as const) {
      expect((await handleStripeWebhook(event.body, event.signature)).status).toBe(200);
      expect(onMythril.mock.calls.at(-1)).toEqual(['u1', expected]);
    }
  });
});

describe('MYTHRIL is its own product', () => {
  it('has no script-channel desk; its tools are on the Upgrade panel', () => {
    const mythril = gameById(MYTHRIL_GAME_ID);
    expect(mythril.addOn).toBe(true);
    expect(mythril.hasDesk).toBe(false);
    expect(licenseChannelId(MYTHRIL_GAME_ID)).toBe('c-upgrade');
    expect(GAMES.filter((game) => game.addOn).map((game) => game.id)).toEqual(['mythril']);
  });

  it('takes only the MYTHRIL release, and a MYTHRIL file is never taken as DayZ', () => {
    const body = Array.from({ length: 60 }, (_, i) => `define z${i.toString(16)} = ${i};`).join('\n');
    const file = `/* T.C.P MYTHRIL B2 - M.A.R.S., the Mythril Anti-Recoil System (scrambled) */\n${body}`;
    expect(checkRelease('T.C.P MYTHRIL Premium.gpc', file, 'mythril')).toEqual({ ok: true });
    expect(checkRelease('T.C.P MYTHRIL Premium.gpc', file, 'dayz').ok).toBe(false);
    expect(checkRelease('T.C.P Premium.gpc', body, 'mythril').ok).toBe(false);
  });
});
