import { useEffect, useState } from "react";

const NEON_AUTH_URL = "https://ep-mute-block-axvy7jjd.neonauth.c-4.us-east-2.aws.neon.tech/neondb/auth";

type AuthClient = any;

export function useNeonAuthClient(): { client: AuthClient | null; error: string } {
  const [client, setClient] = useState<AuthClient | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const sdkUrls = [
      "https://esm.sh/@neon/auth@0.8.2?bundle&external=none",
      "https://cdn.jsdelivr.net/npm/@neon/auth@0.8.2/+esm",
    ];

    // Use the vanilla Neon SDK. React hooks are not used by this page, so the
    // optional React adapter must not be part of the authentication bootstrap.
    const load = async () => {
      const failures: string[] = [];
      for (const sdkUrl of sdkUrls) {
        try {
          const sdk: any = await import(/* @vite-ignore */ sdkUrl);
          const createAuthClient = sdk.createAuthClient ?? sdk.default?.createAuthClient;
          if (typeof createAuthClient !== "function") {
            throw new Error("Neon Auth SDK did not expose createAuthClient.");
          }

          const next = createAuthClient(NEON_AUTH_URL);

          // This terminal requires email verification and the organization
          // plugin to establish a tenant before opening the protected workspace.
          // Fail initialization clearly if the SDK bundle is missing either API.
          const requiredMethods = [
            ["signIn.email", next?.signIn?.email],
            ["signIn.emailOtp", next?.signIn?.emailOtp],
            ["signUp.email", next?.signUp?.email],
            ["getSession", next?.getSession],
            ["emailOtp.sendVerificationOtp", next?.emailOtp?.sendVerificationOtp],
            ["emailOtp.verifyEmail", next?.emailOtp?.verifyEmail],
            ["organization.list", next?.organization?.list],
            ["organization.create", next?.organization?.create],
          ] as const;
          const missing = requiredMethods
            .filter(([, method]) => typeof method !== "function")
            .map(([name]) => name);

          if (missing.length > 0) {
            throw new Error(
              `Neon Auth SDK loaded, but this client is missing required methods: ${missing.join(", ")}.`,
            );
          }

          if (active) {
            setClient(next);
            setError("");
          }
          return;
        } catch (cause: unknown) {
          failures.push(cause instanceof Error ? cause.message : String(cause));
        }
      }
      throw new Error(`Neon Auth could not initialize from either supported CDN. ${failures.join(" | ")}`);
    };

    void load().catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Secure authentication could not be loaded.");
    });

    return () => {
      active = false;
    };
  }, []);

  return { client, error };
}
