import { useEffect, useState } from "react";

const NEON_AUTH_URL = "https://ep-mute-block-axvy7jjd.neonauth.c-4.us-east-2.aws.neon.tech/neondb/auth";

type AuthClient = any;

export function useNeonAuthClient(): { client: AuthClient | null; error: string } {
  const [client, setClient] = useState<AuthClient | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    // Load Neon's documented React adapter alongside the client. The adapter
    // factory is required for React integrations and gives us one stable,
    // typed Better Auth API instead of relying on a CDN's default export shape.
    Promise.all([
      import(/* @vite-ignore */ "https://esm.sh/@neon/auth@0.8.2?bundle"),
      import(/* @vite-ignore */ "https://esm.sh/@neon/auth@0.8.2/react/adapters?bundle&external=react"),
    ])
      .then(([sdk, adapters]: [any, any]) => {
        const createAuthClient = sdk.createAuthClient ?? sdk.default?.createAuthClient;
        const BetterAuthReactAdapter = adapters.BetterAuthReactAdapter ?? adapters.default?.BetterAuthReactAdapter;
        if (typeof createAuthClient !== "function") {
          throw new Error("Neon Auth SDK did not expose createAuthClient.");
        }
        if (typeof BetterAuthReactAdapter !== "function") {
          throw new Error("Neon Auth React adapter could not be loaded.");
        }

        const next = createAuthClient(NEON_AUTH_URL, {
          adapter: BetterAuthReactAdapter(),
        });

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
