import { z } from 'zod';

export const readOnlyAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export const adminPermissionSentence =
  "Requires the Admin permission (an admin's API key, or an OAuth connection granted Admin).";

export const limitField = z
  .number()
  .int()
  .min(1)
  .max(200)
  .optional()
  .describe('Page size, 1 to 200 (default 50).');

export const offsetField = z
  .number()
  .int()
  .min(0)
  .max(10000)
  .optional()
  .describe('Rows to skip, 0 to 10000 (default 0).');

export const schemaField = z.string().describe('The schema id or slug.');

export const recordInputField = z
  .record(z.unknown())
  .describe(
    'The record fields, flat: base fields and custom attribute keys at the top level. Custom attributes must already exist on the schema (see list_attributes). On a contact, `subscriptions: ["email"]` subscribes the contact and requires `consent`: `source` (required, up to 200 characters: where and how the person agreed), and optionally `capturedAt` (ISO date-time), `text` (the wording they agreed to), `url`, `ipAddress`, `userAgent` and `optInLevel` ("single" or "double").'
  );

export const idempotencyKeyField = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[\x21-\x7e]+$/, 'Use printable ASCII characters without spaces.')
  .optional()
  .describe(
    'Identifies this request so the change is applied once. Omit it for a new request: one is generated and returned in the result. To retry a call that failed or timed out, call again with the idempotencyKey it returned.'
  );

/**
 * Every session registers every tool, so input schemas are built once here and in each tool module rather
 * than inside the registrations: a raw shape makes the SDK build a new schema object per session.
 */
export const pageInput = z.object({ limit: limitField, offset: offsetField });
