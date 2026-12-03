/**
 * Test-only inbox: a local SMTP server that keeps every message in memory, plus
 * a small HTTP API so test workers can read them. Started by the global setup;
 * the app sends to it through its normal nodemailer path (SMTP_HOST=127.0.0.1).
 */

import { createServer, type Server } from "node:http";

import { simpleParser } from "mailparser";
import { SMTPServer } from "smtp-server";

export interface CapturedMail {
  readonly id: number;
  readonly to: string[];
  readonly from: string;
  readonly subject: string;
  readonly text: string;
  readonly receivedAt: string;
}

export interface MailCapture {
  readonly messages: CapturedMail[];
  close(): Promise<void>;
}

export async function startMailCapture(options: { smtpPort: number; apiPort: number }): Promise<MailCapture> {
  const messages: CapturedMail[] = [];
  let nextId = 1;

  const smtp = new SMTPServer({
    secure: false,
    authOptional: true,
    disabledCommands: ["STARTTLS", "AUTH"],
    logger: false,
    banner: "TRCHR test inbox",
    onData(stream, session, callback) {
      simpleParser(stream)
        .then((parsed) => {
          messages.push({
            id: nextId++,
            to: session.envelope.rcptTo.map((rcpt) => rcpt.address.toLowerCase()),
            from: session.envelope.mailFrom ? session.envelope.mailFrom.address : "",
            subject: parsed.subject ?? "",
            text: parsed.text ?? "",
            receivedAt: new Date().toISOString(),
          });
          callback();
        })
        .catch((error: Error) => callback(error));
    },
  });

  await new Promise<void>((resolve, reject) => {
    smtp.once("error", reject);
    smtp.listen(options.smtpPort, "127.0.0.1", () => resolve());
  });

  const api: Server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    response.setHeader("Content-Type", "application/json");
    if (url.pathname === "/health") {
      response.end(JSON.stringify({ ok: true }));
    } else if (url.pathname === "/messages" && request.method === "GET") {
      const to = url.searchParams.get("to")?.toLowerCase();
      response.end(JSON.stringify(to ? messages.filter((m) => m.to.includes(to)) : messages));
    } else {
      response.statusCode = 404;
      response.end(JSON.stringify({ error: "not found" }));
    }
  });
  await new Promise<void>((resolve, reject) => {
    api.once("error", reject);
    api.listen(options.apiPort, "127.0.0.1", () => resolve());
  });

  return {
    messages,
    async close() {
      await Promise.all([
        new Promise<void>((resolve) => smtp.close(() => resolve())),
        new Promise<void>((resolve) => api.close(() => resolve())),
      ]);
    },
  };
}
