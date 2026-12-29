import type { MigrationInterface, QueryRunner } from 'typeorm';
import { secureTenantTable, TENANT_COLUMNS } from '../schema-helpers.js';

export class Ledger1798500000007 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE accounts (${TENANT_COLUMNS},
        code text NOT NULL,
        name text NOT NULL,
        type text NOT NULL CHECK (type IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE')),
        system_key text,
        UNIQUE (tenant_id, code),
        UNIQUE (tenant_id, system_key)
      )`);
    await secureTenantTable(runner, 'accounts', 'SELECT, INSERT, UPDATE');

    // One entry per business event: the unique source makes posting an event twice impossible.
    await runner.query(`
      CREATE TABLE journal_entries (${TENANT_COLUMNS},
        seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
        entry_date date NOT NULL DEFAULT CURRENT_DATE,
        memo text NOT NULL,
        source_type text NOT NULL,
        source_id uuid NOT NULL,
        created_by uuid NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, source_type, source_id),
        FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id)
      )`);
    await runner.query(`CREATE INDEX ON journal_entries (tenant_id, seq DESC)`);
    await secureTenantTable(runner, 'journal_entries', 'SELECT, INSERT');

    await runner.query(`
      CREATE TABLE journal_lines (${TENANT_COLUMNS},
        entry_id uuid NOT NULL,
        line_no int NOT NULL,
        account_id uuid NOT NULL,
        warehouse_id uuid,
        debit_minor bigint NOT NULL DEFAULT 0 CHECK (debit_minor >= 0),
        credit_minor bigint NOT NULL DEFAULT 0 CHECK (credit_minor >= 0),
        CHECK ((debit_minor = 0) <> (credit_minor = 0)),
        UNIQUE (entry_id, line_no),
        FOREIGN KEY (tenant_id, entry_id) REFERENCES journal_entries (tenant_id, id),
        FOREIGN KEY (tenant_id, account_id) REFERENCES accounts (tenant_id, id),
        FOREIGN KEY (tenant_id, warehouse_id) REFERENCES warehouses (tenant_id, id)
      )`);
    await runner.query(`CREATE INDEX ON journal_lines (account_id, warehouse_id)`);
    await secureTenantTable(runner, 'journal_lines', 'SELECT, INSERT');

    // Deferred to commit, because an entry is out of balance while its lines are being inserted.
    await runner.query(`
      CREATE FUNCTION assert_entry_balances() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        entry uuid := CASE TG_TABLE_NAME WHEN 'journal_entries' THEN NEW.id
                                         ELSE (to_jsonb(NEW) ->> 'entry_id')::uuid END;
        debits numeric;
        credits numeric;
      BEGIN
        SELECT coalesce(sum(debit_minor), 0), coalesce(sum(credit_minor), 0)
          INTO debits, credits FROM journal_lines WHERE entry_id = entry;
        IF debits <> credits OR debits = 0 THEN
          RAISE EXCEPTION 'Journal entry % does not balance: debit %, credit %', entry, debits, credits
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NULL;
      END $$`);
    for (const table of ['journal_entries', 'journal_lines']) {
      await runner.query(`
        CREATE CONSTRAINT TRIGGER ${table}_balance AFTER INSERT ON ${table}
          DEFERRABLE INITIALLY DEFERRED
          FOR EACH ROW EXECUTE FUNCTION assert_entry_balances()`);
    }
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`DROP TABLE journal_lines, journal_entries, accounts`);
    await runner.query(`DROP FUNCTION assert_entry_balances()`);
  }
}
