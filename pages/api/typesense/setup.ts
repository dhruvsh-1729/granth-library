import type { NextApiRequest, NextApiResponse } from "next";

import { ensurePdfPagesCollection } from "@/lib/typesenseCollections";

type SetupResponse = {
  ok: boolean;
  created?: boolean;
  error?: string;
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<SetupResponse>
) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  try {
    const { created } = await ensurePdfPagesCollection();
    return res.status(200).json({ ok: true, created });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Setup failed";
    return res.status(500).json({ ok: false, error: message });
  }
}
