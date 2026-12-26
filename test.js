import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { MongoClient } from "mongodb";
import WebSocket from "ws";
import { advance, points } from "./cricket.js";
import { start } from "./api.js";
import { answer, commentary, allowed } from "./ai.js";

delete process.env.LLM_KEY;
test("legal overs, extras, chase, wickets and score buckets", () => {
  let b = advance(null, "WD");
  assert.equal(b.legalBalls, 0);
  assert.equal(b.total, 1);
  for (let n = 0; n < 6; n++) b = advance(b, "1");
  assert.equal(b.runRate, 7);
  assert.equal(b.overs, "1.0");
  for (let i = 0; i < 10; i++) b = advance(b, "W");
  assert.equal(b.ended, true);
  b = advance(advance(b, "6"), "2");
  assert.equal(b.target, 8);
  assert.equal(b.ended, true);
  assert.equal(advance(b, "0").innings, 3);
  assert.deepEqual(
    [5, 6, 10, 11].map((r) => points("0-5", r)),
    [10, 3, 3, 0],
  );
});
test("provider adapter with local mock, refuses invented statistics", async (t) => {
  let reply = "top";
  const fake = createServer((req, res) => {
    req.resume();
    res.end(JSON.stringify({ choices: [{ message: { content: reply } }] }));
  });
  fake.listen(0, "127.0.0.1");
  await once(fake, "listening");
  process.env.LLM_URL = "http://127.0.0.1:" + fake.address().port;
  process.env.LLM_KEY = "mock";
  t.after(() => {
    delete process.env.LLM_KEY;
    fake.close();
  });
  const s = advance(null, "4");
  assert.match(await answer("Who leads?", s), /4 runs/);
  reply = "725 runs";
  assert.match(await answer("What temperature?", s), /can’t/);
  assert.equal(await commentary(s), "");
  reply = "Four!";
  assert.equal(await commentary(s), "Four!");
  reply = "BLOCK";
  assert.equal(await allowed("Example"), false);
});
test(
  "real MongoDB, HTTP contract, replay, 50 fans, persistence and browser",
  { timeout: 300000 },
  async (t) => {
    const mongo = await MongoMemoryServer.create({
      binary: { version: "7.0.24" },
      instance: {
        args: process.platform === "win32" ? [] : ["--nounixsocket"],
        launchTimeout: 90000,
      },
    });
    const client = await MongoClient.connect(mongo.getUri());
    const db = client.db("tests");
    let server;
    const setup = (interval) =>
      start(db, "this-is-only-a-temporary-test-secret", { port: 0, interval });
    t.after(async () => {
      await server?.close();
      await client.close();
      await mongo.stop();
    });
    server = await setup(0);
    const path = "/api/matches/demo";
    const get = async (url) => (await fetch(server.url + url)).json();
    let token = "";
    const post = (route, body = {}) =>
      fetch(server.url + (route.startsWith("/api/") ? route : path + route), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify(body),
      });
    assert.deepEqual(await get("/api/health"), { status: "ok" });
    assert.equal((await get("/api/matches"))[0].id, "demo");
    assert.equal((await post("/simulate")).status, 401);
    const user = {
      email: "fan@example.org",
      password: "longpassword",
      name: "Fan",
      role: "admin",
    };
    for (const action of ["signup", "login"]) {
      const data = await (await post("/api/auth/" + action, user)).json();
      assert.equal(data.user.role, "fan");
      token = data.token;
    }
    assert.equal((await post("/simulate")).status, 403);
    const pick = { ...server.current().next, bucket: "6-10" };
    const statuses = await Promise.all(
      [1, 2].map(async () => (await post("/predictions", pick)).status),
    );
    assert.deepEqual(statuses.sort(), [200, 409]);
    while (server.current().legalBalls < 6) await server.bowl("0");
    await server.bowl("WD");
    assert.equal((await post("/predictions", pick)).status, 409);
    for (let i = 0; i < 6; i++) await server.bowl("1");
    assert.equal((await get(path + "/leaderboard")).leaderboard[0].points, 10);
    assert.equal((await post("/chat", { text: "you idiot" })).status, 422);
    for (let i = 0; i < 5; i++)
      assert.equal(
        (await post("/chat", { text: "Nice" })).status,
        i === 4 ? 429 : 200,
      );
    assert.match(
      (
        await (
          await post("/ask", { question: "Who is the top scorer?" })
        ).json()
      ).answer,
      /Leading/,
    );
    assert.match(
      (await (await post("/ask", { question: "Who will win?" })).json()).answer,
      /can’t/,
    );
    await db
      .collection("users")
      .updateOne({ email: user.email }, { $set: { role: "admin" } });
    assert.equal((await post("/simulate")).status, 200);
    const cursor = server.current().seq;
    await server.close();
    server = await setup(2400);
    assert.equal(server.current().seq, cursor);
    assert.equal((await get(path + "/chat")).chat.length, 4);
    assert.equal((await get(path + "/leaderboard")).leaderboard[0].points, 10);
    function listen(since, count) {
      const socket = new WebSocket(
        server.url.replace("http:", "ws:") + "/ws?matchId=demo&since=" + since,
      );
      return new Promise((resolve, reject) => {
        const events = [];
        const timeout = setTimeout(() => {
          socket.terminate();
          reject(Error("Missing ball"));
        }, 14000);
        socket.on("error", reject);
        socket.on("message", (raw) => {
          const event = JSON.parse(raw);
          if (event.type !== "ball") return;
          events.push({ seq: event.seq, delay: Date.now() - event.ts });
          if (events.length === count) {
            clearTimeout(timeout);
            socket.close();
            resolve(events);
          }
        });
      });
    }
    const fans = await Promise.all(
      Array.from({ length: 50 }, () => listen(cursor, 3)),
    );
    for (const stream of fans)
      assert.deepEqual(
        stream.map((b) => b.seq),
        [cursor + 1, cursor + 2, cursor + 3],
      );
    const slowest = Math.max(...fans.flat().map((b) => b.delay));
    console.log("Slowest delivery to 50 local clients:", slowest, "ms");
    assert.ok(slowest < 1000);
    const replay = await listen(cursor, 4);
    const http = await get(path + "/balls?since=" + cursor);
    assert.deepEqual(
      replay.map((b) => b.seq),
      http.balls.slice(0, 4).map((b) => b.seq),
    );
    if (process.env.CHROME_PATH) {
      const { chromium } = await import("playwright-core");
      const browser = await chromium.launch({
        executablePath: process.env.CHROME_PATH,
        args: ["--no-sandbox"],
      });
      try {
        const page = await browser.newPage({
          viewport: { width: 360, height: 800 },
        });
        page.on("pageerror", console.error);
        page.setDefaultTimeout(15000);
        await page.goto(server.url);
        await page.waitForSelector("#status.on");
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= 360,
          ),
        );
        await page.click("#account");
        await page.getByText("Create account").click();
        await page.getByLabel("Name", { exact: true }).fill("Mobile");
        await page.getByLabel("Email").fill("mobile@example.org");
        await page.getByLabel("Password").fill("testtest");
        await page.getByText("Continue").click();
        await page.waitForSelector("dialog", { state: "hidden" });
        await page.click("#choices button");
        await page.waitForSelector(".chosen");
        await page.getByText("Fan chat").click();
        await page.getByLabel("Message").fill("Great game");
        await page.getByText("Send", { exact: true }).click();
        await page.getByText("Great game").waitFor();
        await page.click(".examples button");
        await page
          .getByText("Leading this innings", { exact: false })
          .waitFor();
        await page.evaluate(() =>
          navigator.serviceWorker.ready.then(() => true),
        );
        await page.context().setOffline(true);
        await page.reload();
        await page.getByText("Offline · saved").waitFor();
        assert.match(await page.innerText("#score"), /\d+\/\d+/);
        console.log("Mobile and offline checks passed");
      } finally {
        await browser.close();
      }
    }
  },
);

test("local answers, shared provider cooldown and recovery", async (t) => {
  const original = global.fetch;
  const clock = Date.now;
  let now = clock(),
    calls = 0;
  t.after(() => {
    Date.now = clock;
    global.fetch = original;
    delete process.env.LLM_KEY;
  });
  Date.now = () => now;
  process.env.LLM_KEY = "mock";
  global.fetch = async () =>
    ++calls === 1
      ? new Response(null, { status: 429, headers: { "retry-after": "864" } })
      : Response.json({ choices: [{ message: { content: "score" } }] });
  const state = advance(null, "4");
  assert.match(await answer("Score kitna hai?", state), /4\/0/);
  assert.equal(calls, 0);
  assert.match(await answer("Team total?", state), /can’t/);
  now += 863000;
  assert.match(await answer("Top scorer?", state), /4 runs/);
  assert.equal(await commentary(state), "");
  assert.equal(await allowed("hello"), false);
  assert.equal(calls, 1);
  now += 1000;
  assert.match(await answer("Team total?", state), /4\/0/);
  assert.equal(calls, 2);
});
