# Krikbuzz Live architecture

## Components

- App.jsx contains React views and useMatch. build.js uses esbuild to generate public/app.js. The service worker caches the shell and localStorage holds the latest 25 deliveries.
- server.js selects local MongoDB or a supplied URI and provides a private signing secret. api.js owns the timer, routes and persistence. hub.js streams to connected fans. cricket.js implements scoring. ai.js isolates provider calls.
- Only demo exists. All MongoDB collections belong to this match. Unique indexes cover email, seq and the combination of innings, over and fan ID.

## Contract

GET /api/health returns {"status":"ok"} after a database ping. POST /api/auth/signup accepts email, password and name. POST /api/auth/login accepts email and password. Both return token and user. Supply the Authorization header with Bearer followed by the JWT for fan writes and simulation. GET /api/matches returns an array. The demo item's current.next contains the exact innings and over to submit.

| Method | Path under /api/matches/demo | Contract |
|---|---|---|
| GET | /balls?since=42 | All later deliveries in a balls array |
| POST | /predictions | {"innings":1,"over":2,"bucket":"6-10"} |
| GET | /leaderboard | Top 100 in leaderboard |
| GET | /chat | Recent 50 in chat |
| POST | /chat | {"text":"Excellent over!"} |
| POST | /ask | {"question":"Who is the top scorer?"} returns answer |
| POST | /simulate | Admin generates one immediate delivery |

WebSocket /ws?matchId=demo&since=42 sends ball, commentary, chat and leaderboard events. Only ball advances the cursor. Delivery ts is milliseconds since the Unix epoch.

## Consistency and recovery

Every 2.4 seconds the single simulator advances the latest snapshot. A successful MongoDB insert precedes broadcast. A socket registers its pending queue and reads a high-water mark synchronously. One ordered cursor replays the exclusive lower bound through that mark. New events wait in the queue. After replay the hub drains the queue synchronously and starts direct sends. Slow sockets are disconnected above 512 pending events or 4 MB of buffered writes and can resume from their own last applied sequence. Heartbeats detect dead connections.

The client applies ordered snapshots, ignores duplicates and reconnects on gaps. The first load uses a small tail. Return visits recover missed deliveries. History remains in MongoDB. On restart the timer resumes from the latest stored ball. There is no simulation during downtime.

One-based overs identify predictions. First delivery locks the over, including a wide. A serialized Promise chain orders picks and deliveries across database awaits. The unique MongoDB index independently prevents two picks. Settlement awards 10 for a matching bucket, 3 for an adjacent bucket and zero otherwise. The closing ball is stored first. An idempotent update settles missing points before the next ball. Restart repeats settlement when the last stored delivery closed an over. The leaderboard sums points across innings. Short final overs count actual runs, and picks for skipped overs remain unscored.

Odd innings bat first. Even innings chase the previous score plus one. Innings IDs grow monotonically. Each ends at ten wickets, 120 legal deliveries or a successful chase. This simplified simulation covers wides, bowled dismissals and ordinary batting runs. It omits no-balls, byes and rain rules.

## AI, security and limits

A factual line ships with each event. Provider commentary runs asynchronously from delivery fields only. A short line that passes numeric checks is stored and broadcast separately. Free-form text can still contain qualitative mistakes. Timeout leaves the original template. Q&A uses only server-computed answers selected through a fixed intent map. A wrong classification can select an irrelevant fact. Unknown labels get a refusal. Chat checks a rolling five attempts per ten seconds per account and filters keywords. Configured moderation requires an explicit SAFE decision. Abuse or provider failure returns 422. Excess attempts return 429.

Bcrypt hashes passwords. JWTs expire in seven days. Protected requests reload the account role from MongoDB. Browser logout deletes the local token. Production hardening should add revocation, email verification, stricter gateway quotas, secret rotation, backup and monitoring. Local storage makes tokens vulnerable to script injection. Use TLS. Rate limits are in-process and reset at restart.

This is a single-server design. At 100,000 fans, outgoing traffic, per-socket memory, slow consumers and large simultaneous replay reads can dominate latency. Scaling requires one elected writer, shared rate limits, gateway instances, a durable outbox and Redis pub/sub with sequence gap recovery from MongoDB. Redis, push notifications and generated innings summaries are outside this version.
