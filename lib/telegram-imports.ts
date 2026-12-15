import { createHash } from "node:crypto";
import { get, list, put } from "@vercel/blob";

const maximumUploadBytes = 4 * 1024 * 1024;
const maximumContentBytes = 8 * 1024 * 1024;
const maximumReceiptBytes = 4 * 1024;
const storageTimeoutMs = 10_000;
const recentLimit = 20;
const contentPrefix = "telegram-imports/v1/content/";
const recentPrefix = "telegram-imports/v1/recent/";
const digestPattern = /^[a-f0-9]{64}$/;
const chatTypes: ReadonlySet<string> = new Set([
  "private_group", "private_supergroup", "public_supergroup", "private_channel", "public_channel",
]);
const chatFields = new Set(["id", "name", "type", "messages"]);

export type TelegramImportSummary = {
  id: string;
  chatName: string;
  messageCount: number;
  skippedCount: number;
  firstMessageAt: string | null;
  lastMessageAt: string | null;
  uploadedAt: string;
};

type TelegramMessage = { id: number; sentAt: string; text: string; replyToMessageId?: number };
type TelegramExport = {
  chatId: number;
  chatType: string;
  chatName: string;
  skippedCount: number;
  messages: TelegramMessage[];
};

export class TelegramImportRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

class JsonTooLarge extends Error {}

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function explicitTimestamp(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)$/.exec(value);
  if (!match) return null;

  const day = new Date(`${match[1]}T00:00:00Z`);
  const date = new Date(value);
  if (!Number.isFinite(day.valueOf()) || day.toISOString().slice(0, 10) !== match[1]
    || !Number.isFinite(date.valueOf()) || date.getUTCFullYear() < 0 || date.getUTCFullYear() > 9_999) return null;
  return date.toISOString();
}

function messageTimestamp(message: Record<string, unknown>): string | null {
  const value = message.date_unixtime;
  const seconds = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (isInteger(seconds) && seconds >= 0 && seconds <= 253_402_300_799) {
    return new Date(seconds * 1_000).toISOString();
  }
  // Telegram Desktop's date without an offset is local to the exporting device.
  return explicitTimestamp(message.date);
}

function plainText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (!Array.isArray(value)) return "";
  return value.map((part) => {
    if (typeof part === "string") return part;
    const text = object(part)?.text;
    return typeof text === "string" ? text : "";
  }).join("").trim();
}

export function parseTelegramExport(payload: unknown): TelegramExport {
  const chat = object(payload);
  if (!chat || Object.keys(chat).some((key) => !chatFields.has(key))
    || !isInteger(chat.id) || chat.id === 0 || typeof chat.name !== "string" || !Array.isArray(chat.messages)) {
    throw new TelegramImportRequestError(400, "Upload the result.json export of one Telegram Desktop group or channel.");
  }
  if (typeof chat.type !== "string" || !chatTypes.has(chat.type)) {
    throw new TelegramImportRequestError(400, "This Telegram export must be from a group or channel.");
  }

  const chatName = Array.from(chat.name.trim()).slice(0, 256).join("").trimEnd();
  if (!chatName) throw new TelegramImportRequestError(400, "The Telegram chat name is missing.");

  const messages = new Map<number, TelegramMessage>();
  for (const value of chat.messages) {
    const message = object(value);
    if (!message || message.type !== "message" || !isInteger(message.id) || message.id <= 0
      || messages.has(message.id)) continue;

    const sentAt = messageTimestamp(message);
    const text = plainText(message.text) || plainText(message.text_entities);
    if (!sentAt || !text) continue;

    const reply = message.reply_to_message_id;
    messages.set(message.id, {
      id: message.id, sentAt, text,
      ...(isInteger(reply) && reply > 0 && reply !== message.id ? { replyToMessageId: reply } : {}),
    });
  }

  return {
    chatId: chat.id,
    chatType: chat.type,
    chatName,
    skippedCount: chat.messages.length - messages.size,
    messages: [...messages.values()].sort((first, second) => first.sentAt.localeCompare(second.sentAt) || first.id - second.id),
  };
}

async function readJson(body: ReadableStream<Uint8Array>, limit: number): Promise<unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      size += value.byteLength;
      if (size > limit) throw new JsonTooLarge();
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function readTelegramExport(request: Request): Promise<TelegramExport> {
  if (request.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    throw new TelegramImportRequestError(415, "Upload a Telegram Desktop JSON file.");
  }
  if (Number(request.headers.get("Content-Length")) > maximumUploadBytes) {
    throw new TelegramImportRequestError(413, "Telegram imports are limited to 4 MiB per file.");
  }
  if (!request.body) throw new TelegramImportRequestError(400, "No Telegram JSON file was supplied.");

  let payload: unknown;
  try {
    payload = await readJson(request.body, maximumUploadBytes);
  } catch (error) {
    if (error instanceof JsonTooLarge) {
      throw new TelegramImportRequestError(413, "Telegram imports are limited to 4 MiB per file.");
    }
    throw new TelegramImportRequestError(400, "The file must contain valid UTF-8 JSON.");
  }
  return parseTelegramExport(payload);
}

