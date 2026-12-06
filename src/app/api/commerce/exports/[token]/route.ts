import { db } from "@/lib/server/db";
import { jsonError } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await context.params;
  if (!token || !/^[a-f0-9]{16,80}$/i.test(token)) {
    return jsonError("Jeton d'export invalide.", 400);
  }

  const file = await db.comExportFile.findUnique({ where: { token } });
  if (!file) {
    return jsonError("Document introuvable.", 404);
  }
  if (file.expiresAt <= new Date()) {
    return jsonError("Lien de téléchargement expiré.", 410);
  }

  const buffer = Buffer.from(file.contentBase64, "base64");
  const safeFilename = file.filename.replace(/[^a-zA-Z0-9._-]/g, "_");

  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": file.mimeType,
      "Content-Disposition": `attachment; filename="${safeFilename}"`,
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, no-store",
    },
  });
}
