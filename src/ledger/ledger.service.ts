import { Injectable } from '@nestjs/common';
import { In } from 'typeorm';
import { Problem } from '../common/problem.js';
import type { RequestContext } from '../tenancy/request-context.js';
import type { Tx } from '../tenancy/tenant-db.js';
import { Account, type SystemAccount } from './account.entity.js';
import { JournalEntry, JournalLine } from './journal.entity.js';
import type { Posting } from './posting-rules.js';

export interface PostingSource {
  type: string;
  id: string;
  memo: string;
}

@Injectable()
export class LedgerService {
  /**
   * Writes one journal entry inside the transaction of the event that caused it. The database
   * checks at commit that it balances, so a mistake here undoes the stock change as well.
   */
  async post(
    tx: Tx,
    ctx: RequestContext,
    source: PostingSource,
    postings: Posting[],
  ): Promise<void> {
    if (postings.length === 0) return;
    if (!postings.every((posting) => Number.isSafeInteger(posting.amountMinor))) {
      throw Problem.unprocessable('AMOUNT_TOO_LARGE', 'The total amount is too large to record');
    }
    const accountIds = await this.accountIds(
      tx,
      postings.map((posting) => posting.account),
    );
    const {
      identifiers: [inserted],
    } = await tx.insert(JournalEntry, {
      memo: source.memo,
      sourceType: source.type,
      sourceId: source.id,
      createdBy: ctx.userId,
    });
    await tx.insert(
      JournalLine,
      postings.map(({ account, warehouseId, amountMinor }, index) => ({
        entryId: inserted!.id as string,
        lineNo: index + 1,
        accountId: accountIds.get(account)!,
        warehouseId,
        debitMinor: Math.max(amountMinor, 0),
        creditMinor: Math.max(-amountMinor, 0),
      })),
    );
  }

  private async accountIds(tx: Tx, keys: SystemAccount[]): Promise<Map<SystemAccount, string>> {
    const accounts = await tx.findBy(Account, { systemKey: In(keys) });
    const ids = new Map(accounts.map((account) => [account.systemKey!, account.id]));
    const missing = keys.filter((key) => !ids.has(key));
    if (missing.length > 0) {
      throw new Error(`The chart of accounts has no account for ${missing.join(', ')}`);
    }
    return ids;
  }
}
