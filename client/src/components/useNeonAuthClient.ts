import { useEffect, useState } from "react";

const NEON_AUTH_URL = "https://ep-mute-block-axvy7jjd.neonauth.c-4.us-east-2.aws.neon.tech/neondb/auth";

type AuthClient = any;

export function useNeonAuthClient(): { client: AuthClient | null; error: string } {
  const [client, setClient] = useState<AuthClient | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const sdkUrls = [
      "https://esm.sh/@neon/auth@0.8.2?bundle",
      "https://cdn.jsdelivr.net/npm/@neon/auth@0.8.2/+esm",
    ];

    const load = async () => {
      const failures: string[] = [];
      for (const sdkUrl of sdkUrls) {
        try {
          const sdk: any = await import(/* @vite-ignore */ sdkUrl);
          const createAuthClient = sdk.createAuthClient ?? sdk.default?.createAuthClient;
          if (typeof createAuthClient !== "function") {
            throw new Error("The downloaded Neon SDK did not export createAuthClient.");
          }
          const next = createAuthClient(NEON_AUTH_URL);
          const missing = [
            ["signIn.email", next?.signIn?.email],
            ["signUp.email", next?.signUp?.email],
            ["getSession", next?.getSession],
            ["signOut", next?.signOut],
          ].filter(([, method]) => typeof method !== "function").map(([name]) => name);
          if (missing.length) throw new Error(`Neon Auth SDK is incompatible: missing ${missing.join(", ")}.`);
          if (active) { setClient(next); setError(""); }
          return;
        } catch (cause) {
          failures.push(cause instanceof Error ? cause.message : String(cause));
        }
      }
      throw new Error(`Neon Auth could not initialize from either supported CDN. ${failures.join(" | ")}`);
    };

    void load().catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Secure authentication could not be loaded.");
    });
    return () => { active = false; };
  }, []);

  return { client, error };
}
