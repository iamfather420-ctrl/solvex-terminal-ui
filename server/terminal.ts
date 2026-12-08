import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import { nanoid } from "nanoid";
import * as db from "./db";

export type TerminalEvent = { type: "output" | "status"; commandId: string; chunk?: string; status?: string; exitCode?: number | null };

type Subscriber = (event: TerminalEvent) => void;
const processes = new Map<string, ChildProcessWithoutNullStreams>();
const subscribers = new Map<string, Set<Subscriber>>();
const interruptedCommands = new Set<string>();

export function runnerStatus() {
  const root = process.env.WORKSPACE_ROOT?.trim();
  if (!root) return { state: "waiting", detail: "Attach a persistent runner by configuring WORKSPACE_ROOT." } as const;
  if (!existsSync(root)) return { state: "blocked", detail: "WORKSPACE_ROOT is configured but does not exist." } as const;
  return { state: "live", detail: `Commands are scoped to ${root}.` } as const;
}

export function requiresApproval(command: string) {
  return /\b(rm|rmdir|mv|chmod|chown|git\s+(push|reset|clean|checkout\s+main)|npm\s+publish|pnpm\s+publish|drop\s+table|truncate|kubectl\s+delete|docker\s+system\s+prune)\b/i.test(command);
}

function emit(event: TerminalEvent) {
  subscribers.get(event.commandId)?.forEach(listener => listener(event));
}

export function subscribe(commandId: string, listener: Subscriber) {
  const listeners = subscribers.get(commandId) ?? new Set<Subscriber>();
  listeners.add(listener);
  subscribers.set(commandId, listeners);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) subscribers.delete(commandId);
  };
}

function resolveCwd(relativeCwd: string) {
  const root = process.env.WORKSPACE_ROOT?.trim();
  if (!root) throw new Error("Runner is not configured: WORKSPACE_ROOT is missing");
  const rootReal = realpathSync(root);
  const requested = path.resolve(rootReal, relativeCwd || ".");
  const resolved = existsSync(requested) ? realpathSync(requested) : requested;
  if (resolved !== rootReal && !resolved.startsWith(`${rootReal}${path.sep}`)) throw new Error("Working directory escapes the configured workspace root");
  return { root: rootReal, cwd: resolved };
}

export async function requestCommand(input: { projectId: string; sessionId?: string; command: string; cwd?: string; requestedBy: number; approvedBy?: number }) {
  const command = input.command.trim();
  if (!command) throw new Error("Command is required");
  if (command.length > 2000) throw new Error("Command exceeds the 2000 character safety limit");
  if (command.includes("\0")) throw new Error("Command contains an invalid character");
  if (input.sessionId) {
    const session = await db.getSession(input.sessionId);
    if (!session) throw new Error("Session not found");
    if (["paused", "manual", "stopped"].includes(session.status)) throw new Error(`Session is ${session.status}; hand back control before requesting agent actions`);
  }
  const { cwd } = resolveCwd(input.cwd ?? ".");
  const id = nanoid(12);
  const needsApproval = requiresApproval(command) && !input.approvedBy;
  await db.insertCommand({ id, projectId: input.projectId, sessionId: input.sessionId, command, cwd: input.cwd ?? ".", status: needsApproval ? "awaiting_approval" : "queued", output: "", requestedBy: input.requestedBy, approvedBy: input.approvedBy });
  await db.insertActivity({ id: nanoid(12), projectId: input.projectId, sessionId: input.sessionId, commandId: id, kind: needsApproval ? "approval" : "command", title: needsApproval ? "Approval requested" : "Command queued", detail: command, actorId: input.requestedBy });
  if (needsApproval) {
    await db.insertApproval({ id: nanoid(12), projectId: input.projectId, commandId: id, type: "destructive_command", summary: command, status: "pending", requestedBy: input.requestedBy });
    return { id, status: "awaiting_approval" as const };
  }
  void executeCommand(id, input.projectId, input.sessionId, command, cwd, input.requestedBy);
  return { id, status: "queued" as const };
}

