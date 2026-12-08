# Shared Workspace delivery outcomes

## Responsive shared control center

- Build a responsive interface that works on Android and desktop.
- Include a shared terminal, live browser-preview status surface, file/workspace status, code/evidence surface, agent activity stream, command history, build and test result surfaces, screenshot/evidence viewer, session controls, and permission/approval controls.
- Show clearly whether each surface is live, configured, waiting for a runner, or blocked by missing authorization; do not present mock terminal output or prerecorded activity as real execution.

## Persistent workspace and project model

- Create persistent records for projects, workspace sessions, terminal commands, approvals, activity events, and evidence.
- Support multiple unrelated projects with separate workspace roots and explicit project switching without silently overwriting a main branch or production environment.
- Preserve workspace and session state between app sessions through the managed database; keep secrets out of rendered UI and activity text.

## Real guarded terminal operations

- Provide real command execution and streaming output against an explicitly configured workspace root.
- Allow the authorized user to start a command, observe its output live, stop or interrupt it, and enter a manual-control state.
- Reject execution when no workspace root is configured, when the path escapes the configured root, or when authorization and execution verification fail.
- Require explicit approval before destructive commands and record the approval decision and execution result.

## Human control and evidence

- Keep a tamper-evident-style append-only activity trail for command requests, approvals, starts, output completion, interruption, and failures.
- Provide emergency stop controls and persistent evidence records for command outputs, logs, screenshots, and test results when those artifacts are supplied by an attached runner.
- Never expose passwords, tokens, API keys, or secret values in the UI, logs, activity stream, or API responses.

## Distinct agent integration paths

- Expose a separately authenticated remote MCP-compatible JSON-RPC endpoint for workspace status, project listing, terminal requests, approvals, and activity reads.
- Expose a separate OpenAI API-powered agent endpoint that works independently when configured with a server-side credential and runner.
- Do not falsely claim that an MCP server automatically connects to the ChatGPT Android application; document the need for a compatible ChatGPT client or the standalone agent path.

## Deployment and verification

- Keep the server and database implementation in the managed WebDev project, declare its resident development process through the runtime configuration, and serve `/api/health` and `/manus-routes.json`.
- Verify code diagnostics, typecheck, build, health, route manifest, guarded failure behavior without a runner, and any command execution that is actually performed.
- Do not mark the full end-to-end acceptance tests as passed without actual execution evidence. Leave persistent VM attachment, browser automation, GitHub repository authorization, and compatible-client MCP validation open until the required external runner/credentials are connected.


## Connected voice, event stream, and shared-session slice — delivered with evidence

- Subscribe the workspace UI to the real terminal SSE endpoint and render snapshot, output, and status events without simulated completion. **Complete:** `Home.tsx` uses `EventSource` for authenticated active commands; the managed Preview shows the restored terminal and control-room surfaces.
- Narrate meaningful command lifecycle events only after observed runner statuses, with mute, pause/resume, and text/voice switching controls. **Complete for the browser adapter:** command start/completion/failure/interruption narration is event-driven; `speechSynthesis` is optional and the UI visibly toggles voice state. Server-side/managed speech remains open.
- Send spoken or typed questions through the authenticated agent endpoint and preserve server-side credential boundaries. **Connected and boundary-verified:** typed question input is wired to `/api/agent/run`; signed-out submission redirects to OAuth, and no secret-like material was found in tracked files/evidence. Authenticated spoken-response evidence still requires an authorized session.
- Persist shared-session creation through the existing protected workspace mutation and keep manual takeover/interrupt controls behind the same authorization boundary. **Connected:** signed-out Start shared session and manual-control actions redirect to OAuth; authenticated execution and handoff transitions remain open acceptance work.
- Keep the mobile-first signal-room presentation intact while adding voice/session controls. **Verified:** mobile and desktop Preview screenshots after stylesheet restoration show the dark responsive layout, live terminal panel, voice controls, session controls, mobile action bar, and explicit blocked/waiting capability states.

## Remaining acceptance outcomes — open

- Open an authorized GitHub repository, clone/inspect branches, and support arbitrary repository/project/environment adapters.
- Attach a durable persistent runner/VM and demonstrate real repository execution, file changes, builds, tests, debugging, startup/shutdown, and authorized deployment events.
- Demonstrate reconnect/recovery, heartbeat, revocation, AI-to-human and human-to-AI handoff state transitions, and lossless persistent workspace recovery.
- Provide authorized browser/GUI computer-use and multiple project-panel interaction where supported.
- Repeat essential voice, interruption, visibility, approval, and recovery tests from an authenticated Android client.
- Do not claim the permanent universal platform capability complete until the above evidence exists; the current release is the connected control-plane slice only.

## Enforced human-in-the-loop session controls — delivered with evidence

- **Complete:** The visible control-room session card exposes Start shared session, Pause/Resume agent, Take manual control/Hand back to agent, and Stop session controls behind protected tRPC mutations.
- **Complete:** PAUSE and TAKE CONTROL persist `paused`/`manual`, suspend active child processes, and block new session-bound agent commands. RESUME and HAND BACK CONTROL require the matching persisted state and re-enable the agent. STOP persists `stopped`, interrupts active children, and marks queued and awaiting-approval commands stopped.
- **Complete:** The server resolves the controlling session when a client omits `sessionId`, preventing a paused/manual session from being bypassed by an incomplete UI request. Audit activity distinguishes human and agent command titles and never includes credential values.
- **Complete:** Migration `0003_paused_workspace_sessions.sql` is applied and verified against the managed database. Focused policy tests cover fail-closed provider envelopes, blocked session states, and actor labels.

## Secure runtime validation — delivered with evidence

- **Complete:** Redacted report at `evidence/runtime-config-validation-2026-12-05.json` records exact classifications, runtime checks, and secret-handling assertions without secret values.
- **Complete:** Database, managed repository remote, MCP, managed storage presign, and built-in Manus LLM are classified `CONNECTED_AND_TESTED` from actual authenticated probes. The OpenAI-compatible endpoint is `BLOCKED` because the configured managed proxy returned an invalid/expired sandbox-token error envelope; missing and invalid credential paths fail closed.
- **Complete:** Existing storage proxy is registered at `/manus-storage/*`; the public route remains server-side and does not expose storage credentials.

## Universal acceptance remains open

- **Open:** Demonstrate the authorized SOLVEX repository, durable runner, real application/JIT execution, browser/GUI operation, reconnect/recovery, and complete human-to-agent handoff in one visible environment.
- **Open:** GitHub adapter, browser/GUI adapter, and Android ChatGPT auto-attach remain blocked without supported authenticated connectors and acceptance evidence. Do not claim permanent universal capability complete.
