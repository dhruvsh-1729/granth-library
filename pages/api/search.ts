import type { NextApiRequest, NextApiResponse } from "next";

import { typesense } from "@/lib/typesense";
import {
  ensurePdfPagesCollection,
  PDF_PAGES_COLLECTION,
} from "@/lib/typesenseCollections";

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

function getQueryParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<SearchResponse>
) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ hits: [], error: "Method not allowed" });
  }

  const rawQuery = getQueryParam(req.query.q) ?? "";
  const q = rawQuery.trim();

  if (q.length < 2) {
    return res.status(200).json({ hits: [] });
  }

  const rawPage = Number(getQueryParam(req.query.page) ?? 1);
  const rawPerPage = Number(getQueryParam(req.query.perPage) ?? 10);

  const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 1;
  const perPageUncapped =
    Number.isFinite(rawPerPage) && rawPerPage > 0 ? Math.floor(rawPerPage) : 10;
  const perPage = Math.min(perPageUncapped, 50);

  try {
    await ensurePdfPagesCollection();

    const searchResult = await typesense
      .collections(PDF_PAGES_COLLECTION)
      .documents()
      .search({
        q,
        query_by: "text,title",
        query_by_weights: "4,10",
        per_page: perPage,
        page,
        num_typos: 2,
        highlight_full_fields: "text",
        snippet_threshold: 30,
        exhaustive_search: true,
      });

    const hits: SearchHit[] = (searchResult.hits ?? []).map((hit: any) => {
      const document = hit.document ?? {};
      const highlights = hit.highlights ?? [];
      const textHighlight = highlights.find(
        (highlight: any) => highlight.field === "text"
      );
      const snippets = Array.isArray(textHighlight?.snippets)
        ? textHighlight.snippets
        : [];

      const snippetFromHighlight = snippets.length
        ? snippets.join(" ... ")
        : "";
      const fallbackSnippet =
        typeof document.text === "string" ? document.text.slice(0, 180) : "";

      const snippet = snippetFromHighlight || fallbackSnippet;

      return {
        id: document.id ?? "",
        docId: document.docId ?? "",
        title: document.title ?? "",
        page: Number(document.page ?? 0),
        url: document.url ?? "",
        snippet,
        score: hit.text_match ?? hit.text_match_score,
      };
    });

    return res.status(200).json({ hits, page, perPage });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Search failed";
    return res.status(500).json({ hits: [], error: message });
  }
}
