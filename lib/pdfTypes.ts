import type { ObjectId } from "mongodb";

export type PdfDocStatus = "queued" | "processing" | "done" | "failed";
export type PdfJobStatus = "queued" | "processing" | "done" | "failed";

export const PDF_DOCS_COLLECTION = "pdf_docs";
export const PDF_JOBS_COLLECTION = "pdf_jobs";

export type PdfDoc = {
  _id: ObjectId;
  title: string;
  originalFileName: string;
  uploadthingUrl: string;
  uploadthingKey: string;
  status: PdfDocStatus;
  error?: string;
  totalPages: number;
  processedPages: number;
  progress: number;
  createdAt: Date;
  updatedAt: Date;
};

export type PdfJob = {
  _id: ObjectId;
  docId: ObjectId;
  status: PdfJobStatus;
  attempts: number;
  maxAttempts: number;
  lockedAt?: Date;
  lockedBy?: string;
  lastError?: string;
  createdAt: Date;
  updatedAt: Date;
};
