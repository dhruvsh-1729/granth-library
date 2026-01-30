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

function normalizeQuery(input: string) {
  return input.trim().replace(/\s+/g, " ");
}

function escapeRegex(input: string) {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildExactRegex(term: string) {
  const escaped = escapeRegex(term);
  const termPattern = escaped.replace(/\s+/g, "\\s+");
  return new RegExp(
    `(?:^|[^\\p{L}\\p{N}])(${termPattern})(?:$|[^\\p{L}\\p{N}])`,
    "iu"
  );
}

function makeSnippet(text: string, exactRegex: RegExp) {
  const match = exactRegex.exec(text);
  if (!match) {
    return text.slice(0, 180);
  }
  const term = match[1] ?? "";
  const termIndex = match.index + match[0].indexOf(term);
  const start = Math.max(0, termIndex - 80);
  const end = Math.min(text.length, termIndex + term.length + 80);
  return text.slice(start, end);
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
  const q = normalizeQuery(rawQuery);

  if (q.length < 2) {
    return res.status(200).json({ hits: [] });
  }

  const exactRegex = buildExactRegex(q);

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
        num_typos: 0,
        typo_tokens_threshold: 0,
        drop_tokens_threshold: 0,
        prefix: false,
        infix: "off,off",
        enable_synonyms: false,
        prioritize_exact_match: true,
        text_match_type: "max_weight",
        highlight_full_fields: "text",
        snippet_threshold: 30,
        exhaustive_search: true,
      });

    const hits: SearchHit[] = (searchResult.hits ?? [])
      .filter((hit: any) => {
        const document = hit.document ?? {};
        const textMatch =
          typeof document.text === "string" && exactRegex.test(document.text);
        const titleMatch =
          typeof document.title === "string" && exactRegex.test(document.title);
        return textMatch || titleMatch;
      })
      .map((hit: any) => {
        const document = hit.document ?? {};
        const snippet =
          typeof document.text === "string"
            ? makeSnippet(document.text, exactRegex)
            : "";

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

    const docOrder = new Map<string, number>();
    let order = 0;
    for (const hit of hits) {
      if (!docOrder.has(hit.docId)) {
        docOrder.set(hit.docId, order);
        order += 1;
      }
    }

    hits.sort((a, b) => {
      const orderA = docOrder.get(a.docId) ?? 0;
      const orderB = docOrder.get(b.docId) ?? 0;
      if (orderA !== orderB) return orderA - orderB;
      if (a.page !== b.page) return a.page - b.page;
      return a.id.localeCompare(b.id);
    });

    return res.status(200).json({ hits, page, perPage });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Search failed";
    return res.status(500).json({ hits: [], error: message });
  }
}
