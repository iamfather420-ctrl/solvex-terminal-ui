import http from "node:http";
import https from "node:https";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

const KINETIC_HOST = "solvex-kinetic-120-clone.onrender.com";

export function attachDaisySessionProxy(server: http.Server): void {
  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = req.url ?? "";
    if (!url.startsWith("/api/daisy/session")) return;
    const headers = { ...req.headers, host: KINETIC_HOST };
    const upstream = https.request({
      host: KINETIC_HOST,
      port: 443,
      path: url,
      method: "GET",
      headers,
    });
    upstream.on("upgrade", (upRes, upSocket, upHead) => {
      const lines = [`HTTP/1.1 101 Switching Protocols`];
      for (const [key, value] of Object.entries(upRes.headers)) {
        if (value == null) continue;
        lines.push(`${key}: ${Array.isArray(value) ? value.join(", ") : value}`);
      }
      socket.write(`${lines.join("\r\n")}\r\n\r\n`);
      if (upHead.length) socket.write(upHead);
      if (head.length) upSocket.write(head);
      upSocket.pipe(socket);
      socket.pipe(upSocket);
    });
    upstream.on("response", (upRes) => {
      socket.write(`HTTP/1.1 ${upRes.statusCode ?? 502} ${upRes.statusMessage ?? "Bad Gateway"}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    });
    upstream.on("error", () => {
      socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
      socket.destroy();
    });
    upstream.end();
  });
}
