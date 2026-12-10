import type { Connection } from '../database/connection.js';
import { connection as sharedConnection } from '../database/database.js';
import { Repository, type TableSpec } from '../database/repository.js';
import type { SubscriptionRecord } from './paymentRules.js';

/**
 * Who pays: each member's Stripe customer and subscription, and the Stripe events already handled (Stripe
 * resends events, and each payment must add days only once). Postgres when DATABASE_URL points at one,
 * otherwise the local SQLite file. One Premium covers every game, so nothing here belongs to a game.
 */
export interface PaymentStore {
  readonly kind: 'postgres' | 'sqlite';
  init(): Promise<void>;
  getByUser(discordUserId: string): Promise<SubscriptionRecord | null>;
  getByCustomer(customerId: string): Promise<SubscriptionRecord | null>;
  save(record: SubscriptionRecord): Promise<void>;
  /** Marks a Stripe event as being handled. False when it already was: skip it. */
  claimEvent(eventId: string, now: number): Promise<boolean>;
  /** Handling failed: let Stripe's retry try again. */
  releaseEvent(eventId: string): Promise<void>;
}

interface EventRecord {
  eventId: string;
  receivedAt: number;
}

export const STRIPE_SUBSCRIPTIONS: TableSpec<SubscriptionRecord> = {
  table: 'stripe_subscriptions',
  columns: {
    discordUserId: { column: 'discord_user_id', type: 'text' },
    customerId: { column: 'customer_id', type: 'text' },
    subscriptionId: { column: 'subscription_id', type: 'text', nullable: true },
    status: { column: 'status', type: 'text' },
    cancelAtPeriodEnd: { column: 'cancel_at_period_end', type: 'boolean', default: false },
    currentPeriodEnd: { column: 'current_period_end', type: 'bigint', nullable: true },
    updatedAt: { column: 'updated_at', type: 'bigint' },
  },
  primaryKey: ['discordUserId'],
  indexes: [{ name: 'stripe_subscriptions_customer', fields: ['customerId'] }],
};

export const STRIPE_EVENTS: TableSpec<EventRecord> = {
  table: 'stripe_events',
  columns: {
    eventId: { column: 'event_id', type: 'text' },
    receivedAt: { column: 'received_at', type: 'bigint' },
  },
  primaryKey: ['eventId'],
};

export class PaymentRecords implements PaymentStore {
  readonly subscriptions: Repository<SubscriptionRecord>;
  readonly events: Repository<EventRecord>;

  constructor(private readonly connection: Connection = sharedConnection()) {
    this.subscriptions = new Repository(connection, STRIPE_SUBSCRIPTIONS);
    this.events = new Repository(connection, STRIPE_EVENTS);
  }

  get kind(): 'postgres' | 'sqlite' {
    return this.connection.kind;
  }

  async init(): Promise<void> {
    await this.subscriptions.ensure();
    await this.events.ensure();
  }

  async getByUser(discordUserId: string): Promise<SubscriptionRecord | null> {
    return this.subscriptions.first({ discordUserId });
  }

  async getByCustomer(customerId: string): Promise<SubscriptionRecord | null> {
    return this.subscriptions.first({ customerId }, { orderBy: 'updatedAt', descending: true });
  }

  async save(record: SubscriptionRecord): Promise<void> {
    await this.subscriptions.upsert(record, { update: this.subscriptions.fields().filter((field) => field !== 'discordUserId') });
  }

  async claimEvent(eventId: string, now: number): Promise<boolean> {
    return this.events.insertIfAbsent({ eventId, receivedAt: now });
  }

  async releaseEvent(eventId: string): Promise<void> {
    await this.events.delete({ eventId });
  }
}

export function createPaymentStore(): PaymentStore {
  return new PaymentRecords();
}
