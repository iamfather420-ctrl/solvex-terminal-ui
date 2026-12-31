import React, { useEffect, useMemo, useState } from "react";
import { useNeonAuthClient } from "./useNeonAuthClient";

type OAuthClientInfo = {
  client_id?: string;
  client_name?: string;
  name?: string;
  redirect_uris?: string[];
};

type AuthExtension = {
  oauth2: {
    continue(input: { selected: true }): Promise<{ error?: { message?: string } | null }>;
    publicClient(input: { query: { client_id: string } }): Promise<{ data: OAuthClientInfo | null; error?: { message?: string } | null }>;
    consent(input: { accept: boolean }): Promise<{ error?: { message?: string } | null }>;
  };
  organization: {
    list(): Promise<unknown>;
    create(input: { name: string; slug: string }): Promise<unknown>;
    setActive(input: { organizationId: string }): Promise<unknown>;
  };
  emailOtp: {
    sendVerificationOtp(input: { email: string; type: "sign-in" | "email-verification" }): Promise<unknown>;
    verifyEmail(input: { email: string; otp: string }): Promise<unknown>;
    resetPassword(input: { email: string; otp: string; password: string }): Promise<{ error?: { message?: string } | null }>;
  };
  signIn: {
    social(input: { provider: "google"; callbackURL: string; prompt?: "select_account" }): Promise<{ data?: unknown; error?: { message?: string } | null }>;
    emailOtp(input: { email: string; otp: string }): Promise<unknown>;
  };
  signUp: {
    email(input: { email: string; password: string; name: string }): Promise<{ data?: { user?: { id: string; email: string; emailVerified?: boolean }; token?: string | null } | null; error?: { message?: string } | null }>;
  };
  forgetPassword: {
    emailOtp(input: { email: string }): Promise<{ error?: { message?: string } | null }>;
  };
};

function unwrapAuthResult<T = any>(result: any): T {
  if (result && typeof result === "object" && "error" in result && result.error) {
    throw result.error;
  }
  if (result && typeof result === "object" && "data" in result) {
    return result.data as T;
  }
  return result as T;
}

// Managed OAuth and email-OTP methods are exposed by Neon Auth plugins.