export async function executeApprovedCommand(commandId: string, approverId: number) {
  const command = await db.getCommand(commandId);
  if (!command) throw new Error("Command not found");
  if (command.status !== "awaiting_approval" && command.status !== "queued") throw new Error("Command is not waiting for approval");
  await db.updateCommand(commandId, { approvedBy: approverId, status: "queued" });
  void executeCommand(command.id, command.projectId, command.sessionId ?? undefined, command.command, resolveCwd(command.cwd).cwd, command.requestedBy);
  return { id: commandId, status: "queued" as const };
}

async function executeCommand(commandId: string, projectId: string, sessionId: string | undefined, command: string, cwd: string, actorId: number) {
  if (sessionId) {
    const session = await db.getSession(sessionId);
    if (!session || ["paused", "manual", "stopped"].includes(session.status)) {
      await db.updateCommand(commandId, { status: "stopped", finishedAt: new Date() });
      await db.insertActivity({ id: nanoid(12), projectId, sessionId, commandId, kind: "control", title: "Command blocked by session control", detail: session ? `Session is ${session.status}` : "Session no longer exists", actorId });
      emit({ type: "status", commandId, status: "stopped" });
      return;
    }
    await db.updateSession(sessionId, { status: "running", lastSeenAt: new Date() });
  }
  await db.updateCommand(commandId, { status: "running", startedAt: new Date() });
  await db.insertActivity({ id: nanoid(12), projectId, sessionId, commandId, kind: "command", title: actorId === 0 ? "Agent command started" : "Human command started", detail: command, actorId });
  emit({ type: "status", commandId, status: "running" });
  const child = spawn("bash", ["-lc", command], { cwd, env: { ...process.env, FORCE_COLOR: "0" } });
  processes.set(commandId, child);
  let output = "";
  const append = (chunk: Buffer) => {
    const text = chunk.toString();
    output += text;
    emit({ type: "output", commandId, chunk: text });
  };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  child.on("error", async error => {
    output += `\n[runner error] ${error.message}\n`;
    await finish("failed", null, error.message);
  });
  child.on("close", async code => {
    const interrupted = interruptedCommands.delete(commandId);
    await finish(interrupted ? "stopped" : code === 0 ? "completed" : "failed", code, interrupted ? "Human interruption" : code === 0 ? undefined : `exit code ${code}`);
  });
  async function finish(status: "completed" | "failed" | "stopped", exitCode: number | null, detail?: string) {
    if (!processes.has(commandId)) return;
    processes.delete(commandId);
    await db.updateCommand(commandId, { status, output, exitCode, finishedAt: new Date() });
    if (sessionId) {
      const session = await db.getSession(sessionId);
      if (session?.status === "running") await db.updateSession(sessionId, { status: "observing", lastSeenAt: new Date() });
    }
    await db.insertActivity({ id: nanoid(12), projectId, sessionId, commandId, kind: status, title: actorId === 0 ? `Agent command ${status}` : `Command ${status}`, detail: detail ?? output.slice(-500), actorId });
    emit({ type: "status", commandId, status, exitCode });
  }
}

export async function interruptCommand(commandId: string, actorId: number) {
  const child = processes.get(commandId);
  const command = await db.getCommand(commandId);
  if (!command) throw new Error("Command not found");
  if (child) { interruptedCommands.add(commandId); child.kill("SIGINT"); }
  else if (command.status === "queued" || command.status === "awaiting_approval") {
    await db.updateCommand(commandId, { status: "stopped", finishedAt: new Date() });
    emit({ type: "status", commandId, status: "stopped" });
  }
  await db.insertActivity({ id: nanoid(12), projectId: command.projectId, sessionId: command.sessionId ?? undefined, commandId, kind: "interrupt", title: "Interrupt requested", detail: "Human stop control used", actorId });
  return { id: commandId, status: "stopped" as const };
}

