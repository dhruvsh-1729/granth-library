import { useEffect, useState } from "react";

type SearchHit = {
  id: string;
  docId: string;
  title: string;
  page: number;
  url: string;
  snippet: string;
  score?: number;
};

type SearchResponse = {
  hits: SearchHit[];
  page?: number;
  perPage?: number;
  error?: string;
};

export default function Home() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setupMessage, setSetupMessage] = useState<string | null>(null);
  const searchTerm = query.trim().replace(/\s+/g, " ");

  useEffect(() => {
    const trimmed = query.trim().replace(/\s+/g, " ");

    if (trimmed.length < 2) {
      setResults([]);
      setLoading(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    const handle = setTimeout(async () => {
        setLoading(true);
        setError(null);

      try {
        const response = await fetch(
          `/api/search?q=${encodeURIComponent(trimmed)}&page=1`,
          { signal: controller.signal }
        );
        const data = (await response.json()) as SearchResponse;
        if (!response.ok) {
          throw new Error(data.error ?? "Search failed");
        }
        setResults(data.hits ?? []);
      } catch (err) {
        if ((err as Error).name === "AbortError") {
          return;
        }
        setError(err instanceof Error ? err.message : "Search failed");
      } finally {
        setLoading(false);
      }
    }, 250);

    return () => {
      controller.abort();
      clearTimeout(handle);
    };
  }, [query]);

  async function handleSetup() {
    setSetupMessage("Initializing...");
    try {
      const response = await fetch("/api/typesense/setup", {
        method: "POST",
      });
      const data = (await response.json()) as { created?: boolean; error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Setup failed");
      }
      setSetupMessage(data.created ? "Collection created." : "Collection ready.");
    } catch (err) {
      setSetupMessage(err instanceof Error ? err.message : "Setup failed");
    }
  }

  const showEmpty = searchTerm.length >= 2 && !loading && results.length === 0;

  return (
    <div className="page">
      <main className="card">
        <header className="header">
          <h1>PDF Word Search</h1>
          <p className="subtitle">Type at least 2 characters</p>
        </header>

        <div className="controls">
          <input
            className="input"
            placeholder="Search PDF text..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button className="button" type="button" onClick={handleSetup}>
            Initialize Typesense
          </button>
        </div>

        {setupMessage ? <p className="note">{setupMessage}</p> : null}

        {loading ? <p className="note">Searching...</p> : null}
        {error ? <p className="error">{error}</p> : null}
        {showEmpty ? <p className="note">No results yet.</p> : null}

        <ul className="results">
          {results.map((hit) => (
            <li key={hit.id} className="result">
              <div className="result-head">
                <strong>{hit.title || "Untitled"}</strong>
                <span className="meta">Page: {hit.page}</span>
              </div>
              <p className="snippet">{hit.snippet}</p>
                <a
                className="link"
                href={`${hit.url}#page=${hit.page}`}
                target="_blank"
                rel="noreferrer"
                >
                Open PDF (Page {hit.page})
                </a>
            </li>
          ))}
        </ul>
      </main>

      <style jsx>{`
        .page {
          min-height: 100vh;
          background: #f4f4f7;
          display: flex;
          justify-content: center;
          padding: 48px 16px;
          font-family: "Segoe UI", Tahoma, Geneva, Verdana, sans-serif;
          color: #111827;
        }

        .card {
          width: 100%;
          max-width: 820px;
          background: #ffffff;
          border: 1px solid #e5e7eb;
          border-radius: 16px;
          padding: 32px;
          box-shadow: 0 20px 40px rgba(15, 23, 42, 0.08);
        }

        .header h1 {
          margin: 0;
          font-size: 32px;
          letter-spacing: -0.02em;
        }

        .subtitle {
          margin: 6px 0 0;
          color: #6b7280;
        }

        .controls {
          display: flex;
          flex-wrap: wrap;
          gap: 12px;
          margin: 24px 0 12px;
        }

        .input {
          flex: 1 1 320px;
          padding: 12px 14px;
          border-radius: 10px;
          border: 1px solid #cbd5f5;
          font-size: 16px;
        }

        .button {
          border: none;
          border-radius: 10px;
          padding: 12px 16px;
          background: #111827;
          color: #ffffff;
          font-size: 14px;
          cursor: pointer;
        }

        .button:hover {
          background: #1f2937;
        }

        .note {
          color: #6b7280;
          margin: 8px 0;
        }

        .error {
          color: #dc2626;
          margin: 8px 0;
        }

        .results {
          list-style: none;
          padding: 0;
          margin: 24px 0 0;
          display: grid;
          gap: 16px;
        }

        .result {
          border: 1px solid #e5e7eb;
          border-radius: 12px;
          padding: 16px;
          background: #f8fafc;
        }

        .result-head {
          display: flex;
          justify-content: space-between;
          gap: 12px;
        }

        .meta {
          color: #6b7280;
          font-size: 14px;
        }

        .snippet {
          margin: 10px 0 0;
          color: #334155;
          font-size: 14px;
          line-height: 1.5;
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
