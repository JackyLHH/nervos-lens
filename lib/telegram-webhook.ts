import { createHmac, timingSafeEqual } from "node:crypto";
import { get, put } from "@vercel/blob";

export const telegramPrefix = "telegram-messages/v1/";

export function telegramChatIds(value = process.env.TELEGRAM_CHAT_IDS) {
  const ids = value?.split(",").map(id => id.trim()).filter(Boolean) ?? [];
  if (!ids.length || ids.some(id => !/^-[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))) {
    throw new Error("Set TELEGRAM_CHAT_IDS to comma-separated negative Bot API chat IDs.");
  }
  return new Set(ids.map(Number));
}

type Message = {
  message_id: number;
  date: number;
  edit_date?: number;
  chat: { id: number; type: string };
  from?: { id: number; is_bot: boolean };
  sender_chat?: { id: number };
  via_bot?: unknown;
  is_automatic_forward?: boolean;
  text?: string;
  caption?: string;
  reply_to_message?: { message_id: number };
};

type Update = {
  update_id: number;
  message?: Message;
  edited_message?: Message;
  channel_post?: Message;
  edited_channel_post?: Message;
};

const media = ["photo", "video", "audio", "animation", "document", "sticker", "voice", "video_note",
  "poll", "dice", "location", "venue", "contact", "story", "paid_media"];

function normalize(update: Update, chats: Set<number>, secret: string) {
  const m = update?.message ?? update?.edited_message ?? update?.channel_post ?? update?.edited_channel_post;
  if (!m?.chat || !chats.has(m.chat.id) || !["group", "supergroup", "channel"].includes(m.chat.type)
    || !Number.isSafeInteger(update.update_id) || !Number.isSafeInteger(m.message_id) || m.message_id <= 0
    || !Number.isSafeInteger(m.date) || m.date <= 0 || m.date > 253402300799
    || m.via_bot || m.is_automatic_forward || (m.from?.is_bot && !m.sender_chat)) return null;

  const text = (m.text ?? m.caption ?? "").trim();
  if (!text && !media.some(field => Object.hasOwn(m, field))) return null;
  // Telegram can supply a synthetic user for posts sent on behalf of a chat.
  // Keep the message, but never count a channel or anonymous admin as a person.
  const user = m.sender_chat ? undefined : m.from?.id;
  const author = user && Number.isSafeInteger(user)
    ? createHmac("sha256", secret).update("telegram-author:" + user).digest("hex") : undefined;
  return {
    chatId: m.chat.id,
    chatType: m.chat.type,
    updateId: update.update_id,
    editedAt: m.edit_date ?? 0,
    message: {
      type: "message", id: m.message_id, date_unixtime: m.date, text,
      from_id: author, reply_to_message_id: m.reply_to_message?.message_id,
    },
  };
}

type RecordEntry = NonNullable<ReturnType<typeof normalize>>;

async function save(entry: RecordEntry, storage: Pick<typeof import("@vercel/blob"), "get" | "put">) {
  const day = new Date(entry.message.date_unixtime * 1000).toISOString().slice(0, 10);
  const path = telegramPrefix + day + "/" + entry.chatId + "/" + entry.message.id + ".json";
  const options = {
    access: "private" as const, addRandomSuffix: false, contentType: "application/json",
    abortSignal: AbortSignal.timeout(10000),
  };
  const body = JSON.stringify(entry);
  try {
    await storage.put(path, body, { ...options, allowOverwrite: false });
  } catch (error) {
    // A retry or edit can race the first delivery. Only replace a known older version.
    const file = await storage.get(path, { access: "private", useCache: false, abortSignal: options.abortSignal });
    if (file?.statusCode !== 200) throw error;
    const old: RecordEntry = await new Response(file.stream).json();
    if (old.editedAt > entry.editedAt || (old.editedAt === entry.editedAt && old.updateId >= entry.updateId)) return;
    await storage.put(path, body, { ...options, ifMatch: file.blob.etag });
  }
}

export async function receiveTelegram(request: Request, storage = { get, put }) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!secret) return new Response(null, { status: 503 });
  const supplied = Buffer.from(request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "");
  const expected = Buffer.from(secret);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return new Response(null, { status: 403 });
  }

  let update: Update;
  try {
    update = await request.json();
  } catch {
    return new Response(null, { status: 400 });
  }
  try {
    const entry = normalize(update, telegramChatIds(), secret);
    if (entry) await save(entry, storage);
    return new Response(null, { status: 204 });
  } catch {
    // Telegram retries non-2xx deliveries. Never echo message content or storage errors.
    return new Response(null, { status: 503 });
  }
}
