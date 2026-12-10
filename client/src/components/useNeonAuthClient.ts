import { useEffect, useState } from "react";

const NEON_AUTH_URL = "https://ep-mute-block-axvy7jjd.neonauth.c-4.us-east-2.aws.neon.tech/neondb/auth";

type AuthClient = any;

export function useNeonAuthClient(): { client: AuthClient | null; error: string } {
  const [client, setClient] = useState<AuthClient | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const sdkUrl = "https://esm.sh/@neon/auth@0.8.0";
    import(/* @vite-ignore */ sdkUrl)
      .then((sdk: any) => {
        if (typeof sdk.createAuthClient !== "function") throw new Error("Neon Auth SDK did not expose createAuthClient.");
        const next = sdk.createAuthClient(NEON_AUTH_URL);
        if (active) setClient(next);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Secure authentication could not be loaded.");
      });
    return () => { active = false; };
  }, []);

  return { client, error };
}
