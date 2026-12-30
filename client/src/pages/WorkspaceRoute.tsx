import GuestPreview from "@/pages/GuestPreview";
import Verification from "@/pages/Verification";
import { shouldOpenVerificationWorkspace, verificationJobFromSearch } from "@/lib/verificationRouting";

export default function WorkspaceRoute() {
  const search = window.location.search;
  if (shouldOpenVerificationWorkspace(window.location.pathname, search)) {
    const job = verificationJobFromSearch(search);
    return <Verification requestedJobId={job.jobId} />;
  }
  return <GuestPreview />;
}
