# Krikbuzz Live • MERN
#Live demo - https://krikbuzz-live-4y8h.onrender.com/

A simulated India vs Australia T20 match centre. React and plain CSS render the score, live commentary, fan chat, next-over predictions, leaderboard and grounded Q&A. Express and ws share one Node server. MongoDB stores users, deliveries, predictions and chat.

## Run on Windows

1. Extract the whole folder. Install [Node.js 24](https://nodejs.org/) if needed.
2. Double-click start-windows.cmd. Keep the terminal open. Allow internet access on the first run to fetch npm dependencies and MongoDB. The launcher uses the same commands shown below.
3. Wait for the Krikbuzz Live address. Open http://127.0.0.1:8000 in Chrome. Click Sign in and then Create account. Pick the next over before it starts.
4. Press Ctrl+C to stop. Open the launcher again to resume.

For VS Code, open the folder containing package.json, choose Terminal → New Terminal and run these commands.

    npm install
    npm start

If PowerShell blocks npm.ps1, use npm.cmd install and npm.cmd start. After editing App.jsx, run npm run build and refresh. Restart Node after backend edits. Run npm test for the isolated test suite. No Python, Atlas account or AI key is needed to run the local demo.

Local mode automatically launches a real MongoDB process through mongodb-memory-server-core and uses WiredTiger under data/. It saves a local signing key there too. Keep this folder private. If the binary download fails, supply MONGODB_URI for an existing MongoDB instance in .env. If port 8000 is occupied, set PORT=8001 and open the new address. Keep only one server running against a database.

## AI setup

Copy .env.example to .env. Add LLM_KEY privately. The sample targets a Groq chat completions endpoint. Set LLM_MODEL to a model available on your account. An OpenAI-compatible provider can be used by changing both LLM_URL and LLM_MODEL. Restart Node. Set LLM_COMMENTARY=true only if you want one AI request per delivery (about 25 per minute). Common questions use local rules first. HTTP 429 pauses provider calls for Retry-After or 60 seconds by default. Configured provider moderation blocks chat during outages. With commentary enabled, check that commentary gains an AI badge, try a paraphrased question and test moderation. Configuration alone does not verify a provider.

Without a key, local commentary templates, a question dictionary and a keyword filter keep the demo running. Full AI requires provider access. Only delivery facts, question text and chat text go to the provider. Use test data and monitor usage. Continuous commentary calls the model roughly 36,000 times per day. Set rate and spending limits in advance. Do not commit secrets.

## Test and inspect

- npm test creates an isolated MongoDB instance. It checks cricket rules, a mock model, auth, concurrent picks, chat limits, restart recovery, replay and 50 simultaneous WebSocket clients. Set CHROME_PATH to the Chrome executable before running tests to include the mobile and offline checks.
- node check-live.js http://127.0.0.1:8000 checks a running service with 50 read-only sockets. Use the deployed HTTPS origin to measure the public service. Check both the spread and the maximum age. Clock skew affects age.
- Use two tabs to see fan chat. Turn network access off after the first visit and reload for the cached score. Voice questions appear on compatible browsers and need microphone permission. Speech recognition may use a browser vendor service.

## Publish source and host

Use the extracted folder containing package.json. Create a new empty private repository on GitHub and run these commands in that folder after replacing YOUR_USERNAME. Keep your original history.bundle separately. This release starts a clean repository.

    git init -b main
    git add .
    git status --short
    git commit -m "Prepare Krikbuzz Live for deployment"
    git remote add origin https://github.com/YOUR_USERNAME/krikbuzz-live.git
    git push -u origin main

In Render, create a Blueprint from this repo using render.yaml. Review the plan before confirming. The free demo may sleep. For Atlas, create a database user limited to readWrite on krikbuzz. Set MONGODB_URI privately with the Atlas driver URI and restrict network access to the hosting service outbound IPs. The blueprint generates JWT_SECRET. Add an optional fresh LLM_KEY privately in the host dashboard after the database works.

For hosting, use an always-on Docker web service with TLS and WebSocket upgrades for /ws. Deploy exactly one replica. Set MONGODB_URI privately for MongoDB Atlas with access to the krikbuzz database, allow the service's outbound IP, and set JWT_SECRET to a random value of at least 32 characters. Generate it locally with the command below.

    node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"

Set the AI variables as host secrets. The Dockerfile builds React and runs Express. Use the host PORT or 8000. Set the health check to /api/health. Check /api/matches for an increasing seq. Run the public test above, verify AI responses and monitor uptime through 31 January 2027. Plan for about 1.5 million delivery records over 41 days plus indexes, chat and backups. Avoid a sleeping instance or a low storage quota.

Signup always creates a fan. To grant admin, independently verify the owner of a registered account and run the following in mongosh with your own verified email.

    use krikbuzz
    db.users.updateOne({email:"your-verified-address@example.org"},{$set:{role:"admin"}})

See ARCHITECTURE.md for the API and INTERVIEW.md for hands-on walkthrough exercises.
