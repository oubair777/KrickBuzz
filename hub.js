import { WebSocketServer, WebSocket } from "ws";
export function cursor(value) {
  const n = Number(value ?? 0);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

export function hub(server, balls, latest) {
  const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 1024 });
  function send(ws, data) {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > 4_000_000) return ws.terminate();
    ws.send(data);
  }
  function broadcast(event) {
    const data = JSON.stringify(event);
    for (const ws of wss.clients) {
      if (ws.pending) {
        if (ws.pending.length >= 512) ws.terminate();
        else ws.pending.push(data);
      } else send(ws, data);
    }
  }
  wss.on("connection", async (ws, req) => {
    ws.on("error", () => ws.terminate());
    const query = new URL(req.url, "http://localhost").searchParams;
    const start = cursor(query.get("since"));
    if (query.get("matchId") !== "demo" || start === null)
      return ws.close(1008, "Invalid match or cursor");
    // No await between registering the queue and capturing the committed sequence.
    ws.alive = true;
    ws.on("pong", () => (ws.alive = true));
    ws.pending = [];
    const end = latest().seq;
    try {
      const history = balls
        .find({ seq: { $gt: start, $lte: end } }, { projection: { _id: 0 } })
        .sort({ seq: 1 });
      for await (const ball of history) {
        if (ws.readyState !== WebSocket.OPEN) return;
        await new Promise((resolve, reject) =>
          ws.send(JSON.stringify(ball), (err) =>
            err ? reject(err) : resolve(),
          ),
        );
      }
      for (const data of ws.pending) send(ws, data);
      ws.pending = null;
    } catch {
      ws.terminate();
    }
  });
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping();
      }
    }
  }, 20000);
  return {
    broadcast,
    close() {
      clearInterval(heartbeat);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    },
  };
}
