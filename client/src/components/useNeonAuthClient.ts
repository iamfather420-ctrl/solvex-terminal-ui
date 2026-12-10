import { useEffect, useState } from "react";

const NEON_AUTH_URL = "https://ep-mute-block-axvy7jjd.neonauth.c-4.us-east-2.aws.neon.tech/neondb/auth";

type AuthClient = any;

export function useNeonAuthClient(): { client: AuthClient | null; error: string } {
  const [client, setClient] = useState<AuthClient | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const sdkUrl = "https://esm.sh/@neon/auth@0.8.2?bundle";
    const adapterUrl = "https://esm.sh/@neon/auth@0.8.2/react/adapters?bundle&external=react";

    // Use Neon's React adapter. The vanilla client loaded during the recent
    // auth refactor omitted the React adapter that this terminal previously
    // used. Restore the known React integration and keep React external so the
    // app and adapter share the same React instance via the import map.
    Promise.all([
      import(/* @vite-ignore */ sdkUrl),
      import(/* @vite-ignore */ adapterUrl),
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

        const created = createAuthClient(NEON_AUTH_URL, {
          adapter: BetterAuthReactAdapter(),
        });
        const next = created?.adapter ?? created;

        if (
          typeof next?.signIn?.email !== "function" ||
          typeof next?.signUp?.email !== "function" ||
          typeof next?.getSession !== "function" ||
          typeof next?.emailOtp?.sendVerificationOtp !== "function" ||
          typeof next?.signIn?.emailOtp !== "function"
        ) {
          const available = next && typeof next === "object"
            ? Object.keys(next).join(", ")
            : typeof next;
          throw new Error(`Neon Auth React client is missing required email/OTP methods (available: ${available || "none"}). Check the Neon Auth branch's Email OTP setting.`);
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
