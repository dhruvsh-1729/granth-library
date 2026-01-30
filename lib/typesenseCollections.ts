import type { CollectionCreateSchema } from "typesense/lib/Typesense/Collections";

import { typesense } from "./typesense";

export const PDF_PAGES_COLLECTION = "pdf_pages";

export const pdfPagesSchema: CollectionCreateSchema = {
  name: PDF_PAGES_COLLECTION,
  fields: [
    { name: "id", type: "string" },
    { name: "docId", type: "string", facet: true },
    { name: "title", type: "string" },
    { name: "page", type: "int32", facet: true },
    { name: "text", type: "string" },
    { name: "url", type: "string" },
    { name: "createdAt", type: "int64", facet: true },
  ],
  default_sorting_field: "createdAt",
};

export async function ensurePdfPagesCollection(): Promise<{ created: boolean }> {
  try {
    await typesense.collections(PDF_PAGES_COLLECTION).retrieve();
    return { created: false };
  } catch (error) {
    const err = error as { httpStatus?: number; name?: string; message?: string };
    const isNotFound =
      err.httpStatus === 404 ||
      err.name === "ObjectNotFound" ||
      (err.message ?? "").includes("Not Found");
    if (!isNotFound) {
      throw error;
    }

    await typesense.collections().create(pdfPagesSchema);
    return { created: true };
  }
}
