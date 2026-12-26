import WebSocket from "ws";
import assert from "node:assert/strict";
const origin = new URL(process.argv[2] || "http://127.0.0.1:8000");
async function get(path) {
  const response = await fetch(new URL(path, origin), {
    signal: AbortSignal.timeout(15000),
  });
  assert.ok(response.ok, "HTTP " + response.status);
  return response.json();
}
assert.equal((await get("/api/health")).status, "ok");
const start = (await get("/api/matches")).find((m) => m.id === "demo").current
  .seq;
function fan(cursor, count) {
  const url = new URL("/ws?matchId=demo&since=" + cursor, origin);
  url.protocol = origin.protocol === "https:" ? "wss:" : "ws:";
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const events = [];
    const timeout = setTimeout(() => {
      ws.terminate();
      reject(Error("Ball timeout"));
    }, 20000);
    ws.on("error", reject);
    ws.on("message", (raw) => {
      const m = JSON.parse(raw);
      if (m.type !== "ball") return;
      events.push({ seq: m.seq, received: Date.now(), ts: m.ts });
      if (events.length === count) {
        clearTimeout(timeout);
        ws.close();
        resolve(events);
      }
    });
  });
}
const groups = await Promise.all(
  Array.from({ length: 50 }, () => fan(start, 5)),
);
for (const list of groups)
  list.forEach((b, i) => assert.equal(b.seq, start + i + 1));
for (let i = 0; i < 5; i++) {
  const times = groups.map((list) => list[i].received);
  console.log(
    "Ball",
    start + i + 1,
    "arrival spread (ms)",
    Math.max(...times) - Math.min(...times),
    "maximum age (ms, needs synchronized clocks)",
    Math.max(...times) - groups[0][i].ts,
  );
}
const missed = await fan(start, 5);
assert.deepEqual(
  missed.map((b) => b.seq),
  (await get("/api/matches/demo/balls?since=" + start)).balls
    .slice(0, 5)
    .map((b) => b.seq),
);
console.log("50 ordered streams and reconnect replay verified.");
