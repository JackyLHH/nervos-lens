import { editionDownload } from "../../../lib/edition-download";

const allowed: string[] = JSON.parse(process.env.EDITION_DOWNLOADS ?? "[]");

export async function GET(_request: Request, { params }: { params: Promise<{ asset: string }> }) {
  const { asset } = await params;
  return editionDownload(asset, allowed);
}
