import type { IncomingMessage, ServerResponse } from "node:http";

type TrpcRequest = IncomingMessage & {
  method: string;
  query: Record<string, string | string[] | undefined>;
};

let appPromise: Promise<any> | undefined;

export default async function trpcPath(req: TrpcRequest, res: ServerResponse) {
  const host = String(req.headers.host ?? "").split(",")[0].trim().toLowerCase();
  if (host !== "uarefake.space" && host !== "www.uarefake.space") {
    res.statusCode = 400;
    res.setHeader("content-type", "application/json; charset=utf-8");
    return res.end(JSON.stringify({ state: "UNTRUSTED_PUBLIC_HOST" }));
  }

  const incoming = new URL(req.url ?? "/api/trpc", `https://${host}`);
  let pathname = incoming.pathname;
  if (pathname.includes("[...procedure]")) {
    const raw = req.query.procedure;
    const parts = Array.isArray(raw) ? raw.map(String) : typeof raw === "string" ? raw.split("/").filter(Boolean) : [];
    if (!parts.length) {
      res.statusCode = 404;
      res.setHeader("content-type", "application/json; charset=utf-8");
      return res.end(JSON.stringify({ state: "TRPC_PROCEDURE_REQUIRED" }));
    }
    pathname = `/api/trpc/${parts.map(part => encodeURIComponent(part)).join("/")}`;
    incoming.searchParams.delete("procedure");
  }
  req.url = pathname + incoming.search;

  try {
    // @ts-ignore apiApp.js is emitted by the package build before Vercel functions are bundled.
    appPromise ??= import("../../dist/apiApp.js").then(module => module.createApiApp());
    const app = await appPromise;
    return app(req as any, res as any);
  } catch (error) {
    console.error("[SOLVEX tRPC bootstrap]", error);
    res.statusCode = 500;
    res.setHeader("content-type", "application/json; charset=utf-8");
    return res.end(JSON.stringify({ state: "TRPC_BOOTSTRAP_FAILED" }));
  }
}
