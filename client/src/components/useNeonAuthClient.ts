import { useEffect, useState } from "react";

const NEON_AUTH_URL = "https://ep-mute-block-axvy7jjd.neonauth.c-4.us-east-2.aws.neon.tech/neondb/auth";

type AuthClient = any;

export function useNeonAuthClient(): { client: AuthClient | null; error: string } {
  const [client, setClient] = useState<AuthClient | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const sdkUrl = "https://esm.sh/@neon/auth@0.8.2?bundle";

    // This page uses the Better Auth client methods directly; it does not use
    // React auth hooks. Load only the vanilla SDK so a CDN React adapter and
    // its peer-dependency/import-map resolution cannot prevent authentication
    // from initializing.
    import(/* @vite-ignore */ sdkUrl)
      .then((sdk: any) => {
        const createAuthClient = sdk.createAuthClient ?? sdk.default?.createAuthClient;
        if (typeof createAuthClient !== "function") {
          throw new Error("Neon Auth SDK did not expose createAuthClient.");
        }

        // createAuthClient returns the public Better Auth client directly.
        const next = createAuthClient(NEON_AUTH_URL);
        const requiredMethods = [
          ["signIn.email", next?.signIn?.email],
          ["signUp.email", next?.signUp?.email],
          ["getSession", next?.getSession],
          ["emailOtp.sendVerificationOtp", next?.emailOtp?.sendVerificationOtp],
          ["signIn.emailOtp", next?.signIn?.emailOtp],
        ] as const;
        const missing = requiredMethods.filter(([, method]) => typeof method !== "function").map(([name]) => name);

        if (missing.length > 0) {
          throw new Error(
            `Neon Auth SDK loaded, but this client is missing: ${missing.join(", ")}. Verify the deployed SDK version and Neon Auth email settings.`,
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
