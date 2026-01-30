import type { NextApiRequest, NextApiResponse } from "next";

import { getDb } from "@/lib/mongo";
import { PDF_DOCS_COLLECTION, type PdfDoc } from "@/lib/pdfTypes";

type ListItem = {
  id: string;
  title: string;
  originalFileName: string;
  uploadthingUrl: string;
  status: PdfDoc["status"];
  error?: string;
  totalPages: number;
  processedPages: number;
  progress: number;
  createdAt: string;
  updatedAt: string;
};

type ListResponse = { ok: true; docs: ListItem[] } | { ok: false; error: string };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ListResponse>
) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  try {
    const db = await getDb();
    const docs = await db
      .collection<PdfDoc>(PDF_DOCS_COLLECTION)
      .find({})
      .sort({ createdAt: -1 })
      .limit(20)
      .toArray();

    const items: ListItem[] = docs.map((doc) => ({
      id: doc._id.toString(),
      title: doc.title,
      originalFileName: doc.originalFileName,
      uploadthingUrl: doc.uploadthingUrl,
      status: doc.status,
      error: doc.error,
      totalPages: doc.totalPages,
      processedPages: doc.processedPages,
      progress: doc.progress,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
    }));

    return res.status(200).json({ ok: true, docs: items });
  } catch (error) {
    const message = error instanceof Error ? error.message : "List failed";
    return res.status(500).json({ ok: false, error: message });
  }
}
