import { createAuthClient } from "@neon/auth";

// Keep the previously working production Auth endpoint. The c-5 endpoint
// introduced in PR #84 caused browser requests to fail before Google opened.
const NEON_AUTH_URL = "https://ep-mute-block-axvy7jjd.neonauth.c-4.us-east-2.aws.neon.tech/neondb/auth";

type AuthClient = any;

// Match the working Full-Build integration: construct the Neon client once at
// module load, rather than creating it after a component effect. This ensures
// every auth page and callback uses the same Better Auth client instance.
let client: AuthClient | null = null;
let initializationError = "";

try {
  const candidate = createAuthClient(NEON_AUTH_URL) as AuthClient;
  const missing: string[] = [];

  if (typeof candidate?.signIn?.social !== "function") missing.push("signIn.social");
  if (typeof candidate?.signIn?.email !== "function") missing.push("signIn.email");
  if (typeof candidate?.signUp?.email !== "function") missing.push("signUp.email");
  if (typeof candidate?.getSession !== "function") missing.push("getSession");

  if (missing.length) {
    throw new Error(
      `Neon Auth client is missing required methods: ${missing.join(", ")}. Check the installed @neon/auth runtime and rebuild the terminal.`,
    );
  }

  client = candidate;
} catch (cause: unknown) {
  initializationError = cause instanceof Error
    ? cause.message
    : "Secure authentication could not be initialized.";
  console.error("[SOLVEX Neon Auth initialization]", cause);
}

export function useNeonAuthClient(): { client: AuthClient | null; error: string } {
  return { client, error: initializationError };
}

/** End the Neon Auth browser session as well as the separate SOLVEX tenant session. */
export async function signOutNeonAuthSession(): Promise<void> {
  if (!client || typeof client.signOut !== "function") {
    throw new Error("Neon Auth sign-out is unavailable in the loaded client.");
  }
  const result = await client.signOut();
  if (result && typeof result === "object" && "error" in result && result.error) {
    const error = (result as { error?: { message?: string } }).error;
    throw new Error(error?.message || "Neon Auth could not end the browser session.");
  }
}
