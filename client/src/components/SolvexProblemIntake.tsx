import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, ArrowUpRight, LockKeyhole, Plus, RefreshCw, ShieldCheck, X } from "lucide-react";
import { signOutNeonAuthSession } from "./useNeonAuthClient";

type TenantSession = {
  user?: { email?: string };
  tenant?: { user_id?: string; tenant_id?: string; role?: string; email?: string };
};
type Problem = {
  id: string;
  title: string;
  status: string;
  created_at: string;
  solution_job_id?: string | null;
  solution_job_status?: string | null;
  customer_trial_available?: boolean;
};
type JobView = {
  state?: string;
  worker_dispatch?: string;
  publication_authorization?: string;
  job?: { status?: string; source_sha256?: string | null };
};
type EvidenceView = { state?: string; required?: string[] };
type SupportingDocumentReceipt = {
  id: string; filename: string; mime_type: string; size_bytes: number; original_sha256: string;
  extraction_status: string; extracted_sha256: string | null; inclusion: string; independent_verification: string;
};
type SubmissionReceipt = { tenant_id: string; problem: Problem; supporting_documents?: SupportingDocumentReceipt[] };
type SupportingFile = { id: string; file: File; uploadStatus: string; extractionStatus: string };
const SUPPORTING_FILE_EXTENSIONS = new Set(["pdf", "txt", "json", "png", "jpg", "jpeg"]);
const SUPPORTING_FILE_LIMIT = 512 * 1024;
const SUPPORTING_TOTAL_LIMIT = 600 * 1024;
const SUPPORTING_COUNT_LIMIT = 3;

function formatFileSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function readJson<T>(response: Response): Promise<T> {
  const raw = await response.text();
  try {
    return (raw ? JSON.parse(raw) : {}) as T;
  } catch {
    const type = response.headers.get("content-type") || "unknown";
    throw new Error(`Enterprise API returned HTML or invalid JSON (HTTP ${response.status}, ${type}). The .space gateway did not return an API receipt.`);
  }
}

export function SolvexProblemIntake({ draftDescription = "" }: { draftDescription?: string }) {
  // RESTORE_MARKER - full file continues in next push if truncated
  return null;
}
