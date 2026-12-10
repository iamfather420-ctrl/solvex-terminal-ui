import { useEffect, useState } from "react";

const NEON_AUTH_URL = "https://ep-mute-block-axvy7jjd.neonauth.c-4.us-east-2.aws.neon.tech/neondb/auth";

type AuthClient = any;

export function useNeonAuthClient(): { client: AuthClient | null; error: string } {
  const [client, setClient] = useState<AuthClient | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    // This app uses the vanilla Better Auth method API (email sign-in,
    // sign-up, and session checks), not React's useSession hook. Neon
    // explicitly supports omitting the React adapter for this use case.
    // Keep the SDK bundled separately and avoid a browser CDN import that
    // leaves a bare "react" specifier unresolved.
    import(/* @vite-ignore */ "https://esm.sh/@neon/auth@0.8.2?bundle")
      .then((sdk: any) => {
        const createAuthClient = sdk.createAuthClient ?? sdk.default?.createAuthClient;
        if (typeof createAuthClient !== "function") {
          throw new Error("Neon Auth SDK did not expose createAuthClient.");
        }

        const next = createAuthClient(NEON_AUTH_URL);
        if (
          typeof next?.signIn?.email !== "function" ||
          typeof next?.signUp?.email !== "function" ||
          typeof next?.getSession !== "function"
        ) {
          const available = next && typeof next === "object" ? Object.keys(next).join(", ") : typeof next;
          throw new Error(`Neon Auth initialized with an unexpected client shape (available: ${available || "none"}).`);
        }
        if (active) setClient(next);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Secure authentication could not be loaded.");
        }
      });

    return () => {
      active = false;
    };
  }, []);

  return { client, error };
}
