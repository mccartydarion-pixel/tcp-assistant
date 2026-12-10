import { sql, type Kysely } from 'kysely';
import type { Connection, DatabaseKind } from './connection.js';

/**
 * Generic create / read / update / delete for one table, written once for Postgres and SQLite.
 *
 * A store describes its table once (a TableSpec: each field of its record, the column it lives in and its type)
 * and gets the everyday queries from this class. Queries a table needs that are not plain CRUD (a conditional
 * upsert, a count of one kind) are written in the store itself, on the same connection, with Kysely.
 *
 * Records use the store's field names (camelCase); the table keeps its own column names, so tables made by an
 * earlier version of the bot are used as they are. ensure() makes a missing table and adds missing columns,
 * and never changes or drops anything that is already there.
 */

export type ColumnType = 'text' | 'integer' | 'bigint' | 'boolean' | 'bytes';

export interface ColumnSpec {
  /** The column's name in the table. */
  readonly column: string;
  readonly type: ColumnType;
  readonly nullable?: boolean;
  /** The value existing rows get when the column is added later. A NOT NULL column added later needs one. */
  readonly default?: string | number | boolean;
  /** An integer key the database numbers itself (1, 2, 3 ...): Postgres SERIAL, SQLite INTEGER PRIMARY KEY
   *  AUTOINCREMENT. It must be the table's whole primary key; insertReturning() gives the number a row got. */
  readonly autoIncrement?: boolean;
}

export type Field<R> = keyof R & string;

export interface TableSpec<R> {
  readonly table: string;
  readonly columns: { readonly [K in keyof R]-?: ColumnSpec };
  readonly primaryKey: readonly Field<R>[];
  readonly unique?: readonly (readonly Field<R>[])[];
  readonly indexes?: readonly { readonly name: string; readonly fields: readonly Field<R>[] }[];
}

/** A range test on one field: every bound given must hold. */
export interface Range<V> {
  readonly gte?: V;
  readonly gt?: V;
  readonly lte?: V;
  readonly lt?: V;
}

/** Equality (null matches IS NULL) or a range, per field; fields left out are not tested. */
export type Where<R> = { readonly [K in keyof R]?: R[K] | Range<NonNullable<R[K]>> };

export interface ListOptions<R> {
  readonly orderBy?: Field<R>;
  readonly descending?: boolean;
  readonly limit?: number;
}

export interface UpsertOptions<R> {
  /** Fields an existing row takes from the new record. Default: every field of the record but the key. */
  readonly update?: readonly Field<R>[];
  /** Fields an existing row keeps when it already has a value (a null is still filled in). */
  readonly keep?: readonly Field<R>[];
}

const RANGE_OPERATORS = [
  ['gte', '>='],
  ['gt', '>'],
  ['lte', '<='],
  ['lt', '<'],
] as const;

function isRange(value: unknown): value is Range<unknown> {
  if (value === null || typeof value !== 'object' || Buffer.isBuffer(value) || value instanceof Uint8Array) return false;
  return RANGE_OPERATORS.some(([bound]) => bound in value);
}

function sqlType(type: ColumnType, kind: DatabaseKind, autoIncrement = false): 'text' | 'integer' | 'bigint' | 'boolean' | 'bytea' | 'blob' | 'serial' {
  if (autoIncrement) return kind === 'postgres' ? 'serial' : 'integer';
  switch (type) {
    case 'text':
      return 'text';
    case 'integer':
      return 'integer';
    case 'bigint':
      return kind === 'postgres' ? 'bigint' : 'integer';
    case 'boolean':
      return kind === 'postgres' ? 'boolean' : 'integer';
    case 'bytes':
      return kind === 'postgres' ? 'bytea' : 'blob';
  }
}

export class Repository<R extends object> {
  constructor(
    protected readonly connection: Connection,
    readonly spec: TableSpec<R>,
  ) {}

  protected get db(): Kysely<any> {
    return this.connection.db;
  }

  get kind(): DatabaseKind {
    return this.connection.kind;
  }

