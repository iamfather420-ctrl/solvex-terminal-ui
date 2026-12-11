import { useEffect, useState } from "react";
import { createAuthClient } from "@neon/auth";

const NEON_AUTH_URL = "https://ep-mute-block-axvy7jjd.neonauth.c-4.us-east-2.aws.neon.tech/neondb/auth";

type AuthClient = ReturnType<typeof createAuthClient> & Record<string, any>;

export function useNeonAuthClient(): { client: AuthClient | null; error: string } {
  const [client, setClient] = useState<AuthClient | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    try {
      // Bundle the official Neon Auth SDK with the Vite application. Runtime
      // CDN imports are intentionally avoided so browser network policy,
      // CDN module shape, or transient CDN failures cannot break sign-in.
      const next = createAuthClient(NEON_AUTH_URL) as AuthClient;
      const requiredMethods: Array<[string, unknown]> = [
        ["signIn.email", next?.signIn?.email],
        ["signIn.social", next?.signIn?.social],
        ["signUp.email", next?.signUp?.email],
        ["getSession", next?.getSession],
        ["emailOtp.sendVerificationOtp", next?.emailOtp?.sendVerificationOtp],
        ["emailOtp.verifyEmail", next?.emailOtp?.verifyEmail],
        ["emailOtp.resetPassword", next?.emailOtp?.resetPassword],
        ["forgetPassword.emailOtp", next?.forgetPassword?.emailOtp],
        ["organization.list", next?.organization?.list],
        ["organization.create", next?.organization?.create],
        ["oauth2.continue", next?.oauth2?.continue],
        ["oauth2.publicClient", next?.oauth2?.publicClient],
        ["oauth2.consent", next?.oauth2?.consent],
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
