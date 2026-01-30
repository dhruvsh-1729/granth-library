import dotenv from "dotenv";

import { spawnSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

import { MongoClient, ObjectId } from "mongodb";
import Typesense from "typesense";

dotenv.config({ path: ".env.local" });
dotenv.config();

const mongoUri = process.env.MONGODB_URI;
const typesenseHost = process.env.TYPESENSE_HOST;
const typesensePortRaw = Number(process.env.TYPESENSE_PORT ?? 8108);
const typesensePort = Number.isFinite(typesensePortRaw) ? typesensePortRaw : 8108;
const typesenseProtocol = process.env.TYPESENSE_PROTOCOL ?? "http";
const typesenseApiKey = process.env.TYPESENSE_API_KEY;
const tessLang = process.env.TESS_LANG ?? "guj";
const pollIntervalRaw = Number(process.env.JOB_POLL_INTERVAL_MS ?? 1500);
const staleRaw = Number(process.env.JOB_STALE_MS ?? 600000);
const pollIntervalMs = Number.isFinite(pollIntervalRaw) ? pollIntervalRaw : 1500;
const staleMs = Number.isFinite(staleRaw) ? staleRaw : 600000;

if (!mongoUri) {
  throw new Error("MONGODB_URI is required");
}
if (!typesenseHost) {
  throw new Error("TYPESENSE_HOST is required");
}
if (!typesenseApiKey) {
  throw new Error("TYPESENSE_API_KEY is required");
}

const PDF_DOCS_COLLECTION = "pdf_docs";
const PDF_JOBS_COLLECTION = "pdf_jobs";
const PDF_PAGES_COLLECTION = "pdf_pages";

type PdfDoc = {
  _id: ObjectId;
  title: string;
  originalFileName: string;
  uploadthingUrl: string;
  uploadthingKey: string;
  status: "queued" | "processing" | "done" | "failed";
  error?: string;
  totalPages: number;
  processedPages: number;
  progress: number;
  createdAt: Date;
  updatedAt: Date;
};

type PdfJob = {
  _id: ObjectId;
  docId: ObjectId;
  status: "queued" | "processing" | "done" | "failed";
  attempts: number;
  maxAttempts: number;
  lockedAt?: Date;
  lockedBy?: string;
  lastError?: string;
  createdAt: Date;
  updatedAt: Date;
};

const workerId = `${os.hostname()}:${process.pid}`;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function runCommand(command: string, args: string[]) {
  const result = spawnSync(command, args, { encoding: "utf8" });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(result.stderr || `Command failed: ${command}`);
  }
  return result.stdout;
}

async function downloadPdf(url: string, outPath: string) {
  const response = await fetch(url);
  if (!response.ok || !response.body) {
    throw new Error(`Failed to download PDF (${response.status})`);
  }
  await pipeline(Readable.fromWeb(response.body as never), createWriteStream(outPath));
}

function getPageCount(pdfPath: string): number {
  const stdout = runCommand("pdfinfo", [pdfPath]);
  const match = stdout.match(/Pages:\s+(\d+)/);
  if (!match) {
    throw new Error("Unable to determine page count");
  }
  return Number(match[1]);
}

function renderPagePng(pdfPath: string, page: number, outPrefix: string) {
  runCommand("pdftoppm", [
    "-png",
    "-f",
    String(page),
    "-l",
    String(page),
    pdfPath,
    outPrefix,
  ]);
  return `${outPrefix}-${page}.png`;
}

function ocrImageToText(imagePath: string, lang: string) {
  const result = spawnSync(
    "tesseract",
    [imagePath, "stdout", "-l", lang, "--psm", "6"],
    { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 }
  );
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(result.stderr || "Tesseract failed");
  }
  return result.stdout;
}

function normalizeText(text: string) {
  return text.normalize("NFC").replace(/\s+/g, " ").trim();
}

