import { MongoClient, type Db } from "mongodb";

import { env } from "./env";

const uri = env.MONGODB_URI;

let clientPromise: Promise<MongoClient>;

declare global {
  // eslint-disable-next-line no-var
  var _mongoClientPromise: Promise<MongoClient> | undefined;
}

if (!global._mongoClientPromise) {
  const client = new MongoClient(uri);
  global._mongoClientPromise = client.connect();
}

clientPromise = global._mongoClientPromise;

function getDbName(connectionString: string): string {
  const url = new URL(connectionString);
  const dbName = url.pathname.replace(/^\//, "");
  if (!dbName) {
    throw new Error("MONGODB_URI must include a database name");
  }
  return dbName;
}

export async function getDb(): Promise<Db> {
  const client = await clientPromise;
  return client.db(getDbName(uri));
}
