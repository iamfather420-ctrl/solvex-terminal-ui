/** Public deployment identity only. Runtime availability is reported separately by health. */
export function terminalDeploymentHealth() {
  const commit = (process.env.RENDER_GIT_COMMIT ?? "").trim().toLowerCase();
  return {
    status: "ok",
    service: "shared-workspace",
    runner: process.env.WORKSPACE_ROOT ? "configured" : "waiting",
    buildCommit: /^[a-f0-9]{40}$/.test(commit) ? commit : null,
  };
}
