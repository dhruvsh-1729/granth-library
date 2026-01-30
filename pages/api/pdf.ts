import type { NextApiRequest, NextApiResponse } from "next";

function isValidUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const url = Array.isArray(req.query.url) ? req.query.url[0] : req.query.url;
  if (!url || !isValidUrl(url)) {
    return res.status(400).json({ error: "Invalid url" });
  }

  try {
    const response = await fetch(url);
    if (!response.ok) {
      return res.status(502).json({ error: "Failed to fetch PDF" });
    }

    const contentType = response.headers.get("content-type") ?? "application/pdf";
    const buffer = Buffer.from(await response.arrayBuffer());

    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(buffer);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Proxy failed";
    return res.status(500).json({ error: message });
  }
}
