# pdf-word-search

## Getting Started

```bash
cp .env.example .env.local
npm run docker:up
npm run dev
```

Open `http://localhost:3000`.

## Step 2: Initialize Typesense

Click "Initialize Typesense" on the homepage, or send a POST to `/api/typesense/setup`.

Search results will be empty until PDF pages are indexed into Typesense.

## Step 3: OCR Dependencies (Ubuntu)

```bash
sudo apt-get update
sudo apt-get install -y poppler-utils tesseract-ocr tesseract-ocr-guj
```

## Step 4: Upload + Worker

1) Set `UPLOADTHING_TOKEN` in `.env.local` (from your UploadThing dashboard).
2) Start the worker in a second terminal:

```bash
npm run worker
```

3) Visit `http://localhost:3000/pdfupload` and upload a Gujarati PDF.
4) Watch progress update; when done, search at `/`.

Search results open in a local PDF.js viewer with the matched term highlighted.

### Large PDF splitting

If a PDF exceeds `PDF_SPLIT_THRESHOLD_MB` (default 20MB), the worker splits it into
10-page chunks and prepends the original cover page to each chunk before uploading
them to UploadThing and queueing them for OCR. Adjust `PDF_SPLIT_THRESHOLD_MB` or
`PDF_SPLIT_PAGES` in `.env.local` if you need different behavior.
