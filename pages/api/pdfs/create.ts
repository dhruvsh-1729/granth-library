import type { NextApiRequest, NextApiResponse } from "next";
import { ObjectId } from "mongodb";
import { z } from "zod";

import { getDb } from "@/lib/mongo";
import {
  PDF_DOCS_COLLECTION,
  PDF_JOBS_COLLECTION,
  type PdfDoc,
  type PdfJob,
} from "@/lib/pdfTypes";

const createSchema = z.object({
  title: z.string().min(1),
  originalFileName: z.string().min(1),
  uploadthingUrl: z.string().url(),
  uploadthingKey: z.string().min(1),
});

type CreateResponse =
  | { ok: true; docId: string }
  | { ok: false; error: string };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<CreateResponse>
) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const parseResult = createSchema.safeParse(req.body);
  if (!parseResult.success) {
    return res
      .status(400)
      .json({ ok: false, error: "Invalid request body" });
  }

  try {
    const db = await getDb();
    const docs = db.collection<PdfDoc>(PDF_DOCS_COLLECTION);
    const jobs = db.collection<PdfJob>(PDF_JOBS_COLLECTION);

    const now = new Date();

    const docId = new ObjectId();
    const doc: PdfDoc = {
      _id: docId,
      title: parseResult.data.title,
      originalFileName: parseResult.data.originalFileName,
      uploadthingUrl: parseResult.data.uploadthingUrl,
      uploadthingKey: parseResult.data.uploadthingKey,
      status: "queued",
      totalPages: 0,
      processedPages: 0,
      progress: 0,
      createdAt: now,
      updatedAt: now,
    };

    const job: PdfJob = {
      _id: new ObjectId(),
      docId,
      status: "queued",
      attempts: 0,
      maxAttempts: 3,
      createdAt: now,
      updatedAt: now,
    };

    await docs.insertOne(doc);
    await jobs.insertOne(job);

    return res.status(200).json({ ok: true, docId: docId.toString() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Create failed";
    return res.status(500).json({ ok: false, error: message });
  }
}
