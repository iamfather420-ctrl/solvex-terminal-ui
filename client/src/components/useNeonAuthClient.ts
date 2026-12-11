import { useEffect, useState } from "react";
import { createAuthClient } from "@neon/auth";
import { BetterAuthVanillaAdapter } from "@neon/auth/vanilla/adapters";

const NEON_AUTH_URL = "https://ep-mute-block-axvy7jjd.neonauth.c-4.us-east-2.aws.neon.tech/neondb/auth";

// The Neon adapter exposes plugin-extended Better Auth methods whose generated
// SDK overloads conflict with the factory's inferred intersection type.
// Runtime method checks below enforce the exact API required by this UI.
type AuthClient = any;

export function useNeonAuthClient(): { client: AuthClient | null; error: string } {
  const [client, setClient] = useState<AuthClient | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    try {
      // Select the Better Auth API explicitly. The SOLVEX UI uses
      // signIn.email() and signUp.email(); the Supabase adapter exposes a
      // different API and must not be mixed with these calls.
      const next = createAuthClient(NEON_AUTH_URL, {
        adapter: BetterAuthVanillaAdapter(),
      }) as AuthClient;
      const requiredMethods: Array<[string, unknown]> = [
        ["signIn.email", next?.signIn?.email],
        ["signUp.email", next?.signUp?.email],
        ["getSession", next?.getSession],
      ];
      const missing = requiredMethods
        .filter(([, method]) => typeof method !== "function")
        .map(([name]) => name);

      if (missing.length > 0) {
        throw new Error(
          `Neon Auth client is missing required methods: ${missing.join(", ")}.`,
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
