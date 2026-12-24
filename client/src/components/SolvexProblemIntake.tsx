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
/** Align with Full-Build main intake contract (problem_attachments): max 3 files, 512 KiB each, 600 KiB total; pdf/png/jpeg/txt/json. */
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
  const [session, setSession] = useState<TenantSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [readinessDetail, setReadinessDetail] = useState("Checking tenant persistence…");
  const [problems, setProblems] = useState<Problem[]>([]);
  const [submissionReceipt, setSubmissionReceipt] = useState<SubmissionReceipt | null>(null);
  const [jobs, setJobs] = useState<Record<string, JobView>>({});
  const [evidence, setEvidence] = useState<Record<string, EvidenceView>>({});
  const [engineBoundary, setEngineBoundary] = useState("Engine dispatch has not been read.");
  const [title, setTitle] = useState("");
  const [industry, setIndustry] = useState("");
  const [description, setDescription] = useState("");
  const [constraints, setConstraints] = useState("");
  const [expectedOutcome, setExpectedOutcome] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [engineBusy, setEngineBusy] = useState(false);
  const [engineNote, setEngineNote] = useState("");
  const [trialBusyId, setTrialBusyId] = useState<string | null>(null);
  const [supportingFiles, setSupportingFiles] = useState<SupportingFile[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  const addSupportingFiles = (list: FileList | null) => {
    if (!list) return;
    const incoming = Array.from(list);
    const accepted: SupportingFile[] = [];
    const failures: string[] = [];
    let total = supportingFiles.reduce((sum, item) => sum + item.file.size, 0);
    for (const file of incoming) {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      if (!SUPPORTING_FILE_EXTENSIONS.has(ext)) { failures.push(`${file.name}: unsupported file type.`); continue; }
      if (file.size <= 0) { failures.push(`${file.name}: empty files are not allowed.`); continue; }
      if (file.size > SUPPORTING_FILE_LIMIT) { failures.push(`${file.name}: exceeds the 512 KiB per-file limit.`); continue; }
      if (supportingFiles.length + accepted.length >= SUPPORTING_COUNT_LIMIT) { failures.push(`Maximum ${SUPPORTING_COUNT_LIMIT} attachments.`); break; }
      if (total + file.size > SUPPORTING_TOTAL_LIMIT) { failures.push("Attachments exceed the 600 KiB total limit."); continue; }
      total += file.size;
      accepted.push({ id: `${Date.now()}-${Math.random()}-${accepted.length}`, file, uploadStatus: "Selected; not uploaded", extractionStatus: "Pending server processing" });
    }
    if (accepted.length) setSupportingFiles(current => [...current, ...accepted]);
    if (failures.length) setError(failures.join(" "));
    if (fileInput.current) fileInput.current.value = "";
  };

  // RESTORED_MARKER_PART1
}
