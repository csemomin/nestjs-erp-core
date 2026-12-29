import { Injectable } from '@nestjs/common';
import { LessThanOrEqual } from 'typeorm';
import { Problem } from '../common/problem.js';
import type { RequestContext } from '../tenancy/request-context.js';
import type { Tx } from '../tenancy/tenant-db.js';
import type { ApprovalStepDto } from './approval.dto.js';
import { ApprovalRule, ApprovalStep, type DocumentType } from './approval.entity.js';

export interface ApprovalSubject {
  type: DocumentType;
  id: string;
  /** Who wrote the document. That person may not approve it. */
  authorId: string;
}

export type ApprovalOutcome = 'APPROVED' | 'REJECTED' | 'NEEDS_NEXT_STEP';

/**
 * Walks a document through its approval steps. It knows nothing about the documents themselves:
 * callers lock their document first and act on the outcome in the same transaction.
 */
@Injectable()
export class ApprovalsService {
  async start(tx: Tx, type: DocumentType, documentId: string, amountMinor: number): Promise<void> {
    const rules = await tx.find(ApprovalRule, {
      where: { documentType: type, minAmountMinor: LessThanOrEqual(amountMinor) },
      order: { stepNo: 'ASC' },
    });
    if (rules.length === 0) {
      // Never approve by accident because nobody set up the rules.
      throw Problem.conflict('NO_APPROVAL_RULE', 'No approval rule is set up for this document');
    }
    await tx.insert(
      ApprovalStep,
      rules.map((rule, index) => ({
        documentType: type,
        documentId,
        stepNo: index + 1,
        roleId: rule.roleId,
      })),
    );
  }

  async decide(
    tx: Tx,
    ctx: RequestContext,
    subject: ApprovalSubject,
    decision: 'APPROVED' | 'REJECTED',
    comment?: string,
  ): Promise<ApprovalOutcome> {
    const steps = await tx.find(ApprovalStep, {
      where: { documentType: subject.type, documentId: subject.id },
      order: { stepNo: 'ASC' },
    });
    const current = steps.find((step) => step.status === 'PENDING');
    if (!current) throw new Error(`${subject.type} ${subject.id} has no open approval step`);

    if (subject.authorId === ctx.userId) {
      throw Problem.forbidden('OWN_DOCUMENT', 'You cannot decide on a document you created');
    }
    if (steps.some((step) => step.decidedBy === ctx.userId)) {
      throw Problem.forbidden('ALREADY_DECIDED', 'Another person has to decide this step');
    }
    await this.assertHoldsRole(tx, ctx, current.roleId);

    await tx.update(ApprovalStep, current.id, {
      status: decision,
      decidedBy: ctx.userId,
      decidedAt: new Date(),
      comment: comment ?? null,
    });
    if (decision === 'REJECTED') return 'REJECTED';
    return current === steps.at(-1) ? 'APPROVED' : 'NEEDS_NEXT_STEP';
  }

  steps(tx: Tx, documentId: string): Promise<ApprovalStepDto[]> {
    return tx.query<ApprovalStepDto[]>(
      `SELECT s.step_no AS "stepNo", s.role_id AS "roleId", r.name AS "roleName", s.status,
              s.decided_by AS "decidedBy", u.name AS "decidedByName", s.decided_at AS "decidedAt",
              s.comment
         FROM approval_steps s
         JOIN roles r ON r.id = s.role_id
         LEFT JOIN users u ON u.id = s.decided_by
        WHERE s.document_id = $1
        ORDER BY s.step_no`,
      [documentId],
    );
  }

  /** Read from the database and not from the permission cache: an approval must not be stale. */
  private async assertHoldsRole(tx: Tx, ctx: RequestContext, roleId: string): Promise<void> {
    const [role] = await tx.query<{ name: string; held: boolean }[]>(
      `SELECT name, EXISTS (SELECT 1 FROM user_roles WHERE user_id = $1 AND role_id = $2) AS held
         FROM roles WHERE id = $2`,
      [ctx.userId, roleId],
    );
    if (!role?.held) {
      throw Problem.forbidden('NOT_YOUR_STEP', 'This step belongs to another role', {
        role: role?.name,
      });
    }
  }
}

/**
 * SQL condition for "this document waits for me". Needs :userId. The arguments are column names
 * written in this code base, never user input.
 */
export function awaitsUser(documentId: string, authorId: string): string {
  return `${authorId} <> :userId AND EXISTS (
    SELECT 1 FROM approval_steps step
      JOIN user_roles held ON held.role_id = step.role_id AND held.user_id = :userId
     WHERE step.document_id = ${documentId} AND step.status = 'PENDING'
       AND NOT EXISTS (SELECT 1 FROM approval_steps earlier
                        WHERE earlier.document_id = step.document_id
                          AND (earlier.decided_by = :userId
                               OR (earlier.step_no < step.step_no AND earlier.status = 'PENDING'))))`;
}
