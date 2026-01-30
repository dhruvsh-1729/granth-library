import { useEffect, useMemo, useState } from "react";
import { UploadButton } from "@uploadthing/react";

import type { UploadRouter } from "@/lib/uploadthing";

type PdfDocItem = {
  id: string;
  title: string;
  originalFileName: string;
  uploadthingUrl: string;
  status: "queued" | "processing" | "done" | "failed";
  error?: string;
  totalPages: number;
  processedPages: number;
  progress: number;
  createdAt: string;
  updatedAt: string;
};

type ListResponse = { ok: true; docs: PdfDocItem[] } | { ok: false; error: string };

type UploadFile = {
  key: string;
  name: string;
  url?: string;
  ufsUrl?: string;
};

export default function PdfUploadPage() {
  const [docs, setDocs] = useState<PdfDocItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [uploadMessage, setUploadMessage] = useState<string | null>(null);

  const sortedDocs = useMemo(() => docs, [docs]);

  useEffect(() => {
    let active = true;

    const fetchDocs = async () => {
      try {
        const response = await fetch("/api/pdfs/list");
        const data = (await response.json()) as ListResponse;
        if (!response.ok || !data.ok) {
          throw new Error("Failed to fetch documents");
        }
        if (active) {
          setDocs(data.docs);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load docs");
        }
      }
    };

    fetchDocs();
    const interval = setInterval(fetchDocs, 1500);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  async function handleUploadComplete(files: UploadFile[]) {
    if (!files.length) return;

    setUploadMessage(`Creating ${files.length} job(s)...`);

    let successCount = 0;
    for (const file of files) {
      const url = file.ufsUrl ?? file.url;
      if (!url) {
        continue;
      }

      const title = file.name.replace(/\.[^/.]+$/, "");

      try {
        const response = await fetch("/api/pdfs/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            originalFileName: file.name,
            uploadthingUrl: url,
            uploadthingKey: file.key,
          }),
        });
        const data = (await response.json()) as { ok: boolean; error?: string };
        if (!response.ok || !data.ok) {
          throw new Error(data.error ?? "Failed to create job");
        }
        successCount += 1;
      } catch (err) {
        setUploadMessage(err instanceof Error ? err.message : "Failed to create job");
        return;
      }
    }

    setUploadMessage(`Queued ${successCount} file(s) for processing.`);
  }

  return (
    <div className="page">
      <main className="card">
        <header className="header">
          <h1>PDF Upload</h1>
          <p className="subtitle">Upload a PDF and track OCR progress.</p>
        </header>

        <section className="upload-section">
          <UploadButton<UploadRouter, "pdfUploader">
            endpoint="pdfUploader"
            onClientUploadComplete={handleUploadComplete}
            onUploadError={(err) => {
              setUploadMessage(err.message ?? "Upload failed");
            }}
          />
          {uploadMessage ? <p className="note">{uploadMessage}</p> : null}
        </section>

        {error ? <p className="error">{error}</p> : null}

        <section className="list">
          <h2>Recent PDFs</h2>
          {sortedDocs.length === 0 ? (
            <p className="note">No uploads yet.</p>
          ) : (
            <ul className="docs">
              {sortedDocs.map((doc) => (
                <li key={doc.id} className="doc">
                  <div className="doc-header">
                    <div>
                      <strong>{doc.title}</strong>
                      <p className="meta">{doc.originalFileName}</p>
                    </div>
                    <span className={`status status-${doc.status}`}>
                      {doc.status}
                    </span>
                  </div>

                  <div className="progress">
                    <div
                      className="progress-bar"
                      style={{ width: `${doc.progress}%` }}
                    />
                  </div>
                  <div className="progress-meta">
                    <span>
                      {doc.processedPages}/{doc.totalPages || 0} pages
                    </span>
                    <span>{doc.progress}%</span>
                  </div>

                  {doc.error ? <p className="error">{doc.error}</p> : null}

                  {doc.status === "done" ? (
                    <a
                      className="link"
                      href={`${doc.uploadthingUrl}#page=1`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open PDF
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      <style jsx>{`
        .page {
          min-height: 100vh;
          background: #f6f4ef;
          display: flex;
          justify-content: center;
          padding: 48px 16px;
          font-family: "Segoe UI", Tahoma, Geneva, Verdana, sans-serif;
          color: #1f2937;
        }

        .card {
          width: 100%;
          max-width: 900px;
          background: #ffffff;
          border-radius: 18px;
          padding: 32px;
          box-shadow: 0 20px 40px rgba(15, 23, 42, 0.08);
        }

        .header h1 {
          margin: 0;
          font-size: 32px;
        }

        .subtitle {
          margin: 8px 0 0;
          color: #6b7280;
        }

        .upload-section {
          margin-top: 24px;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }

        .note {
          color: #6b7280;
        }

        .error {
          color: #dc2626;
        }

        .list {
          margin-top: 32px;
        }

        .list h2 {
          margin-bottom: 12px;
        }

        .docs {
          list-style: none;
          padding: 0;
          margin: 0;
          display: grid;
          gap: 16px;
        }

        .doc {
          border: 1px solid #e5e7eb;
          border-radius: 12px;
          padding: 16px;
          background: #fafafa;
        }

        .doc-header {
          display: flex;
          justify-content: space-between;
          gap: 12px;
        }

        .meta {
          margin: 4px 0 0;
          color: #6b7280;
          font-size: 14px;
        }

        .status {
          text-transform: capitalize;
          font-size: 13px;
          padding: 4px 10px;
          border-radius: 999px;
          height: fit-content;
          background: #e5e7eb;
          color: #374151;
        }

        .status-processing {
          background: #dbeafe;
          color: #1d4ed8;
        }

        .status-done {
          background: #dcfce7;
          color: #15803d;
        }

        .status-failed {
          background: #fee2e2;
          color: #dc2626;
        }

        .progress {
          position: relative;
          margin-top: 12px;
          height: 8px;
          border-radius: 999px;
          background: #e5e7eb;
          overflow: hidden;
        }

        .progress-bar {
          height: 100%;
          background: #111827;
        }

        .progress-meta {
          display: flex;
          justify-content: space-between;
          margin-top: 8px;
          font-size: 13px;
          color: #6b7280;
        }

        .link {
          display: inline-block;
          margin-top: 12px;
          color: #1d4ed8;
          font-weight: 600;
          text-decoration: none;
        }

        .link:hover {
          text-decoration: underline;
        }
      `}</style>
    </div>
  );
}
