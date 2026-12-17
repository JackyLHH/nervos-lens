import { receiveTelegram } from "../../../../lib/telegram-webhook";

export async function POST(request: Request) {
  return receiveTelegram(request);
}
