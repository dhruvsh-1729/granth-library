import { z } from "zod";

const envSchema = z.object({
  MONGODB_URI: z.string().min(1),
  TYPESENSE_HOST: z.string().min(1),
  TYPESENSE_PORT: z.coerce.number().int().positive(),
  TYPESENSE_PROTOCOL: z.enum(["http", "https"]),
  TYPESENSE_API_KEY: z.string().min(1),
});

export type Env = z.infer<typeof envSchema>;

export const env = envSchema.parse({
  MONGODB_URI: process.env.MONGODB_URI,
  TYPESENSE_HOST: process.env.TYPESENSE_HOST,
  TYPESENSE_PORT: process.env.TYPESENSE_PORT,
  TYPESENSE_PROTOCOL: process.env.TYPESENSE_PROTOCOL,
  TYPESENSE_API_KEY: process.env.TYPESENSE_API_KEY,
});