  get table(): string {
    return this.spec.table;
  }

  /** The record's fields, in the order the spec lists them. */
  fields(): Field<R>[] {
    return Object.keys(this.spec.columns) as Field<R>[];
  }

  /** The column a field is stored in. */
  column(field: Field<R>): string {
    const spec = this.spec.columns[field];
    if (!spec) throw new Error(`${this.spec.table} has no field ${field}`);
    return spec.column;
  }

  /** Makes the table when it is missing and adds any missing column. Never changes or drops what is there. */
  async ensure(): Promise<void> {
    const { table, columns, primaryKey, unique = [], indexes = [] } = this.spec;
    const numbered = this.fields().filter((field) => columns[field].autoIncrement);
    if (numbered.length > 0 && (numbered.length > 1 || primaryKey.length !== 1 || primaryKey[0] !== numbered[0])) {
      throw new Error(`${table}: a column the database numbers must be the whole primary key`);
    }
    let create = this.db.schema.createTable(table).ifNotExists();
    for (const field of this.fields()) {
      const spec = columns[field];
      create = create.addColumn(spec.column, sqlType(spec.type, this.kind, spec.autoIncrement), (column) =>
        spec.autoIncrement ? this.numberedKey(column) : this.constrain(column, spec),
      );
    }
    // A numbered key is declared on its column (SQLite's AUTOINCREMENT allows nothing else).
    if (numbered.length === 0) create = create.addPrimaryKeyConstraint(`${table}_pkey`, primaryKey.map((field) => this.column(field)) as never);
    unique.forEach((fields, index) => {
      create = create.addUniqueConstraint(`${table}_unique_${index + 1}`, fields.map((field) => this.column(field)) as never);
    });
    await create.execute();

    const present = new Set(await this.existingColumns());
    for (const field of this.fields()) {
      const spec = columns[field];
      if (present.has(spec.column)) continue;
      if (!spec.nullable && spec.default === undefined) {
        throw new Error(`${table}.${spec.column} is missing, and a NOT NULL column needs a default to be added to existing rows`);
      }
      await this.db.schema
        .alterTable(table)
        .addColumn(spec.column, sqlType(spec.type, this.kind), (column) => this.constrain(column, spec))
        .execute();
    }
    for (const index of indexes) {
      await this.db.schema
        .createIndex(index.name)
        .ifNotExists()
        .on(table)
        .columns(index.fields.map((field) => this.column(field)))
        .execute();
    }
  }

  /** The first record matching, in the order asked for. */
  async first(where: Where<R> = {}, options: ListOptions<R> = {}): Promise<R | null> {
    const [record] = await this.list(where, { ...options, limit: 1 });
    return record ?? null;
  }

  async list(where: Where<R> = {}, options: ListOptions<R> = {}): Promise<R[]> {
    let query = this.applyWhere(this.db.selectFrom(this.spec.table).selectAll(), where);
    if (options.orderBy) query = query.orderBy(this.column(options.orderBy), options.descending ? 'desc' : 'asc');
    if (options.limit !== undefined) query = query.limit(options.limit);
    const rows = (await query.execute()) as Record<string, unknown>[];
    return rows.map((row) => this.fromRow(row));
  }

  async exists(where: Where<R>): Promise<boolean> {
    const row = await this.applyWhere(this.db.selectFrom(this.spec.table).select(sql<number>`1`.as('found')), where)
      .limit(1)
      .executeTakeFirst();
    return row !== undefined;
  }

  async count(where: Where<R> = {}): Promise<number> {
    const row = (await this.applyWhere(
      this.db.selectFrom(this.spec.table).select((eb: any) => eb.fn.countAll().as('total')),
      where,
    ).executeTakeFirst()) as { total: number | string | bigint } | undefined;
    return Number(row?.total ?? 0);
  }

  /** The largest value of a number field among the matching records (null when none match or all are null). */
  async max(field: Field<R>, where: Where<R> = {}): Promise<number | null> {
    const row = (await this.applyWhere(
      this.db.selectFrom(this.spec.table).select((eb: any) => eb.fn.max(this.column(field)).as('top')),
      where,
    ).executeTakeFirst()) as { top: number | string | bigint | null } | undefined;
    return row?.top === null || row?.top === undefined ? null : Number(row.top);
  }

