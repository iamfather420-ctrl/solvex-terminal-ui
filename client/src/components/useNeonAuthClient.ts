import { useEffect, useState } from "react";

const NEON_AUTH_URL = "https://ep-mute-block-axvy7jjd.neonauth.c-4.us-east-2.aws.neon.tech/neondb/auth";

type AuthClient = any;

export function useNeonAuthClient(): { client: AuthClient | null; error: string } {
  const [client, setClient] = useState<AuthClient | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const sdkUrl = "https://esm.sh/@neon/auth@0.8.2?bundle&external=none";

    // Use the vanilla Neon SDK. React hooks are not used by this page, so the
    // optional React adapter must not be part of the authentication bootstrap.
    import(/* @vite-ignore */ sdkUrl)
      .then((sdk: any) => {
        const createAuthClient = sdk.createAuthClient ?? sdk.default?.createAuthClient;
        if (typeof createAuthClient !== "function") {
          throw new Error("Neon Auth SDK did not expose createAuthClient.");
        }

        const next = createAuthClient(NEON_AUTH_URL);

        // Email/password is the required sign-in path. Email OTP and other
        // plugin namespaces are feature-detected by the page and must remain
        // optional here; a missing optional plugin must never disable all login.
        const requiredMethods = [
          ["signIn.email", next?.signIn?.email],
          ["signUp.email", next?.signUp?.email],
          ["getSession", next?.getSession],
        ] as const;
        const missing = requiredMethods
          .filter(([, method]) => typeof method !== "function")
          .map(([name]) => name);

        if (missing.length > 0) {
          throw new Error(
            `Neon Auth SDK loaded, but this client is missing required methods: ${missing.join(", ")}.`,
          );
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
