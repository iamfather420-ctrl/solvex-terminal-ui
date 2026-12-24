/**
 * Client-side supporting-document bounds for SOLVEX problem intake.
 * Must stay aligned with Full-Build main `problem_attachments` / worker:
 * migration 0023 size_bytes CHECK (1..524288), content types pdf/png/jpeg/txt/json,
 * and the established 3-file / 600 KiB combined public intake contract.
 *
 * These are usability guards only. Authoritative validation remains server-side.
 * Uploaded documents are information, not evidence or proof.
 */
export const SUPPORTING_FILE_LIMIT_BYTES = 512 * 1024;
export const SUPPORTING_TOTAL_LIMIT_BYTES = 600 * 1024;
export const SUPPORTING_COUNT_LIMIT = 3;

/** Allowed filename extensions (lowercase, no dot). */
export const SUPPORTING_FILE_EXTENSIONS = [
  "pdf",
  "txt",
  "json",
  "png",
  "jpg",
  "jpeg",
] as const;

export type SupportingFileExtension = (typeof SUPPORTING_FILE_EXTENSIONS)[number];

export function isAllowedSupportingExtension(ext: string): boolean {
  return (SUPPORTING_FILE_EXTENSIONS as readonly string[]).includes(ext.toLowerCase());
}
