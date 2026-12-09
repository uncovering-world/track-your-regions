/**
 * Admin Wikivoyage Extraction API client
 */

import type {
  ExtractionAnswer, ExtractionCancelled, ExtractionStarted, ExtractionStatus,
} from '../adminClient.generated';
import {
  getAdminWvExtractStatus, postAdminWvExtractAnswer, postAdminWvExtractCancel,
  postAdminWvExtractStart,
} from '../adminClient.generated';

// What every call here answers is declared once, as a backend schema (ADR-0066),
// and generated into `adminClient.generated.ts`. Passed on from here, so a component
// imports a call's answer from the module of the call.
export type {
  ExtractionAnswer, ExtractionCancelled, ExtractionStarted, ExtractionStatus, ImportedWorldView, InterviewQuestion,
  PendingQuestion, ProposedRule, RegionPreview, WikivoyageCopy,
} from '../adminClient.generated';

// =============================================================================
// API calls
// =============================================================================

/** Start a Wikivoyage extraction, which reads English Wikivoyage's kept copy; refused while none is kept. */
export async function startWikivoyageExtraction(name: string): Promise<ExtractionStarted> {
  return postAdminWvExtractStart({ name });
}

/** Poll extraction status */
export async function getExtractionStatus(): Promise<ExtractionStatus> {
  return getAdminWvExtractStatus();
}

/** Cancel a running extraction */
export async function cancelExtraction(): Promise<ExtractionCancelled> {
  return postAdminWvExtractCancel();
}

/**
 * Respond to a pending AI question.
 * Actions:
 * - 'answer': select an option or provide custom text (processed by interview AI)
 * - 'accept': accept current extraction as-is
 * - 'skip': skip this question
 * - 'delete_rule': delete a problematic rule (requires ruleId), then re-formulates the question
 * The run the question was shown from (`operationId`) keeps a stale tab off a newer run's question.
 */
export async function answerExtractionQuestion(
  questionId: number,
  action: 'accept' | 'skip' | 'answer' | 'delete_rule',
  answer?: string,
  ruleId?: number,
  operationId?: string,
): Promise<ExtractionAnswer> {
  return postAdminWvExtractAnswer({ questionId, operationId, action, answer, ruleId });
}

/**
 * Save the rule the AI proposed from an answer, in the admin's words, by the
 * proposal's own id. Only this writes it: an answer alone saves no rule (#2926).
 */
export async function saveProposedRule(proposalId: number, ruleText: string): Promise<ExtractionAnswer> {
  return postAdminWvExtractAnswer({ proposalId, action: 'save_rule', ruleText });
}

/** Drop the rule the AI proposed from an answer, unsaved, by the proposal's own id. */
export async function discardProposedRule(proposalId: number): Promise<ExtractionAnswer> {
  return postAdminWvExtractAnswer({ proposalId, action: 'discard_rule' });
}
