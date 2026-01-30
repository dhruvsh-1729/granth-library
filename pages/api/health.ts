import type { NextApiRequest, NextApiResponse } from "next";

import { env } from "@/lib/env";
import { getDb } from "@/lib/mongo";

type HealthResponse = {
  mongo: "ok" | "fail";
  typesense: "ok" | "fail";
  mongoError?: string;
  typesenseError?: string;
};

export default async function handler(
  _req: NextApiRequest,
  res: NextApiResponse<HealthResponse>
) {
  const result: HealthResponse = {
    mongo: "fail",
    typesense: "fail",
  };

  try {
    const db = await getDb();
    await db.command({ ping: 1 });
    result.mongo = "ok";
  } catch (error) {
    result.mongo = "fail";
    result.mongoError =
      error instanceof Error ? error.message : "Mongo ping failed";
  }

  try {
    const response = await fetch(
      `${env.TYPESENSE_PROTOCOL}://${env.TYPESENSE_HOST}:${env.TYPESENSE_PORT}/health`,
      {
        headers: {
          "X-TYPESENSE-API-KEY": env.TYPESENSE_API_KEY,
        },
      }
    );

    if (response.ok) {
      result.typesense = "ok";
    } else {
      result.typesense = "fail";
      result.typesenseError = `Typesense responded with ${response.status}`;
    }
  } catch (error) {
    result.typesense = "fail";
    result.typesenseError =
      error instanceof Error ? error.message : "Typesense health failed";
  }

  res.status(200).json(result);
}
