import express from "express";
import { createServer } from "node:http";
import { once } from "node:events";
import { ObjectId } from "mongodb";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { rateLimit } from "express-rate-limit";
import { advance, points, buckets } from "./cricket.js";
import { answer, allowed, commentary } from "./ai.js";
import { hub, cursor } from "./hub.js";

export async function start(db, secret, { port = 8000, interval = 2400 } = {}) {
  const app = express(),
    server = createServer(app);
  const balls = db.collection("balls"),
    picks = db.collection("predictions"),
    users = db.collection("users"),
    chat = db.collection("chat");
  await Promise.all([
    balls.createIndex({ seq: 1 }, { unique: true }),
    users.createIndex({ email: 1 }, { unique: true }),
    picks.createIndex({ innings: 1, over: 1, uid: 1 }, { unique: true }),
  ]);
  let state = await balls.findOne(
    {},
    { sort: { seq: -1 }, projection: { _id: 0 } },
  );
  const live = hub(server, balls, () => state);
  const emit = live.broadcast;
  const board = () =>
    picks
      .aggregate([
        { $match: { points: { $exists: true } } },
        {
          $group: {
            _id: "$uid",
            name: { $first: "$name" },
            points: { $sum: "$points" },
          },
        },
        { $sort: { points: -1, _id: 1 } },
        { $limit: 100 },
      ])
      .toArray();
  // Both picking and bowling use one queue. MongoDB calls yield to the event loop.
  let tail = Promise.resolve();
  function ordered(fn) {
    const task = tail.then(fn);
    tail = task.catch(() => {});
    return task;
  }
  async function settle(s) {
    await picks.updateMany(
      { innings: s.innings, over: s.over, points: { $exists: false } },
      [
        {
          $set: {
            points: {
              $switch: {
                branches: buckets.map((bucket) => ({
                  case: { $eq: ["$bucket", bucket] },
                  then: points(bucket, s.overRuns),
                })),
                default: 0,
              },
            },
          },
        },
      ],
    );
    emit({ type: "leaderboard", leaderboard: await board() });
  }
  async function enrich(ball) {
    const text = await commentary(ball);
    if (!text) return;
    await balls.updateOne(
      { seq: ball.seq },
      { $set: { commentary: text, ai: true } },
    );
    Object.assign(ball, { commentary: text, ai: true });
    emit({ type: "commentary", seq: ball.seq, commentary: text });
  }
  let pendingSettlement = state?.settled ? state : null;
  async function finish() {
    if (!pendingSettlement) return;
    await settle(pendingSettlement);
    pendingSettlement = null;
  }
  function bowl(result) {
    return ordered(async () => {
      await finish();
      const ball = advance(state, result);
      await balls.insertOne({ ...ball });
      state = ball;
      emit(ball);
      if (process.env.LLM_KEY && process.env.LLM_COMMENTARY === "true")
        enrich(ball).catch(console.error);
      if (ball.settled) {
        pendingSettlement = ball;
        await finish();
      }
      return ball;
    });
  }
  if (!state) await bowl();
  else await finish();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "8kb" }));
  app.use(express.static("public", { maxAge: 0 }));
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.get("/api/health", async (req, res) => {
    await db.command({ ping: 1 });
    res.json({ status: "ok" });
  });
  app.get("/api/matches", (req, res) =>
    res.json([{ id: "demo", current: state, llm: !!process.env.LLM_KEY }]),
  );
  const limit = (limit) =>
    rateLimit({
      windowMs: 60000,
      limit,
      message: { error: "Try again in a minute." },
    });
  const fail = (res, status, error) => res.status(status).json({ error });
  app.use("/api/auth", limit(30));
  app.post(["/api/auth/signup", "/api/auth/login"], async (req, res) => {
    const { email: raw, password, name } = req.body || {};
    const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
    if (
      !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ||
      email.length > 254 ||
      typeof password !== "string" ||
      password.length < 8 ||
      Buffer.byteLength(password) > 72
    )
      return fail(res, 400, "Enter a valid email and password (8–72 bytes).");
    let account;
    if (req.path.endsWith("signup")) {
      if (typeof name !== "string" || !name.trim() || name.length > 32)
        return fail(res, 400, "Enter a name up to 32 characters.");
      account = {
        email,
        name: name.trim(),
        role: "fan",
        hash: await bcrypt.hash(password, 11),
      };
      await users.insertOne(account);
    } else {
      account = await users.findOne({ email });
      if (!account || !(await bcrypt.compare(password, account.hash)))
        return fail(res, 401, "Incorrect credentials.");
    }
    const user = {
      id: account._id.toString(),
      name: account.name,
      email,
      role: account.role,
    };
    res.json({
      user,
      token: jwt.sign({ sub: user.id }, secret, { expiresIn: "7d" }),
    });
  });
  async function auth(req, res, next) {
    let id;
    try {
      const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
      id = new ObjectId(
        jwt.verify(token, secret, { algorithms: ["HS256"] }).sub,
      );
    } catch {
      return fail(res, 401, "Please sign in.");
    }
    req.user = await users.findOne({ _id: id }, { projection: { hash: 0 } });
    if (!req.user) return fail(res, 401, "Account unavailable.");
    next();
  }
  const api = express.Router();
  app.use("/api/matches/demo", api);
  api.get("/balls", async (req, res) => {
    const since = cursor(req.query.since);
    if (since === null) return fail(res, 400, "Invalid cursor.");
    const stream = balls
      .find(
        { seq: { $gt: since, $lte: state.seq } },
        { projection: { _id: 0 } },
      )
      .sort({ seq: 1 });
    res.type("json").write('{"balls":[');
    let prefix = "";
    for await (const b of stream) {
      if (res.destroyed) return;
      if (!res.write(prefix + JSON.stringify(b)))
        await new Promise((resolve) => {
          function done() {
            res.off("drain", done);
            res.off("close", done);
            resolve();
          }
          res.once("drain", done);
          res.once("close", done);
        });
      prefix = ",";
    }
    res.end("]}");
  });
  api.post("/simulate", auth, async (req, res) => {
    if (req.user.role !== "admin") return fail(res, 403, "Admin only.");
    res.json(await bowl());
  });
  api.get("/leaderboard", async (req, res) =>
    res.json({ leaderboard: await board() }),
  );
  api.post("/predictions", auth, async (req, res) => {
    const { innings, over, bucket } = req.body || {};
    if (
      !Number.isInteger(innings) ||
      !Number.isInteger(over) ||
      !buckets.includes(bucket)
    )
      return fail(res, 400, "Invalid prediction.");
    await ordered(async () => {
      if (innings !== state.next.innings || over !== state.next.over)
        return fail(res, 409, "Over locked. Check the next over.");
      await picks.insertOne({
        uid: req.user._id,
        name: req.user.name,
        innings,
        over,
        bucket,
      });
      res.json({ accepted: true });
    });
  });
  api.get("/chat", async (req, res) =>
    res.json({
      chat: (await chat.find().sort({ _id: -1 }).limit(50).toArray()).reverse(),
    }),
  );
  const attempts = new Map();
  api.post("/chat", auth, async (req, res) => {
    const text = req.body?.text;
    if (typeof text !== "string" || !text.trim() || text.length > 280)
      return fail(res, 400, "Enter 1–280 characters.");
    const uid = String(req.user._id),
      now = Date.now();
    const recent = (attempts.get(uid) || []).filter((t) => t > now - 10000);
    if (recent.length >= 5)
      return fail(res, 429, "Five messages per ten seconds.");
    attempts.set(uid, [...recent, now]);
    if (!(await allowed(text.trim())))
      return fail(res, 422, "Message blocked or moderation unavailable.");
    const msg = {
      type: "chat",
      name: req.user.name,
      text: text.trim(),
      ts: now,
    };
    await chat.insertOne(msg);
    emit(msg);
    res.json(msg);
  });
  api.post("/ask", limit(30), async (req, res) => {
    const q = req.body?.question;
    if (typeof q !== "string" || !q.trim() || q.length > 250)
      return fail(res, 400, "Enter a short question.");
    res.json({ answer: await answer(q, state) });
  });
  app.use((req, res) => fail(res, 404, "Not found."));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.code === 11000)
      return fail(res, 409, "Already registered or predicted.");
    if (err.status === 400 || err.status === 413)
      return fail(res, err.status, "Invalid body.");
    console.error(err.message);
    fail(res, 500, "Server unavailable. Please retry.");
  });
  server.listen(port);
  await once(server, "listening");
  const timer =
    interval && setInterval(() => bowl().catch(console.error), interval);
  return {
    url: "http://127.0.0.1:" + server.address().port,
    bowl,
    current: () => state,
    async close() {
      clearInterval(timer);
      live.close();
      await new Promise((resolve) => server.close(resolve));
      await tail;
    },
  };
}