export function NeonAuthPages() {
  const { client: neonAuthClient, error: sdkError } = useNeonAuthClient();
  const auth = neonAuthClient as (AuthExtension & {
    getSession: () => Promise<{ data?: { user?: unknown } | null }>;
    signIn: { email: (input: { email: string; password: string }) => Promise<{ data?: { redirect?: boolean } | null; error?: { message?: string } | null }> };
  }) | null;
  const isConsent = window.location.pathname === "/auth/consent";
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [name, setName] = useState("");
  const [organizationName, setOrganizationName] = useState(() => new URLSearchParams(window.location.search).get("solvex_workspace") ?? "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [needsVerification, setNeedsVerification] = useState(false);
  const [signInCodeRequested, setSignInCodeRequested] = useState(false);
  const [client, setClient] = useState<OAuthClientInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  // Resume only an explicit OAuth request or the callback from a user-started
  // Google sign-in. A pre-existing Neon session must not silently sign a visitor
  // into the SOLVEX workspace merely because they opened the sign-in page.
  const hasOAuthRequest = params.has("client_id") && params.has("redirect_uri");
  // A stale callback marker can survive in the address bar after Google sign-in.
  // Only resume when Neon actually returned OAuth callback parameters; a marker
  // by itself must never authorize a pre-existing session to enter the workspace.
  const hasNeonOAuthContinuation = params.has("sig") && params.has("ba_param");
  // Neon Managed Better Auth completes Google's code exchange on its own callback
  // endpoint, then redirects to callbackURL with the session cookie already set.
  // That final app redirect is marked by solvex_auth_callback and need not carry
  // the provider's authorization code or state parameters.
  const hasExplicitOAuthCallback = params.get("solvex_auth_callback") === "1";
  const isAuthCallback = hasExplicitOAuthCallback || hasNeonOAuthContinuation;
  const forceInteractiveAuth = !isAuthCallback && /(^|\s)(login|create)(\s|$)/i.test(params.get("prompt") ?? "");
  // Google OAuth credentials are now configured in the production Neon Auth
  // branch, so expose Google sign-in in both sign-in and sign-up modes.
  const googleSignInEnabled = true;
  // Email verification is required by the production Neon Auth configuration.
  const canSendVerificationOtp = typeof auth?.emailOtp?.sendVerificationOtp === "function";
  const canSignInWithOtp = typeof auth?.signIn?.emailOtp === "function" && canSendVerificationOtp;
  const canVerifyEmail = typeof auth?.emailOtp?.verifyEmail === "function";
  const canResetPasswordOtp = typeof auth?.forgetPassword?.emailOtp === "function" &&
    typeof auth?.emailOtp?.resetPassword === "function";

  const ensureOrganization = async () => {
    if (!auth) throw new Error("Authentication service is still loading.");
    if (typeof auth.organization?.list !== "function" ||
        typeof auth.organization?.create !== "function" ||
        typeof auth.organization?.setActive !== "function") {
      throw new Error("The Neon Auth organization plugin is unavailable. Refresh and retry; tenant access remains closed.");
    }
    const organizations = unwrapAuthResult<unknown>(await auth.organization.list());
    if (!Array.isArray(organizations)) throw new Error("Neon Auth returned an invalid organization list.");
    if (organizations.length > 1) throw new Error("This account has multiple workspaces. Select or resolve the correct workspace before entering SOLVEX.");
    let organization = organizations[0] as { id?: string } | undefined;
    if (!organization) {
      const workspaceName = organizationName.trim();
      if (!workspaceName) throw new Error("Enter your business workspace name to finish setting up tenant access.");
      const slugBase = workspaceName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "solvex-workspace";
      organization = unwrapAuthResult<{ id?: string }>(await auth.organization.create({
        name: workspaceName,
        slug: slugBase + "-" + crypto.randomUUID().slice(0, 8),
      }));
    }
    if (!organization?.id) throw new Error("Neon Auth did not confirm the workspace identifier.");
    unwrapAuthResult(await auth.organization.setActive({ organizationId: organization.id }));
  };

  const continueSolveXAuthorization = async () => {
    if (!auth) throw new Error("Authentication service is still loading. Retry in a moment.");
    await ensureOrganization();
    if (hasOAuthRequest || hasNeonOAuthContinuation) {
      const continued = await auth.oauth2.continue({ selected: true });
      if (continued.error) throw new Error("This authorization request expired. Start again from SolveX.");
    } else {
      window.location.assign("/api/login");
    }
  };

  useEffect(() => {
    let alive = true;
    if (!auth) return () => { alive = false; };
    const resume = async () => {
      try {
        const data = unwrapAuthResult<any>(await auth.getSession());
        if (data?.session?.user || data?.user) {
          try {
            // Consume the callback marker immediately. It is a one-time handoff,
            // not a persistent instruction to resume this session on later visits.
            if (isAuthCallback) {
              const cleanUrl = new URL(window.location.href);
              cleanUrl.searchParams.delete("solvex_auth_callback");
              window.history.replaceState(window.history.state, "", cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
            }
            // Both Google and email sign-in return through this same page.
            // Continue into the server-authoritative SOLVEX session even when
            // the user arrived directly rather than through an OAuth client.
            await continueSolveXAuthorization();
          } catch (resumeError) {
            if (alive) setError(resumeError instanceof Error ? resumeError.message : "Could not finish SolveX organization authorization.");
          }
        }
      } catch {
        // Signed-out visitors remain on the login form.
      }
    };
    // Resume only an explicit OAuth request or the callback from a Google
    // sign-in initiated on this page. Direct visits always show the sign-in form.
    if (!isConsent && !forceInteractiveAuth && (hasOAuthRequest || isAuthCallback)) void resume();
    if (isConsent && auth) {
      const clientId = params.get("client_id") ?? "";
      if (!clientId) {
        setError("The OAuth request is missing its client identifier.");
        return () => { alive = false; };
      }
      void auth.oauth2.publicClient({ query: { client_id: clientId } })
        .then(({ data, error: requestError }) => {
          if (!alive) return;
          if (requestError || !data) setError("Unable to load the requesting application.");
          else setClient(data as OAuthClientInfo);
        })
        .catch(() => alive && setError("Unable to load the requesting application."));
    }
    return () => { alive = false; };
  }, [isConsent, params, hasOAuthRequest, isAuthCallback, forceInteractiveAuth, auth]);

  const signInWithGoogle = async () => {
    if (!auth) {
      setError(sdkError || "Neon Auth is not initialized. Reload the page and try again.");
      return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      if (typeof auth.signIn?.social !== "function") {
        throw new Error("Google sign-in is unavailable in the loaded Neon Auth client. The page needs a fresh deployment; no Google credentials need to be changed.");
      }
      const callback = new URL(window.location.href);
      if (organizationName.trim()) callback.searchParams.set("solvex_workspace", organizationName.trim());
      callback.searchParams.set("solvex_auth_callback", "1");
      const result = await auth.signIn.social({
        provider: "google",
        prompt: "select_account",
        // Preserve the OAuth authorization request and optional first-workspace
        // name so Neon Auth can resume the exact SOLVEX callback.
        callbackURL: callback.toString(),
      });
      if (result.error) setError(result.error.message || "Google sign-in could not be started.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in could not be started.");
    } finally { setBusy(false); }
  };

  const signIn = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!auth) { setError("Authentication service is still loading."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      if (typeof auth.signIn?.email !== "function") throw new Error("Email sign-in is unavailable because the authentication client did not initialize correctly. Reload the page and try again.");
      unwrapAuthResult(await auth.signIn.email({ email: email.trim(), password }));
      // Organization membership is the canonical tenant boundary. First-time
      // accounts create one workspace; existing users must resolve to one.
      await continueSolveXAuthorization();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Sign-in failed.";
      if (/verif|unverified|email_not_verified/i.test(message)) {
        setNeedsVerification(true);
        setError("");
        setNotice("Your email address must be verified. Sending a fresh verification code…");
        await sendVerification();
      } else if (/not found|no user|invalid email or password|invalid credentials/i.test(message)) {
        setError("We couldn't sign in with those details. If you have not created a SolveX account yet, choose Create account below.");
      } else {
        setError(message);
      }
    } finally { setBusy(false); }
  };

  const signUp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!auth) { setError("Authentication service is still loading."); return; }
    setBusy(true); setError(""); setNotice("");
    if (password.length < 8) {
      setError("Use a password with at least 8 characters.");
      setBusy(false);
      return;
    }
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      setBusy(false);
      return;
    }
    try {
      if (typeof auth.signUp?.email !== "function") throw new Error("Account creation is unavailable because the Neon Better Auth sign-up method is missing.");
      const result = unwrapAuthResult<any>(await auth.signUp.email({
        email: email.trim(),
        password,
        name: name.trim(),
      }));
      setMode("sign-in");
      setConfirmPassword("");
      setPassword("");
      setOtp("");
      const verified = result?.user?.emailVerified === true;
      setNeedsVerification(!verified);
      setNotice(verified
        ? "Your SolveX account has been created. Sign in with this email and password to continue."
        : "Your SolveX account has been created. Starting email verification…");
      if (!verified) await sendVerification();
      if (hasOAuthRequest && verified) await continueSolveXAuthorization();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Account creation failed.";
      setError(/already exists|already registered|email.*taken/i.test(message)
        ? "An account already exists for this email. Switch to Sign in instead."
        : message);
    } finally { setBusy(false); }
  };

  const sendSignInCode = async () => {
    if (!auth) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (typeof auth.emailOtp?.sendVerificationOtp !== "function") {
        throw new Error("Email sign-in codes are unavailable in this authentication client.");
      }
      unwrapAuthResult(await auth.emailOtp.sendVerificationOtp({ email: email.trim(), type: "sign-in" }));
      setSignInCodeRequested(true);
      setOtp("");
      setNotice("A one-time sign-in code has been sent. Enter the newest code from your inbox.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send a sign-in code.");
    } finally { setBusy(false); }
  };

  const verifySignInOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!auth) { setError("Authentication service is still loading."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      if (typeof auth.signIn?.emailOtp !== "function") {
        throw new Error("Email-code sign-in is unavailable in this authentication client.");
      }
      unwrapAuthResult(await auth.signIn.emailOtp({ email: email.trim(), otp: otp.trim() }));
      setSignInCodeRequested(false);
      setOtp("");
      await continueSolveXAuthorization();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Email-code sign-in failed.");
    } finally { setBusy(false); }
  };

  async function sendVerification() {
    if (!auth) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (typeof auth.emailOtp?.sendVerificationOtp !== "function") {
        throw new Error("Email verification codes are not available in this authentication client. Use email and password, or ask the SOLVEX administrator to enable Email OTP.");
      }
      unwrapAuthResult(await auth.emailOtp.sendVerificationOtp({ email: email.trim(), type: "email-verification" }));
      setNeedsVerification(true);
      setOtp("");
      setNotice("A new email-verification code has been sent. Use the newest code from your inbox.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not send a verification code."); }
    finally { setBusy(false); }
  }

  const sendPasswordResetCode = async () => {
    if (!auth) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (typeof auth.forgetPassword?.emailOtp !== "function") {
        throw new Error("Password-reset codes are not available in this authentication client.");
      }
      const result = await auth.forgetPassword.emailOtp({ email: email.trim() });
      if (result.error) setError(result.error.message || "Could not send a password-reset code.");
      else { setRecoveryMode(true); setOtp(""); setNotice("A password-reset code has been sent. Use the newest code from your inbox."); }
    } catch (err) { setError(err instanceof Error ? err.message : "Could not send a password-reset code."); }
    finally { setBusy(false); }
  };

  const resetPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!auth) { setError("Authentication service is still loading."); return; } setBusy(true); setError(""); setNotice("");
    if (newPassword.length < 8) {
      setError("Use a password with at least 8 characters."); setBusy(false); return;
    }
    if (newPassword !== confirmNewPassword) {
      setError("The new passwords do not match."); setBusy(false); return;
    }
    try {
      if (typeof auth.emailOtp?.resetPassword !== "function") {
        throw new Error("Password reset by email code is not available in this authentication client.");
      }
      const result = await auth.emailOtp.resetPassword({ email: email.trim(), otp: otp.trim(), password: newPassword });
      if (result.error) setError(result.error.message || "Password reset failed.");
      else {
        setPassword(newPassword); setMode("sign-in"); setRecoveryMode(false); setNeedsVerification(false);
        setOtp(""); setNewPassword(""); setConfirmNewPassword("");
        setNotice("Password updated. Sign in with your new password.");
      }
    } catch (err) { setError(err instanceof Error ? err.message : "Password reset failed."); }
    finally { setBusy(false); }
  };

  const verifySignInCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!auth) { setError("Authentication service is still loading."); return; } setBusy(true); setError(""); setNotice("");
    try {
      if (!canVerifyEmail) throw new Error("Email verification is unavailable in the current authentication configuration.");
      unwrapAuthResult(await auth.emailOtp.verifyEmail({ email: email.trim(), otp: otp.trim() }));
      setNeedsVerification(false);
      setOtp("");
      const session = unwrapAuthResult<any>(await auth.getSession());
      if (session?.session || session?.user) {
        await continueSolveXAuthorization();
      } else {
        setNotice("Your email is verified. Sign in with your password to continue.");
      }
    } catch (err) { setError(err instanceof Error ? err.message : "Email verification failed."); }
    finally { setBusy(false); }
  };

  const decideConsent = async (accept: boolean) => {
    if (!auth) return;
    setBusy(true); setError("");
    try {
      const result = await auth.oauth2.consent({ accept });
      if (result.error) setError(result.error.message || "Could not submit consent.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not submit consent."); }
    finally { setBusy(false); }
  };

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-5">
      <section className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-7 shadow-2xl">
        <p className="text-xs uppercase tracking-[0.22em] text-cyan-300">SolveX Paradox Box</p>
        <h1 className="mt-3 text-2xl font-semibold">{isConsent ? "Authorize SolveX API access" : mode === "sign-up" ? "Create your SolveX account" : "Sign in to SolveX"}</h1>
        <p className="mt-2 text-sm text-slate-400">
          {isConsent ? "Review the application requesting access before continuing." : mode === "sign-up" ? "Create your SolveX login using your email address." : "Sign in with your email and password. SOLVEX verifies your business membership before opening your workspace."}
        </p>
        {(error || sdkError) && <p role="alert" className="mt-5 rounded-lg border border-rose-800 bg-rose-950/40 p-3 text-sm text-rose-200">{error || sdkError}</p>}
        {notice && <p role="status" className="mt-5 rounded-lg border border-cyan-800 bg-cyan-950/40 p-3 text-sm text-cyan-200">{notice}</p>}

        {!auth && !sdkError && <p className="mt-5 text-sm text-slate-400">Connecting to secure authentication…</p>}
        {!isConsent && auth && (
          <>
            {!recoveryMode && mode === "sign-up" ? (
              <>
                {googleSignInEnabled && (
                  <>
                    <button type="button" onClick={signInWithGoogle} disabled={busy} className="mt-6 w-full rounded-lg border border-slate-600 bg-white px-4 py-3 font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-50">
                      {busy ? "Connecting to Google…" : "Continue with Google"}
                    </button>
                    <div className="flex items-center gap-3 pt-2 text-xs text-slate-500"><span className="h-px flex-1 bg-slate-700" /><span>or create an account with email</span><span className="h-px flex-1 bg-slate-700" /></div>
                  </>
                )}
              <form onSubmit={signUp} className="mt-6 space-y-4">
                <label className="block text-sm text-slate-300">Name
                  <input autoComplete="name" type="text" required value={name} onChange={e=>setName(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-white outline-none focus:border-cyan-500" />
                </label>
                <label className="block text-sm text-slate-300">Business / workspace name
                  <input autoComplete="organization" type="text" required maxLength={120} value={organizationName} onChange={e=>setOrganizationName(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-white outline-none focus:border-cyan-500" />
                </label>
                <label className="block text-sm text-slate-300">Email
                  <input autoComplete="email" type="email" required value={email} onChange={e=>setEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-white outline-none focus:border-cyan-500" />
                </label>
                <label className="block text-sm text-slate-300">Create password
                  <input autoComplete="new-password" type="password" minLength={8} required value={password} onChange={e=>setPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-white outline-none focus:border-cyan-500" />
                </label>
                <label className="block text-sm text-slate-300">Confirm password
                  <input autoComplete="new-password" type="password" minLength={8} required value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-white outline-none focus:border-cyan-500" />
                </label>
                <button disabled={busy} className="w-full rounded-lg bg-cyan-600 px-4 py-3 font-semibold text-white disabled:opacity-50">{busy ? "Creating account…" : "Create account"}</button>
              </form>
              </>
            ) : recoveryMode ? (
              <form onSubmit={resetPassword} className="mt-6 space-y-4">
                <label className="block text-sm text-slate-300">Email
                  <input autoComplete="email" type="email" required value={email} onChange={e=>setEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-white" />
                </label>
                <label className="block text-sm text-slate-300">Password reset code
                  <input inputMode="numeric" autoComplete="one-time-code" required value={otp} onChange={e=>setOtp(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-white" />
                </label>
                <label className="block text-sm text-slate-300">New password
                  <input autoComplete="new-password" type="password" minLength={8} required value={newPassword} onChange={e=>setNewPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-white" />
                </label>
                <label className="block text-sm text-slate-300">Confirm new password
                  <input autoComplete="new-password" type="password" minLength={8} required value={confirmNewPassword} onChange={e=>setConfirmNewPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-white" />
                </label>
                <button disabled={busy} className="w-full rounded-lg bg-cyan-600 px-4 py-3 font-semibold text-white disabled:opacity-50">{busy ? "Updating password…" : "Reset password"}</button>
              </form>
            ) : (
              <>
              <label className="block text-sm text-slate-300">Business / workspace name (only needed for a first-time account)
                <input autoComplete="organization" type="text" maxLength={120} value={organizationName} onChange={event => setOrganizationName(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-white outline-none focus:border-cyan-500" />
              </label>
              {googleSignInEnabled && (
                <>
                  <button type="button" onClick={signInWithGoogle} disabled={busy} className="mt-6 w-full rounded-lg border border-slate-600 bg-white px-4 py-3 font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-50">
                    {busy ? "Connecting to Google…" : "Continue with Google"}
                  </button>
                  <div className="flex items-center gap-3 pt-2 text-xs text-slate-500"><span className="h-px flex-1 bg-slate-700" /><span>or use email and password</span><span className="h-px flex-1 bg-slate-700" /></div>
                </>
              )}
              <form onSubmit={signIn} className="mt-4 space-y-4">
                <label className="block text-sm text-slate-300">Email
                  <input autoComplete="email" type="email" required value={email} onChange={e=>setEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-white outline-none focus:border-cyan-500" />
                </label>
                <label className="block text-sm text-slate-300">Password
                  <input autoComplete="current-password" type="password" required value={password} onChange={e=>setPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-white outline-none focus:border-cyan-500" />
                </label>
                <button disabled={busy} className="w-full rounded-lg bg-cyan-600 px-4 py-3 font-semibold text-white disabled:opacity-50">{busy ? "Working…" : "Sign in"}</button>
              </form>
              </>
            )}
            {!recoveryMode && <button type="button" onClick={() => { setMode(mode === "sign-in" ? "sign-up" : "sign-in"); setError(""); setNotice(""); setNeedsVerification(false); }} disabled={busy} className="mt-4 w-full text-sm text-cyan-300 underline disabled:opacity-40">
              {mode === "sign-in" ? "Create a SolveX account" : "Already have an account? Sign in"}
            </button>}
            {mode === "sign-in" && !recoveryMode && canResetPasswordOtp && (
              <button type="button" onClick={sendPasswordResetCode} disabled={busy || !email.trim()} className="mt-3 w-full text-sm text-cyan-300 underline disabled:opacity-40">Forgot password? Send a reset code</button>
            )}
            {mode === "sign-in" && !recoveryMode && (
              <>
                {canSignInWithOtp && (
                  <>
                    <button type="button" onClick={sendSignInCode} disabled={busy || !email.trim()} className="mt-4 w-full text-sm text-cyan-300 underline disabled:opacity-40">Email me a sign-in code</button>
                    {signInCodeRequested && (
                      <form onSubmit={verifySignInOtp} className="mt-4 space-y-3 border-t border-slate-800 pt-4">
                        <label className="block text-sm text-slate-300">Email sign-in code
                          <input inputMode="numeric" autoComplete="one-time-code" required value={otp} onChange={e=>setOtp(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-white" />
                        </label>
                        <button disabled={busy} className="w-full rounded-lg border border-cyan-700 px-4 py-3 font-semibold text-cyan-200 disabled:opacity-50">{busy ? "Verifying…" : "Sign in with email code"}</button>
                      </form>
                    )}
                  </>
                )}
                {needsVerification && canVerifyEmail && (
                  <form onSubmit={verifySignInCode} className="mt-5 space-y-3 border-t border-slate-800 pt-5">
                    <label className="block text-sm text-slate-300">Email verification code
                      <input inputMode="numeric" autoComplete="one-time-code" required value={otp} onChange={e=>setOtp(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-white" />
                    </label>
                    <button disabled={busy} className="w-full rounded-lg border border-cyan-700 px-4 py-3 font-semibold text-cyan-200 disabled:opacity-50">Verify email and continue</button>
                  </form>
                )}
                {needsVerification && canSendVerificationOtp && <button type="button" onClick={sendVerification} disabled={busy || !email.trim()} className="mt-4 w-full text-sm text-cyan-300 underline disabled:opacity-40">Send or resend verification code</button>}
              </>
            )}
          </>
        )}

        {isConsent && auth && (
          <div className="mt-6">
            {client ? (
              <>
                <div className="rounded-xl border border-slate-700 bg-slate-950 p-4">
                  <p className="font-semibold">{client.client_name || client.name || "Registered SolveX API client"}</p>
                  <p className="mt-2 break-all text-xs text-slate-400">Client ID: {client.client_id || params.get("client_id")}</p>
                  <p className="mt-3 text-xs text-slate-300">Requested scope: {params.get("scope") || "openid email profile offline_access"}</p>
                  <p className="mt-1 break-all text-xs text-slate-300">Protected resource: {params.get("resource") || "SolveX API"}</p>
                  <p className="mt-2 break-all text-xs text-slate-400">Redirect: {(client.redirect_uris || []).join(", ") || "Registered callback"}</p>
                </div>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <button disabled={busy} onClick={()=>void decideConsent(false)} className="rounded-lg border border-slate-700 px-4 py-3 text-slate-300 disabled:opacity-50">Deny</button>
                  <button disabled={busy} onClick={()=>void decideConsent(true)} className="rounded-lg bg-cyan-600 px-4 py-3 font-semibold text-white disabled:opacity-50">Allow access</button>
                </div>
              </>
            ) : !error ? <p className="text-sm text-slate-400">Loading authorization details…</p> : null}
          </div>
        )}
        <p className="mt-6 text-xs text-slate-500">Protected by Neon Auth. SolveX workspace access also requires an active tenant membership.</p>
      </section>
    </main>
  );
}