async function main() {
  const mongo = new MongoClient(mongoUri);
  await mongo.connect();

  const db = mongo.db();
  const docs = db.collection<PdfDoc>(PDF_DOCS_COLLECTION);
  const jobs = db.collection<PdfJob>(PDF_JOBS_COLLECTION);

  await jobs.createIndex({ status: 1, lockedAt: 1, createdAt: 1 });

  const typesense = new Typesense.Client({
    nodes: [
      {
        host: typesenseHost,
        port: typesensePort,
        protocol: typesenseProtocol,
      },
    ],
    apiKey: typesenseApiKey,
    connectionTimeoutSeconds: 2,
  });

  while (true) {
    const now = new Date();
    const staleBefore = new Date(Date.now() - staleMs);

    const jobResult = await jobs.findOneAndUpdate(
      {
        $expr: { $lt: ["$attempts", "$maxAttempts"] },
        $or: [
          { status: "queued" },
          {
            status: "processing",
            $or: [{ lockedAt: { $lt: staleBefore } }, { lockedAt: { $exists: false } }],
          },
        ],
      },
      {
        $set: {
          status: "processing",
          lockedAt: now,
          lockedBy: workerId,
          updatedAt: now,
        },
        $inc: { attempts: 1 },
      },
      { sort: { createdAt: 1 }, returnDocument: "after" }
    );

    const job = jobResult.value;

    if (!job) {
      await sleep(pollIntervalMs);
      continue;
    }

    const doc = await docs.findOne({ _id: job.docId });
    if (!doc) {
      await jobs.updateOne(
        { _id: job._id },
        {
          $set: {
            status: "failed",
            lastError: "Document not found",
            updatedAt: new Date(),
          },
          $unset: { lockedAt: "", lockedBy: "" },
        }
      );
      continue;
    }

    await docs.updateOne(
      { _id: doc._id },
      {
        $set: { status: "processing", updatedAt: new Date() },
        $unset: { error: "" },
      }
    );

    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "pdf-worker-"));
    const pdfPath = path.join(workDir, "source.pdf");

    try {
      await downloadPdf(doc.uploadthingUrl, pdfPath);

      const totalPages = getPageCount(pdfPath);
      await docs.updateOne(
        { _id: doc._id },
        {
          $set: {
            totalPages,
            processedPages: 0,
            progress: 0,
            updatedAt: new Date(),
          },
        }
      );

      let processedPages = 0;
      const prefix = path.join(workDir, "page");

      for (let page = 1; page <= totalPages; page += 1) {
        const imagePath = renderPagePng(pdfPath, page, prefix);
        const rawText = ocrImageToText(imagePath, tessLang);
        const text = normalizeText(rawText);

        await typesense
          .collections(PDF_PAGES_COLLECTION)
          .documents()
          .upsert({
            id: `${doc._id.toString()}_${page}`,
            docId: doc._id.toString(),
            title: doc.title,
            page,
            text,
            url: doc.uploadthingUrl,
            createdAt: Math.floor(Date.now() / 1000),
          });

        processedPages += 1;
        const progress = totalPages
          ? Math.round((processedPages / totalPages) * 100)
          : 0;

        await docs.updateOne(
          { _id: doc._id },
          {
            $set: {
              processedPages,
              progress,
              updatedAt: new Date(),
            },
          }
        );
      }

      await docs.updateOne(
        { _id: doc._id },
        {
          $set: {
            status: "done",
            processedPages: totalPages,
            progress: 100,
            updatedAt: new Date(),
          },
        }
      );

      await jobs.updateOne(
        { _id: job._id },
        {
          $set: { status: "done", updatedAt: new Date() },
          $unset: { lockedAt: "", lockedBy: "", lastError: "" },
        }
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Worker failed";
      const shouldFail = job.attempts >= job.maxAttempts;

      await jobs.updateOne(
        { _id: job._id },
        {
          $set: {
            status: shouldFail ? "failed" : "queued",
            lastError: message,
            updatedAt: new Date(),
          },
          $unset: { lockedAt: "", lockedBy: "" },
        }
      );

      await docs.updateOne(
        { _id: doc._id },
        {
          $set: {
            status: "failed",
            error: message,
            updatedAt: new Date(),
          },
        }
      );
    } finally {
      await fs.rm(workDir, { recursive: true, force: true });
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
