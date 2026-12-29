import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Account } from './account.entity.js';
import { JournalEntry, JournalLine } from './journal.entity.js';
import { LedgerController } from './ledger.controller.js';
import { LedgerQueriesService } from './ledger-queries.service.js';
import { LedgerService } from './ledger.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Account, JournalEntry, JournalLine])],
  controllers: [LedgerController],
  providers: [LedgerService, LedgerQueriesService],
  exports: [LedgerService],
})
export class LedgerModule {}
