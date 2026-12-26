import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

const base = "/api/matches/demo";
const buckets = ["0-5", "6-10", "11+"];
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
async function api(path, body) {
  const token = JSON.parse(localStorage.session || "null")?.token;
  const r = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  const data = await r.json();
  if (!r.ok) {
    if (r.status === 401 && token) window.dispatchEvent(new Event("expired"));
    throw Error(data.error || "Please retry.");
  }
  return data;
}
function useMatch() {
  const [balls, setBalls] = useState(() =>
    JSON.parse(localStorage.recent || "[]"),
  );
  const [live, setLive] = useState(false);
  const [chat, setChat] = useState([]);
  const [board, setBoard] = useState([]);
  const [mode, setMode] = useState("Current innings");
  const [error, setError] = useState("");
  useEffect(() => {
    if (balls.length) localStorage.recent = JSON.stringify(balls);
  }, [balls]);
  useEffect(() => {
    let closed = false,
      retry,
      socket,
      seq = balls.at(-1)?.seq || 0;
    function schedule() {
      if (closed) return;
      setLive(false);
      clearTimeout(retry);
      retry = setTimeout(connect, 2000);
    }
    function messages(list) {
      setChat((prev) =>
        Array.from(new Map([...prev, ...list].map((m) => [m._id, m])).values())
          .sort((a, b) => a._id.localeCompare(b._id))
          .slice(-50),
      );
    }
    async function connect() {
      try {
        const [match] = await api("/api/matches");
        setMode(
          match.llm
            ? "AI configured · Current innings"
            : "Local rules · Current innings",
        );
        // New visitors load a small window. Returning visitors replay from their exact cursor.
        if (!seq || seq > match.current.seq) {
          const { balls } = await api(
            base + "/balls?since=" + Math.max(0, match.current.seq - 25),
          );
          setBalls(balls);
          seq = balls.at(-1).seq;
        }
        if (closed) return;
        const ws = (socket = new WebSocket(
          (location.protocol === "https:" ? "wss://" : "ws://") +
            location.host +
            "/ws?matchId=demo&since=" +
            seq,
        ));
        ws.onopen = () => {
          setLive(true);
          setError("");
          api(base + "/chat")
            .then((d) => messages(d.chat))
            .catch(() => setError("Unable to load earlier messages."));
          api(base + "/leaderboard")
            .then((d) => setBoard(d.leaderboard))
            .catch(() => setError("Leaderboard unavailable."));
        };
        ws.onclose = schedule;
        ws.onmessage = (e) => {
          const m = JSON.parse(e.data);
          if (m.type === "ball") {
            if (m.seq <= seq) return;
            if (m.seq !== seq + 1) return ws.close();
            seq = m.seq;
            setBalls((prev) => [...prev.slice(-24), m]);
          } else if (m.type === "commentary") {
            setBalls((prev) =>
              prev.map((b) =>
                b.seq === m.seq
                  ? { ...b, ai: true, commentary: m.commentary }
                  : b,
              ),
            );
          } else if (m.type === "chat") messages([m]);
          else if (m.type === "leaderboard") setBoard(m.leaderboard);
        };
      } catch {
        schedule();
      }
    }
    const offline = () => {
      setLive(false);
      socket?.close();
      setError("Offline · Showing your last saved score.");
    };
    window.addEventListener("offline", offline);
    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      socket?.close();
      window.removeEventListener("offline", offline);
    };
  }, []);
  return { balls, live, chat, board, mode, error };
}
function Dot({ value }) {
  return <span className={"dot r" + value}>{value}</span>;
}
function Hero({ s }) {
  return (
    <section className="hero">
      <div className="meta">
        T20 · SIMULATION {s && " / INNINGS " + s.innings}
        {s?.ended ? " COMPLETE" : ""}
      </div>
      <div className="score">
        <strong>{s?.team === "Australia" ? "AUS" : "IND"}</strong>
        <b id="score">{s ? s.total + "/" + s.wickets : "–/–"}</b>
        <span>{s ? s.overs + " / 20 ov" : "Loading…"}</span>
      </div>
      <div id="stats" aria-live="polite">
        {s && (
          <>
            CRR {s.runRate.toFixed(2)} · {s.batter} {s.scores[s.batter]} ·{" "}
            {s.target ? "Target " + s.target : "Batting first"}
          </>
        )}
      </div>
      <div className="recent">
        <span>This over</span>
        <div id="recent">
          {s?.recent.map((v, i) => (
            <Dot key={i} value={v} />
          ))}
        </div>
      </div>
      <img src="/field.svg" alt="" />
    </section>
  );
}
function Account({ dialog, save }) {
  const [signup, toggle] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    try {
      save(
        await api(
          "/api/auth/" + (signup ? "signup" : "login"),
          Object.fromEntries(new FormData(form)),
        ),
      );
      form.reset();
      setError("");
      dialog.current.close();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog ref={dialog} aria-labelledby="authTitle">
      <form onSubmit={submit}>
        <h2 id="authTitle">{signup ? "Create account" : "Sign in"}</h2>
        {signup && (
          <input
            name="name"
            required
            placeholder="Name"
            maxLength={32}
            aria-label="Name"
          />
        )}
        <input
          name="email"
          type="email"
          required
          placeholder="Email"
          aria-label="Email"
        />
        <input
          name="password"
          type="password"
          required
          minLength={8}
          placeholder="Password (8+ characters)"
          aria-label="Password"
        />
        <p role="alert" id="error">
          {error}
        </p>
        <button disabled={busy}>{busy ? "Please wait…" : "Continue"}</button>
        <button
          type="button"
          onClick={() => {
            toggle(!signup);
            setError("");
          }}
        >
          {signup ? "Sign in" : "Create account"}
        </button>
        <button type="button" onClick={() => dialog.current.close()}>
          Cancel
        </button>
      </form>
    </dialog>
  );
}
function Pick({ next, session, login, live }) {
  const [note, setNote] = useState(""),
    [busy, setBusy] = useState(false);
  const id = [session?.user.id, next?.innings, next?.over].join("-");
  const selected = localStorage[id];
  async function pick(bucket) {
    if (!session) return login();
    setBusy(true);
    try {
      await api(base + "/predictions", { ...next, bucket });
      localStorage[id] = bucket;
      setNote("");
    } catch (e) {
      setNote(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="pick">
      <h2>Predict the over</h2>
      <p>
        {next
          ? "How many runs in over " + next.over + "? · Innings " + next.innings
          : "Waiting for the next ball…"}
      </p>
      <div id="choices">
        {buckets.map((v) => (
          <button
            key={v}
            disabled={!live || !!selected || busy}
            className={selected === v ? "chosen" : ""}
            onClick={() => pick(v)}
          >
            {v}
          </button>
        ))}
      </div>
      <small id="hint" role="status">
        {selected
          ? "Saved · " + selected + " runs"
          : note || "10 pts for exact · 3 pts for adjacent"}
      </small>
    </section>
  );
}
function Feed({ match, session, login }) {
  const [tab, setTab] = useState(0),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const ref = useRef();
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [match.chat, tab]);
  async function send(e) {
    e.preventDefault();
    if (!session) return login();
    const input = e.currentTarget.elements.text;
    setBusy(true);
    try {
      await api(base + "/chat", { text: input.value });
      input.value = "";
      setError("");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="feed">
      <nav aria-label="Match views">
        {["Ball by ball", "Fan chat", "Leaderboard"].map((v, i) => (
          <button
            key={v}
            aria-pressed={tab === i}
            className={tab === i ? "active" : ""}
            onClick={() => setTab(i)}
          >
            {v}
          </button>
        ))}
      </nav>
      {tab === 0 && (
        <div id="feed">
          {!match.balls.length && <p>Loading deliveries…</p>}
          {match.balls
            .slice()
            .reverse()
            .map((b) => (
              <div key={b.seq} className="row">
                <small>{b.overs}</small>
                <Dot value={b.result} />
                <p>{b.commentary}</p>
                {b.ai && <em>AI</em>}
                <small>
                  {b.total}/{b.wickets}
                </small>
              </div>
            ))}
        </div>
      )}
      {tab === 1 && (
        <div>
          <div ref={ref} id="messages">
            {!match.chat.length && <p>Start the conversation.</p>}
            {match.chat.map((m) => (
              <div className="row" key={m._id}>
                <b>{m.name}</b>
                <p>{m.text}</p>
              </div>
            ))}
          </div>
          <form id="say" onSubmit={send}>
            <input
              name="text"
              aria-label="Message"
              placeholder="Join the conversation"
              maxLength={280}
              required
            />
            <button disabled={busy || !match.live}>Send</button>
          </form>
          <p role="alert">{error}</p>
        </div>
      )}
      {tab === 2 && (
        <div>
          {!match.board.length && (
            <p>Scores appear after a predicted over ends.</p>
          )}
          {match.board.map((u, i) => (
            <div key={u._id} className="row">
              <small>#{i + 1}</small>
              {u.name}
              <strong>{u.points} pts</strong>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
function Ask({ mode }) {
  const [answer, setAnswer] = useState("");
  const request = useRef(0);
  async function ask(question) {
    const n = ++request.current;
    setAnswer("Checking the scorecard…");
    try {
      const data = await api(base + "/ask", { question });
      if (request.current === n) setAnswer(data.answer);
    } catch {
      if (request.current === n)
        setAnswer("Could not reach the match. Try again.");
    }
  }
  function voice() {
    const rec = new Speech();
    rec.lang = "en-IN";
    rec.onresult = (e) => ask(e.results[0][0].transcript);
    rec.onerror = () => setAnswer("Voice unavailable. Type your question.");
    setAnswer("Listening…");
    rec.start();
  }
  return (
    <section className="ask">
      <h2>✦ &nbsp;Ask the match</h2>
      <p>{mode}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(e.currentTarget.elements.q.value);
        }}
      >
        <input
          aria-label="Question"
          name="q"
          placeholder="Ask about this innings…"
          maxLength={250}
          required
        />
        {Speech && (
          <button type="button" onClick={voice}>
            Voice
          </button>
        )}
        <button aria-label="Ask">↑</button>
      </form>
      <div className="examples">
        {["Top scorer?", "Run rate?", "Last ball?"].map((q) => (
          <button key={q} onClick={() => ask(q)}>
            {q}
          </button>
        ))}
      </div>
      <p id="answer" role="status">
        {answer}
      </p>
    </section>
  );
}
function App() {
  const dialog = useRef();
  const [session, setSession] = useState(() =>
    JSON.parse(localStorage.session || "null"),
  );
  function save(value) {
    localStorage.session = JSON.stringify(value);
    setSession(value);
  }
  function login() {
    dialog.current.showModal();
  }
  useEffect(() => {
    function expired() {
      save(null);
      login();
    }
    window.addEventListener("expired", expired);
    return () => window.removeEventListener("expired", expired);
  }, []);
  const match = useMatch(),
    s = match.balls.at(-1);
  return (
    <>
      <header>
        <div>
          <img width="36" src="/icon.svg" alt="" />
          <strong>
            Krikbuzz <i>Live</i>
          </strong>
          <button id="account" onClick={() => (session ? save(null) : login())}>
            {session ? "Sign out" : "Sign in"}
          </button>
        </div>
      </header>
      <main>
        <div className="heading">
          <h1>India v Australia</h1>
          <span role="status" id="status" className={match.live ? "on" : ""}>
            {match.live
              ? "● LIVE"
              : !navigator.onLine
                ? "Offline · saved"
                : s
                  ? "Reconnecting…"
                  : "Connecting…"}
          </span>
        </div>
        {match.error && <p role="alert">{match.error}</p>}
        <Hero s={s} />
        <div className="grid">
          <Pick
            key={s?.next.innings + "-" + s?.next.over}
            next={s?.next}
            session={session}
            live={match.live}
            login={login}
          />
          <Feed match={match} session={session} login={login} />
          <Ask mode={match.mode} />
          <section className="bat">
            <h2>Batting</h2>
            {Object.entries(s?.scores || {}).map(([name, runs]) => (
              <div className="row" key={name}>
                {name}
                <strong>{runs}</strong>
              </div>
            ))}
          </section>
        </div>
      </main>
      <Account dialog={dialog} save={save} />
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
