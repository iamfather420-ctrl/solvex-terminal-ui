import { useEffect, useState } from "react";

const NEON_AUTH_URL = "https://ep-mute-block-axvy7jjd.neonauth.c-4.us-east-2.aws.neon.tech/neondb/auth";

type AuthClient = any;

export function useNeonAuthClient(): { client: AuthClient | null; error: string } {
  const [client, setClient] = useState<AuthClient | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const sdkUrl = "https://esm.sh/@neon/auth@0.8.2?bundle";
    import(/* @vite-ignore */ sdkUrl)
      .then((sdk: any) => {
        const createAuthClient = sdk.createAuthClient ?? sdk.default?.createAuthClient;
        if (typeof createAuthClient !== "function") throw new Error("Neon Auth SDK did not expose createAuthClient.");
        const created = createAuthClient(NEON_AUTH_URL);
        // createAuthClient() already returns the public Better Auth client.
        // Do not unwrap `.adapter`: that is not the documented browser API.
        const next = created;
        if (typeof next?.signIn?.email !== "function" || typeof next?.signUp?.email !== "function" || typeof next?.getSession !== "function") {
          throw new Error("Neon Auth loaded, but its email sign-in methods were unavailable. Reload the page; if this continues, the deployed SDK bundle is incompatible.");
        }
        if (active) setClient(next);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Secure authentication could not be loaded.");
      });
    return () => { active = false; };
  }, []);

  return { client, error };
}
