import { isAdminAuthenticated, isSameOrigin } from "../../../../lib/admin-auth";
import {
  listTelegramImports,
  readTelegramExport,
  saveTelegramImport,
  TelegramImportRequestError,
  telegramImportStorageConfigured,
} from "../../../../lib/telegram-imports";

const responseHeaders = { "Cache-Control": "private, no-store" };

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: responseHeaders });
}

export async function GET() {
  if (!await isAdminAuthenticated()) return json({ error: "Administrator sign-in required." }, 401);
  if (!telegramImportStorageConfigured()) return json({ error: "Telegram import storage is unavailable." }, 503);

  try {
    return json({ imports: await listTelegramImports() });
  } catch {
    return json({ error: "Could not load recent Telegram imports." }, 503);
  }
}

export async function POST(request: Request) {
  if (!await isAdminAuthenticated()) return json({ error: "Administrator sign-in required." }, 401);
  if (!isSameOrigin(request)) return json({ error: "The upload must come from this site." }, 403);
  if (!telegramImportStorageConfigured()) return json({ error: "Telegram import storage is unavailable." }, 503);

  try {
    const parsed = await readTelegramExport(request);
    return json(await saveTelegramImport(parsed));
  } catch (error) {
    if (error instanceof TelegramImportRequestError) return json({ error: error.message }, error.status);
    return json({ error: "Could not save this Telegram import. Retry the same file." }, 503);
  }
}