  async insert(record: R): Promise<void> {
    await this.db.insertInto(this.spec.table).values(this.toRow(record)).execute();
  }

  /** Inserts the record and gives back the value the database put in one field (a numbered key). */
  async insertReturning<F extends Field<R>>(record: Partial<R>, field: F): Promise<R[F]> {
    const column = this.column(field);
    const row = (await this.db.insertInto(this.spec.table).values(this.toRow(record)).returning(column).executeTakeFirstOrThrow()) as Record<string, unknown>;
    return this.fromDatabase(field, row[column]) as R[F];
  }

  /**
   * SQLite only, and only once: takes over the rows of a table an earlier version of the bot made in the local
   * SQLite file under other names (another table name, or this table's name with other column names), then drops
   * it. oldColumns gives, for each field, the column it was kept in there. Nothing happens on Postgres, when there
   * is no such table, or when the table already has this layout. How many rows were taken over.
   */
  async adoptSqliteLegacy(legacyTable: string, oldColumns: { readonly [K in keyof R]?: string }): Promise<number> {
    if (this.kind !== 'sqlite') return 0;
    const present = new Set(await this.existingColumns(legacyTable));
    const mapped = Object.entries(oldColumns) as [Field<R>, string][];
    if (mapped.length === 0 || !mapped.every(([, old]) => present.has(old))) return 0;
    let source = legacyTable;
    if (legacyTable === this.spec.table) {
      // Same name, old columns: move it aside so the table can be made with its columns.
      source = `${legacyTable}_legacy`;
      await sql`alter table ${sql.table(legacyTable)} rename to ${sql.table(source)}`.execute(this.db);
    }
    await this.ensure();
    const into = sql.join(mapped.map(([field]) => sql.ref(this.column(field))));
    const from = sql.join(mapped.map(([, old]) => sql.ref(old)));
    const result = await sql`insert or ignore into ${sql.table(this.spec.table)} (${into}) select ${from} from ${sql.table(source)}`.execute(this.db);
    await sql`drop table ${sql.table(source)}`.execute(this.db);
    return Number(result.numAffectedRows ?? 0);
  }

  /** Inserts unless the row would clash with one already there (any key or unique field). True when inserted. */
  async insertIfAbsent(record: R): Promise<boolean> {
    const result = await this.db
      .insertInto(this.spec.table)
      .values(this.toRow(record))
      .onConflict((conflict) => conflict.doNothing())
      .executeTakeFirst();
    return Number(result.numInsertedOrUpdatedRows ?? 0) > 0;
  }

  /** Inserts the record, or updates the row with its key (see UpsertOptions). One statement. Fields left out are
   *  left as they are on an existing row (a new row takes the column's default). */
  async upsert(record: Partial<R>, options: UpsertOptions<R> = {}): Promise<void> {
    const keyFields = this.spec.primaryKey;
    const keep = new Set<Field<R>>(options.keep ?? []);
    const update =
      options.update ?? this.fields().filter((field) => !keyFields.includes(field) && (record as Record<string, unknown>)[field] !== undefined);
    const set: Record<string, unknown> = {};
    for (const field of update) {
      const column = this.column(field);
      set[column] = keep.has(field)
        ? sql`coalesce(${sql.ref(`${this.spec.table}.${column}`)}, ${sql.ref(`excluded.${column}`)})`
        : sql.ref(`excluded.${column}`);
    }
    const key = keyFields.map((field) => this.column(field));
    await this.db
      .insertInto(this.spec.table)
      .values(this.toRow(record))
      .onConflict((conflict) => (update.length > 0 ? conflict.columns(key).doUpdateSet(set) : conflict.columns(key).doNothing()))
      .execute();
  }

