import { createUploadthing, type FileRouter } from "uploadthing/next-legacy";

const f = createUploadthing();

export const uploadRouter = {
  pdfUploader: f({
    pdf: {
      maxFileSize: "32MB",
      maxFileCount: 10,
    },
  }).onUploadComplete(async () => {
    return {};
  }),
} satisfies FileRouter;

export type UploadRouter = typeof uploadRouter;
