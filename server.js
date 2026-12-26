import "dotenv/config";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { MongoClient } from "mongodb";
import { start } from "./api.js";

let uri = process.env.MONGODB_URI,
  secret = process.env.JWT_SECRET,
  local;
if (process.env.NODE_ENV === "production" && (!uri || !secret))
  throw Error("Set MONGODB_URI and JWT_SECRET on the host.");
if (!uri || !secret) await mkdir("data", { recursive: true });
if (!uri) {
  console.log(
    "Starting local MongoDB. First start downloads MongoDB, please wait…",
  );
  const { MongoMemoryServer } = await import("mongodb-memory-server-core");
  local = await MongoMemoryServer.create({
    binary: { version: "7.0.24" },
    instance: {
      args: process.platform === "win32" ? [] : ["--nounixsocket"],
      launchTimeout: 90000,
      dbPath: process.cwd() + "/data",
      storageEngine: "wiredTiger",
    },
  });
  uri = local.getUri();
}
if (!secret) {
  try {
    secret = await readFile("data/session.key", "utf8");
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    secret = randomBytes(48).toString("hex");
    await writeFile("data/session.key", secret, { mode: 0o600, flag: "wx" });
  }
}
if (secret.length < 32)
  throw Error("JWT_SECRET must have at least 32 characters.");
const client = await MongoClient.connect(uri);
const app = await start(client.db("krikbuzz"), secret, {
  port: Number(process.env.PORT || 8000),
});
console.log("Krikbuzz Live:", app.url);
async function close() {
  await app.close();
  await client.close();
  await local?.stop({ doCleanup: false });
}
process.once("SIGINT", close);
process.once("SIGTERM", close);
