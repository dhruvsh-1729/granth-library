import type { NextApiRequest, NextApiResponse } from "next";
import { ObjectId } from "mongodb";

import { getDb } from "@/lib/mongo";
import { PDF_DOCS_COLLECTION, type PdfDoc } from "@/lib/pdfTypes";

type DocResponse =
  | { ok: true; doc: PdfDoc & { id: string } }
  | { ok: false; error: string };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<DocResponse>
) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const id = Array.isArray(req.query.id) ? req.query.id[0] : req.query.id;
  if (!id || !ObjectId.isValid(id)) {
    return res.status(400).json({ ok: false, error: "Invalid id" });
  }

  try {
    const db = await getDb();
    const doc = await db
      .collection<PdfDoc>(PDF_DOCS_COLLECTION)
      .findOne({ _id: new ObjectId(id) });

    if (!doc) {
      return res.status(404).json({ ok: false, error: "Not found" });
    }

    return res.status(200).json({ ok: true, doc: { ...doc, id } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Fetch failed";
    return res.status(500).json({ ok: false, error: message });
  }
}
