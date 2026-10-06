const encoder = new TextEncoder();

export type MailMessage = {
  from: string;
  fromName: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string | null;
  messageId: string;
};

export type GmailSmtpConfig = {
  username: string;
  password: string;
  senders: Record<"fasomode" | "royalshop" | "mgs", string>;
};

function isEmail(value: string): boolean {
  return value.length <= 254 &&
    /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+$/i
      .test(value);
}

function base64(value: string): string {
  const bytes = encoder.encode(value);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function base64Lines(value: string): string {
  const encoded = base64(value);
  return encoded.match(/.{1,76}/g)?.join("\r\n") ?? "";
}

function encodedHeader(value: string): string {
  return `=?UTF-8?B?${base64(value)}?=`;
}

function encodeAddress(name: string, email: string): string {
  if (!isEmail(email) || /[\r\n]/.test(name)) {
    throw new Error("Invalid email sender.");
  }
  return `${encodedHeader(name)} <${email}>`;
}

export function formatSmtpMessage(message: MailMessage): string {
  if (!isEmail(message.to) || !isEmail(message.from)) {
    throw new Error("Invalid email address.");
  }
  if (message.replyTo && !isEmail(message.replyTo)) {
    throw new Error("Invalid reply-to address.");
  }
  if (/[\r\n]/.test(message.messageId)) {
    throw new Error("Invalid message identifier.");
  }

  const boundary = `auth-${crypto.randomUUID()}`;
  const headers = [
    `From: ${encodeAddress(message.fromName, message.from)}`,
    `To: <${message.to}>`,
    `Subject: ${encodedHeader(message.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${message.messageId}>`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  if (message.replyTo) headers.push(`Reply-To: <${message.replyTo}>`);

  return [
    ...headers,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    base64Lines(message.text.replace(/\r?\n/g, "\r\n")),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    base64Lines(message.html),
    `--${boundary}--`,
  ].join("\r\n");
}

async function writeAll(connection: Deno.TlsConn, value: string): Promise<void> {
  const bytes = encoder.encode(value);
  let offset = 0;
  while (offset < bytes.length) {
    const written = await connection.write(bytes.subarray(offset));
    if (written <= 0) throw new Error("SMTP connection closed.");
    offset += written;
  }
}

class SmtpReplyReader {
  private readonly chunk = new Uint8Array(2048);
  private readonly decoder = new TextDecoder();
  private buffered = "";

  constructor(private readonly connection: Deno.TlsConn) {}

  async read(): Promise<number> {
    const lines: string[] = [];
    let expectedCode: string | undefined;
    while (true) {
      const line = await this.readLine();
      const match = /^(\d{3})([ -])/.exec(line);
      if (!match || (expectedCode && expectedCode !== match[1])) {
        throw new Error("Invalid SMTP response.");
      }
      expectedCode = match[1];
      lines.push(line);
      if (match[2] === " ") return Number(expectedCode);
      if (lines.length > 20) throw new Error("SMTP response is too long.");
    }
  }

  private async readLine(): Promise<string> {
    while (true) {
      const newline = this.buffered.indexOf("\n");
      if (newline >= 0) {
        const line = this.buffered.slice(0, newline).replace(/\r$/, "");
        this.buffered = this.buffered.slice(newline + 1);
        if (line.length > 2048) throw new Error("SMTP response line is too long.");
        return line;
      }
      const length = await this.connection.read(this.chunk);
      if (length === null) throw new Error("SMTP connection closed.");
      this.buffered += this.decoder.decode(this.chunk.subarray(0, length), {
        stream: true,
      });
      if (this.buffered.length > 8192) {
        throw new Error("SMTP response is too long.");
      }
    }
  }
}

async function command(
  connection: Deno.TlsConn,
  reader: SmtpReplyReader,
  value: string,
  accepted: readonly number[],
): Promise<void> {
  await writeAll(connection, `${value}\r\n`);
  const status = await reader.read();
  if (!accepted.includes(status)) throw new Error("Gmail SMTP rejected a command.");
}

export async function sendGmailSmtp(
  config: GmailSmtpConfig,
  message: MailMessage,
): Promise<void> {
  if (!config.username || !config.password) {
    throw new Error("Gmail SMTP credentials are not configured.");
  }
  if (!isEmail(config.username)) throw new Error("Invalid Gmail SMTP username.");

  const wireMessage = formatSmtpMessage(message);
  const connection = await Deno.connectTls({
    hostname: "smtp.gmail.com",
    port: 465,
  });
  const timeout = setTimeout(() => connection.close(), 10_000);

  try {
    const reader = new SmtpReplyReader(connection);
    if (await reader.read() !== 220) throw new Error("Gmail SMTP is unavailable.");
    await command(
      connection,
      reader,
      "EHLO plateforme-mindgraphixsolution.vercel.app",
      [250],
    );
    await command(connection, reader, "AUTH LOGIN", [334]);
    await command(connection, reader, base64(config.username), [334]);
    await command(connection, reader, base64(config.password), [235]);
    await command(connection, reader, `MAIL FROM:<${message.from}>`, [250]);
    await command(connection, reader, `RCPT TO:<${message.to}>`, [250, 251]);
    await command(connection, reader, "DATA", [354]);
    await writeAll(
      connection,
      `${wireMessage.replace(/(^|\r\n)\./g, "$1..")}\r\n.\r\n`,
    );
    if (await reader.read() !== 250) {
      throw new Error("Gmail SMTP did not accept the email.");
    }
    await writeAll(connection, "QUIT\r\n");
  } finally {
    clearTimeout(timeout);
    connection.close();
  }
}
