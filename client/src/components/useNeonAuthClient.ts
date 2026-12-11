import { useEffect, useState } from "react";
import { createAuthClient } from "@neon/auth";

const NEON_AUTH_URL = "https://ep-mute-block-axvy7jjd.neonauth.c-4.us-east-2.aws.neon.tech/neondb/auth";

// Neon Auth defaults to its Better Auth vanilla API. Using the default client
// keeps the complete Better Auth surface (including signIn.social) available.
type AuthClient = any;

export function useNeonAuthClient(): { client: AuthClient | null; error: string } {
  const [client, setClient] = useState<AuthClient | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    try {
      const next = createAuthClient(NEON_AUTH_URL) as AuthClient;
      const requiredMethods: Array<[string, unknown]> = [
        ["signIn.email", next?.signIn?.email],
        ["signIn.social", next?.signIn?.social],
        ["signUp.email", next?.signUp?.email],
        ["getSession", next?.getSession],
      ];
      const missing = requiredMethods
        .filter(([, method]) => typeof method !== "function")
        .map(([name]) => name);

      if (missing.length > 0) {
        throw new Error(
          `Neon Auth client is missing required methods: ${missing.join(", ")}. The Google sign-in client could not initialize.`,
        );
      }

      if (active) {
        setClient(next);
        setError("");
      }
    } catch (cause: unknown) {
      if (active) {
        setClient(null);
        setError(cause instanceof Error ? cause.message : "Secure authentication could not be initialized.");
      }
    }

    return () => {
      active = false;
    };
  }, []);

  return { client, error };
}