  /** Changes the matching rows; how many changed. */
  async update(where: Where<R>, patch: Partial<R>): Promise<number> {
    this.requireWhere(where, 'update');
    const result = await this.applyWhere(this.db.updateTable(this.spec.table).set(this.toRow(patch)), where).executeTakeFirst();
    return Number(result.numUpdatedRows ?? 0);
  }

  /** Deletes the matching rows; how many went. An empty filter is refused, so a slip never empties a table. */
  async delete(where: Where<R>): Promise<number> {
    this.requireWhere(where, 'delete');
    const result = await this.applyWhere(this.db.deleteFrom(this.spec.table), where).executeTakeFirst();
    return Number(result.numDeletedRows ?? 0);
  }

  /** The row a record is stored as: column names, and values the database takes. Undefined fields are left out. */
  toRow(record: Partial<R>): Record<string, unknown> {
    const row: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(record) as [Field<R>, unknown][]) {
      if (value === undefined) continue;
      row[this.column(field)] = this.toDatabase(field, value);
    }
    return row;
  }

  /** The record a row read back stands for (numbers as numbers, flags as booleans, bytes as a Buffer). */
  fromRow(row: Record<string, unknown>): R {
    const record: Record<string, unknown> = {};
    for (const field of this.fields()) record[field] = this.fromDatabase(field, row[this.spec.columns[field].column]);
    return record as R;
  }

  private toDatabase(field: Field<R>, value: unknown): unknown {
    if (value === null) return null;
    const { type } = this.spec.columns[field];
    // SQLite has no boolean type and its drivers refuse one.
    if (type === 'boolean' && this.kind === 'sqlite') return value ? 1 : 0;
    return value;
  }

  private fromDatabase(field: Field<R>, value: unknown): unknown {
    if (value === null || value === undefined) return null;
    switch (this.spec.columns[field].type) {
      case 'integer':
      case 'bigint':
        // Postgres sends BIGINT as a string; the values kept here (times, counts) fit a JavaScript number.
        return Number(value);
      case 'boolean':
        return typeof value === 'boolean' ? value : Number(value) !== 0;
      case 'bytes':
        return Buffer.isBuffer(value) ? value : Buffer.from(value as Uint8Array);
      case 'text':
        return String(value);
    }
  }

  private applyWhere<Q>(query: Q, where: Where<R>): Q {
    let filtered = query as any;
    for (const [field, condition] of Object.entries(where) as [Field<R>, unknown][]) {
      if (condition === undefined) continue;
      const column = this.column(field);
      if (condition === null) {
        filtered = filtered.where(column, 'is', null);
      } else if (isRange(condition)) {
        for (const [bound, operator] of RANGE_OPERATORS) {
          const limit = (condition as Record<string, unknown>)[bound];
          if (limit !== undefined) filtered = filtered.where(column, operator, this.toDatabase(field, limit));
        }
      } else {
        filtered = filtered.where(column, '=', this.toDatabase(field, condition));
      }
    }
    return filtered as Q;
  }

  private requireWhere(where: Where<R>, what: string): void {
    if (!Object.values(where).some((value) => value !== undefined)) throw new Error(`Refusing to ${what} every row of ${this.spec.table}`);
  }

  private numberedKey(column: any): any {
    return this.kind === 'postgres' ? column.primaryKey() : column.primaryKey().autoIncrement();
  }

  private constrain(column: any, spec: ColumnSpec): any {
    let constrained = column;
    if (!spec.nullable) constrained = constrained.notNull();
    if (spec.default !== undefined) {
      const value = typeof spec.default === 'boolean' && this.kind === 'sqlite' ? Number(spec.default) : spec.default;
      constrained = constrained.defaultTo(value);
    }
    return constrained;
  }

  private async existingColumns(table = this.spec.table): Promise<string[]> {
    const query =
      this.kind === 'postgres'
        ? sql<{ name: string }>`select column_name as name from information_schema.columns where table_schema = current_schema() and table_name = ${table}`
        : sql<{ name: string }>`select name from pragma_table_info(${table})`;
    const result = await query.execute(this.db);
    return result.rows.map((row) => row.name);
  }
}
