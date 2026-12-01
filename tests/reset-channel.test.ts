import { existsSync } from 'node:fs';
import Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';
import type { Interaction } from 'discord.js';
import type { PaymentStore } from '../src/payments/paymentStore.js';

// These modules read the bot's environment when they load, so give them the values they need first.
process.env.DISCORD_TOKEN ??= 'test-token';
process.env.DISCORD_CLIENT_ID ??= 'test-client';
process.env.DISCORD_GUILD_ID ??= 'test-guild';
process.env.STRIPE_PRICE_ID ??= 'price_test';
const { RESET_CHANNEL_NAME, buildResetPanel, isResetChannelName } = await import('../src/premium/resetChannel.js');
const { LICENSE_BUTTON_ID, resetUselessReason } = await import('../src/license/licensePanel.js');
const { RESET_ID, bigResetButton, handlePaymentInteraction, paymentsEnabled, resetPriceText, usePaymentsForTests } = await import('../src/payments/stripeBilling.js');

const elite = { isOwner: false, isElite: true, roleName: 'Elite Supporter', daysLeft: 20, zens: 1, issuedToday: 1, maxPerDay: 1 };

function usePayments(refusal: string | null = null) {
  const create = vi.fn(async (_options: Record<string, unknown>) => ({ url: 'https://checkout.stripe.com/c/pay/test' }));
  const stripe = { checkout: { sessions: { create } } } as unknown as Stripe;
  const store = { getByUser: async () => null } as unknown as PaymentStore;
  usePaymentsForTests({ stripe, store, grantDays: async () => 0, canPayReset: async () => refusal });
  return create;
}

function press() {
  const editReply = vi.fn(async (_message: Record<string, unknown>) => undefined);
  const interaction = {
    isButton: () => true,
    customId: RESET_ID,
    guildId: 'g1',
    channelId: 'c-reset',
    user: { id: 'u1' },
    deferReply: async () => undefined,
    editReply,
  } as unknown as Interaction;
  return { interaction, editReply };
}

describe('reset-code channel', () => {
  it('finds its channel by name, whatever the emoji', () => {
    expect(isResetChannelName(RESET_CHANNEL_NAME)).toBe(true);
    expect(isResetChannelName('reset code')).toBe(true);
    expect(isResetChannelName('reset-codes')).toBe(true);
    expect(isResetChannelName('license-codes')).toBe(false);
    expect(isResetChannelName('elite-hub')).toBe(false);
  });

  it('has the big red button first, then Generate, and says what it costs', () => {
    usePayments();
    expect(paymentsEnabled()).toBe(true);
    const panel = buildResetPanel()!;
    const rows = panel.components.map((row) => row.toJSON().components as { custom_id: string; label: string; style: number }[]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveLength(1);
    expect(rows[0]![0]).toMatchObject({ custom_id: RESET_ID, style: 4 });
    expect(rows[0]![0]!.label).toContain('RESET MY CODE');
    expect(rows[0]![0]!.label).toContain(resetPriceText());
    expect(rows[1]![0]!.custom_id).toBe(LICENSE_BUTTON_ID);
    const text = panel.embeds[0]!.data.description ?? '';
    expect(text).toContain(resetPriceText());
    expect(text).toContain('One payment, nothing recurring');
    expect(text).toContain('free, a day after your last code');
    expect(text).not.toMatch(/licence/i);
    expect(panel.embeds[0]!.data.image?.url).toBe('attachment://tcp-reset-button.gif');
    expect(existsSync('assets/reset/tcp-reset-button.gif')).toBe(true);
  });

  it('is wide, and the blanks that make it so survive Discord trimming the label', () => {
    usePayments();
    const label = bigResetButton()!.toJSON() as { label: string };
    expect(label.label.length).toBeGreaterThan(30);
    expect(label.label.length).toBeLessThanOrEqual(80);
    expect(label.label.trim()).toBe(label.label);
  });
});

describe('never paying for a reset that cannot help', () => {
  it('lets an Elite Supporter at the limit through', () => {
    expect(resetUselessReason(elite)).toBeNull();
  });

  it('sends a member with a code left to Generate, free', () => {
    const reason = resetUselessReason({ ...elite, issuedToday: 0 })!;
    expect(reason).toContain('**free**');
    expect(reason).toContain('not been charged');
    expect(resetUselessReason({ ...elite, issuedToday: 1, maxPerDay: 3 })).toContain('2 codes');
  });

  it('refuses members who are not Elite, have no days left, or are paused for code sharing', () => {
    expect(resetUselessReason({ ...elite, isElite: false }, '123')).toContain('<#123>');
    expect(resetUselessReason({ ...elite, isElite: false })).toContain('not been charged');
    expect(resetUselessReason({ ...elite, daysLeft: 0 })).toContain('run out');
    expect(resetUselessReason({ ...elite, zens: 3 })).toContain('3 different Zens');
  });

  it('lets the owner through to see it work', () => {
    expect(resetUselessReason({ ...elite, isOwner: true, isElite: false, daysLeft: 0, issuedToday: 0 })).toBeNull();
  });

  it('opens no checkout when refused, and says why', async () => {
    const create = usePayments('You do not need a reset.');
    const { interaction, editReply } = press();
    expect(await handlePaymentInteraction(interaction)).toBe(true);
    expect(create).not.toHaveBeenCalled();
    expect(JSON.stringify(editReply.mock.calls[0]![0])).toContain('You do not need a reset.');
  });

  it('opens one checkout for the member and brings them back to the channel', async () => {
    const create = usePayments();
    const { interaction, editReply } = press();
    expect(await handlePaymentInteraction(interaction)).toBe(true);
    expect(create).toHaveBeenCalledTimes(1);
    const options = create.mock.calls[0]![0] as { mode: string; success_url: string; client_reference_id: string; metadata: { kind: string } };
    expect(options).toMatchObject({ mode: 'payment', client_reference_id: 'u1', metadata: { kind: 'license-reset' } });
    expect(options.success_url).toMatch(/\/c-reset$/);
    expect(JSON.stringify(editReply.mock.calls[0]![0])).toContain('checkout.stripe.com');
  });
});