async function sessionOrThrow(sessionId: string) {
  const session = await db.getSession(sessionId);
  if (!session) throw new Error("Session not found");
  return session;
}

async function signalSessionProcesses(sessionId: string, signal: "SIGSTOP" | "SIGCONT" | "SIGINT") {
  const session = await sessionOrThrow(sessionId);
  const commands = await db.listCommands(session.projectId);
  for (const command of commands) {
    if (command.sessionId !== sessionId || (!["queued", "running"].includes(command.status) && !(signal === "SIGINT" && command.status === "awaiting_approval"))) continue;
    const child = processes.get(command.id);
    if (child) {
      if (signal === "SIGINT") interruptedCommands.add(command.id);
      child.kill(signal);
      if (signal !== "SIGINT") emit({ type: "status", commandId: command.id, status: signal === "SIGSTOP" ? "paused" : "resumed" });
    } else if (signal === "SIGINT" && ["queued", "awaiting_approval"].includes(command.status)) {
      await db.updateCommand(command.id, { status: "stopped", finishedAt: new Date() });
      emit({ type: "status", commandId: command.id, status: "stopped" });
    }
  }
}

export async function pauseSession(sessionId: string, actorId: number) {
  const session = await sessionOrThrow(sessionId);
  if (session.status === "stopped") throw new Error("Session is stopped");
  await db.updateSession(sessionId, { status: "paused", lastSeenAt: new Date() });
  await signalSessionProcesses(sessionId, "SIGSTOP");
  await db.insertActivity({ id: nanoid(12), projectId: session.projectId, sessionId, kind: "control", title: "Session paused", detail: "Agent actions suspended by human control", actorId });
  return { id: sessionId, status: "paused" as const };
}

export async function resumeSession(sessionId: string, actorId: number) {
  const session = await sessionOrThrow(sessionId);
  if (session.status !== "paused") throw new Error("Session is not paused");
  await db.updateSession(sessionId, { status: "observing", lastSeenAt: new Date() });
  await signalSessionProcesses(sessionId, "SIGCONT");
  await db.insertActivity({ id: nanoid(12), projectId: session.projectId, sessionId, kind: "control", title: "Session resumed", detail: "Agent actions may continue", actorId });
  return { id: sessionId, status: "observing" as const };
}

export async function takeSessionControl(sessionId: string, actorId: number) {
  const session = await sessionOrThrow(sessionId);
  if (session.status === "stopped") throw new Error("Session is stopped");
  await db.updateSession(sessionId, { status: "manual", lastSeenAt: new Date() });
  await signalSessionProcesses(sessionId, "SIGSTOP");
  await db.insertActivity({ id: nanoid(12), projectId: session.projectId, sessionId, kind: "control", title: "Human took control", detail: "Agent actions suspended for manual operation", actorId });
  return { id: sessionId, status: "manual" as const };
}

export async function handBackSessionControl(sessionId: string, actorId: number) {
  const session = await sessionOrThrow(sessionId);
  if (session.status !== "manual") throw new Error("Session is not under manual control");
  await db.updateSession(sessionId, { status: "observing", lastSeenAt: new Date() });
  await signalSessionProcesses(sessionId, "SIGCONT");
  await db.insertActivity({ id: nanoid(12), projectId: session.projectId, sessionId, kind: "control", title: "Control handed back to agent", detail: "Human authorized agent continuation", actorId });
  return { id: sessionId, status: "observing" as const };
}

export async function stopSession(sessionId: string, actorId: number) {
  const session = await sessionOrThrow(sessionId);
  await db.updateSession(sessionId, { status: "stopped", lastSeenAt: new Date() });
  await signalSessionProcesses(sessionId, "SIGINT");
  await db.insertActivity({ id: nanoid(12), projectId: session.projectId, sessionId, kind: "control", title: "Session stopped", detail: "Human stop control blocked subsequent session actions", actorId });
  return { id: sessionId, status: "stopped" as const };
}