function readReceipt(value: unknown, id: string): TelegramImportSummary {
  const record = object(value);
  if (!record || record.id !== id || !digestPattern.test(id) || typeof record.chatName !== "string"
    || !record.chatName || Array.from(record.chatName).length > 256
    || !isInteger(record.messageCount) || record.messageCount < 0
    || !isInteger(record.skippedCount) || record.skippedCount < 0) {
    throw new Error("Invalid stored Telegram import receipt");
  }

  const uploadedAt = explicitTimestamp(record.uploadedAt);
  const firstMessageAt = explicitTimestamp(record.firstMessageAt);
  const lastMessageAt = explicitTimestamp(record.lastMessageAt);
  if (!uploadedAt || (record.messageCount === 0
    ? record.firstMessageAt !== null || record.lastMessageAt !== null
    : !firstMessageAt || !lastMessageAt || firstMessageAt > lastMessageAt)) {
    throw new Error("Invalid stored Telegram import dates");
  }
  return {
    id, chatName: record.chatName, messageCount: record.messageCount, skippedCount: record.skippedCount,
    firstMessageAt, lastMessageAt, uploadedAt,
  };
}

function recentPath(record: TelegramImportSummary): string {
  const order = String(Number.MAX_SAFE_INTEGER - Date.parse(record.uploadedAt)).padStart(16, "0");
  return `${recentPrefix}${order}-${record.id}.json`;
}

async function readPrivateJson(path: string, limit: number, signal: AbortSignal): Promise<unknown> {
  const file = await get(path, { access: "private", useCache: false, abortSignal: signal });
  if (!file) return null;
  if (file.statusCode !== 200) throw new Error("Unreadable private Telegram import");
  if (file.blob.size > limit) {
    await file.stream.cancel().catch(() => undefined);
    throw new Error("Oversized private Telegram import");
  }
  return readJson(file.stream, limit);
}

async function writePrivateJson(path: string, value: unknown, signal: AbortSignal) {
  await put(path, JSON.stringify(value), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: false,
    abortSignal: signal,
  });
}

export function telegramImportStorageConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim() || process.env.BLOB_STORE_ID?.trim());
}

export async function saveTelegramImport(parsed: TelegramExport) {
  const id = createHash("sha256").update(JSON.stringify(parsed)).digest("hex");
  const { chatName, chatId, chatType, skippedCount, messages } = parsed;
  const proposedReceipt: TelegramImportSummary = {
    id, chatName, messageCount: messages.length, skippedCount,
    firstMessageAt: messages[0]?.sentAt ?? null,
    lastMessageAt: messages.at(-1)?.sentAt ?? null,
    uploadedAt: new Date().toISOString(),
  };
  const contentPath = `${contentPrefix}${id}.json`;
  let receipt = proposedReceipt;
  let duplicate = false;
  const signal = AbortSignal.timeout(storageTimeoutMs);

  try {
    await writePrivateJson(contentPath, { version: 1, import: receipt, chatId, chatType, messages }, signal);
  } catch (error) {
    // Create-only writes return the winning receipt after a concurrent upload or a lost response.
    const existing = object(await readPrivateJson(contentPath, maximumContentBytes, signal));
    if (!existing || existing.version !== 1) throw error;
    receipt = readReceipt(existing.import, id);
    duplicate = true;
  }

  const summaryPath = recentPath(receipt);
  try {
    await writePrivateJson(summaryPath, receipt, signal);
  } catch (error) {
    // An identical retry can fill this index entry after a partial write of the two objects.
    const summary = await readPrivateJson(summaryPath, maximumReceiptBytes, signal);
    if (!summary || JSON.stringify(readReceipt(summary, id)) !== JSON.stringify(receipt)) throw error;
  }

  return { import: receipt, duplicate };
}

export async function listTelegramImports(): Promise<TelegramImportSummary[]> {
  const signal = AbortSignal.timeout(storageTimeoutMs);
  const { blobs } = await list({ prefix: recentPrefix, limit: recentLimit, abortSignal: signal });
  // Blob lists paths in lexical order, so the inverted upload timestamp makes this the newest page.
  const imports = await Promise.all(blobs.map(async ({ pathname }) => {
    const key = /^(\d{16})-([a-f0-9]{64})\.json$/.exec(pathname.slice(recentPrefix.length));
    if (!pathname.startsWith(recentPrefix) || !key) return null;
    const value = await readPrivateJson(pathname, maximumReceiptBytes, signal);
    if (!value) return null;
    const receipt = readReceipt(value, key[2]);
    if (recentPath(receipt) !== pathname) throw new Error("Invalid stored Telegram import key");
    return receipt;
  }));
  return imports.filter((receipt): receipt is TelegramImportSummary => receipt !== null);
}
