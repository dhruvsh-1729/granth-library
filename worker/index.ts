import dotenv from "dotenv";

import { spawnSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

import { MongoClient, ObjectId, type Collection } from "mongodb";
import Typesense from "typesense";
import { UTApi, UTFile } from "uploadthing/server";

dotenv.config({ path: ".env.local" });
dotenv.config();

function requireEnv(value: string | undefined, name: string) {
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

const mongoUri = requireEnv(process.env.MONGODB_URI, "MONGODB_URI");
const typesenseHost = requireEnv(process.env.TYPESENSE_HOST, "TYPESENSE_HOST");
const typesensePortRaw = Number(process.env.TYPESENSE_PORT ?? 8108);
const typesensePort = Number.isFinite(typesensePortRaw) ? typesensePortRaw : 8108;
const typesenseProtocol = process.env.TYPESENSE_PROTOCOL ?? "http";
const typesenseApiKey = requireEnv(
  process.env.TYPESENSE_API_KEY,
  "TYPESENSE_API_KEY"
);
const tessLang = process.env.TESS_LANG ?? "guj";
const pollIntervalRaw = Number(process.env.JOB_POLL_INTERVAL_MS ?? 1500);
const staleRaw = Number(process.env.JOB_STALE_MS ?? 600000);
const pollIntervalMs = Number.isFinite(pollIntervalRaw) ? pollIntervalRaw : 1500;
const staleMs = Number.isFinite(staleRaw) ? staleRaw : 600000;
const splitPagesRaw = Number(process.env.PDF_SPLIT_PAGES ?? 10);
const splitPages = Number.isFinite(splitPagesRaw) && splitPagesRaw > 0
  ? Math.floor(splitPagesRaw)
  : 10;
const splitThresholdMbRaw = Number(process.env.PDF_SPLIT_THRESHOLD_MB ?? 20);
const splitThresholdBytes =
  Number.isFinite(splitThresholdMbRaw) && splitThresholdMbRaw > 0
    ? Math.floor(splitThresholdMbRaw * 1024 * 1024)
    : Number.POSITIVE_INFINITY;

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

function renderPagePng(pdfPath: string, page: number, outBasePath: string) {
  runCommand("pdftoppm", [
    "-png",
    "-f",
    String(page),
    "-l",
    String(page),
    "-singlefile",
    pdfPath,
    outBasePath,
  ]);
  return `${outBasePath}.png`;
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

function getPartIndex(doc: PdfDoc) {
  const nameMatch = doc.originalFileName.match(/_part_(\d+)\.pdf$/i);
  if (nameMatch) {
    return Number(nameMatch[1]);
  }
  const titleMatch = doc.title.match(/\(Part\s+(\d+)\)/i);
  if (titleMatch) {
    return Number(titleMatch[1]);
  }
  return null;
}

function isSplitPart(doc: PdfDoc) {
  const partIndex = getPartIndex(doc);
  return Number.isFinite(partIndex) && (partIndex ?? 0) > 0;
}

async function uploadPdfToUploadThing(
  utapi: UTApi,
  filePath: string,
  fileName: string
) {
  const buffer = await fs.readFile(filePath);
  const utFile = new UTFile([buffer], fileName, { type: "application/pdf" });
  const result = await utapi.uploadFiles(utFile);
  if (Array.isArray(result)) {
    throw new Error("Unexpected UploadThing response shape");
  }
  if (result.error) {
    throw new Error(result.error.message ?? "UploadThing upload failed");
  }
  const data = result.data;
  const url = data.ufsUrl ?? data.url;
  if (!url) {
    throw new Error("UploadThing upload missing URL");
  }
  return { url, key: data.key };
}

function buildPartFileName(originalFileName: string, part: number) {
  const base = originalFileName.replace(/\.pdf$/i, "");
  return `${base}_part_${part}.pdf`;
}

async function splitAndEnqueue(
  doc: PdfDoc,
  pdfPath: string,
  totalPages: number,
  workDir: string,
  docs: Collection<PdfDoc>,
  jobs: Collection<PdfJob>
) {
  const uploadthingToken = requireEnv(
    process.env.UPLOADTHING_TOKEN,
    "UPLOADTHING_TOKEN"
  );
  const utapi = new UTApi({ token: uploadthingToken });

  const pagesDir = path.join(workDir, "pages");
  const chunksDir = path.join(workDir, "chunks");
  await fs.mkdir(pagesDir, { recursive: true });
  await fs.mkdir(chunksDir, { recursive: true });

  runCommand("pdfseparate", [
    "-f",
    "1",
    "-l",
    String(totalPages),
    pdfPath,
    path.join(pagesDir, "page-%d.pdf"),
  ]);

  const coverPath = path.join(pagesDir, "page-1.pdf");
  const now = new Date();
  const docsToInsert: PdfDoc[] = [];
  const jobsToInsert: PdfJob[] = [];

  let part = 1;
  for (let start = 1; start <= totalPages; start += splitPages) {
    const end = Math.min(totalPages, start + splitPages - 1);
    const chunkFileName = buildPartFileName(doc.originalFileName, part);
    const chunkPath = path.join(chunksDir, `chunk-${part}.pdf`);

    const pagePaths: string[] = [];
    if (start === 1) {
      for (let page = 2; page <= end; page += 1) {
        pagePaths.push(path.join(pagesDir, `page-${page}.pdf`));
      }
    } else {
      for (let page = start; page <= end; page += 1) {
        pagePaths.push(path.join(pagesDir, `page-${page}.pdf`));
      }
    }

    runCommand("pdfunite", [coverPath, ...pagePaths, chunkPath]);

    const uploaded = await uploadPdfToUploadThing(utapi, chunkPath, chunkFileName);

    const docId = new ObjectId();
    const partTitle = `${doc.title} (Part ${part})`;
    docsToInsert.push({
      _id: docId,
      title: partTitle,
      originalFileName: chunkFileName,
      uploadthingUrl: uploaded.url,
      uploadthingKey: uploaded.key,
      status: "queued",
      totalPages: 0,
      processedPages: 0,
      progress: 0,
      createdAt: now,
      updatedAt: now,
    });

    jobsToInsert.push({
      _id: new ObjectId(),
      docId,
      status: "queued",
      attempts: 0,
      maxAttempts: 3,
      createdAt: now,
      updatedAt: now,
    });

    part += 1;
  }

  if (docsToInsert.length) {
    await docs.insertMany(docsToInsert);
  }
  if (jobsToInsert.length) {
    await jobs.insertMany(jobsToInsert);
  }

  return docsToInsert.length;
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

    const job = await jobs.findOneAndUpdate(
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
      const fileStat = await fs.stat(pdfPath);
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

      const shouldSplit =
        !isSplitPart(doc) &&
        totalPages > splitPages &&
        fileStat.size >= splitThresholdBytes;

      if (shouldSplit) {
        await splitAndEnqueue(
          doc,
          pdfPath,
          totalPages,
          workDir,
          docs,
          jobs
        );

        await docs.updateOne(
          { _id: doc._id },
          {
            $set: {
              status: "done",
              processedPages: totalPages,
              progress: 100,
              updatedAt: new Date(),
            },
            $unset: { error: "" },
          }
        );

        await jobs.updateOne(
          { _id: job._id },
          {
            $set: {
              status: "done",
              updatedAt: new Date(),
            },
            $unset: { lockedAt: "", lockedBy: "", lastError: "" },
          }
        );

        continue;
      }

      const partIndex = getPartIndex(doc);
      let processedPages = 0;
      for (let page = 1; page <= totalPages; page += 1) {
        if (partIndex && partIndex > 1 && page === 1) {
          continue;
        }
        const imageBase = path.join(workDir, `page-${page}`);
        const imagePath = renderPagePng(pdfPath, page, imageBase);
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
