# Practice the walkthrough

Start the app. Keep two tabs open. Read the code and answer each question in your own words before looking at the explanation. This is an AI-assisted project. Follow the evaluator’s authorship and disclosure rules.

## 1. What happens when I open the website?

In App.jsx the useMatch hook loads the current match, then up to 25 recent deliveries. Each delivery has a seq value and the score after that ball. React renders the latest score. The browser connects to /ws with the last sequence it has applied. HTTP handles actions and initial state. A WebSocket lets the server send updates without waiting for another request.

Try it in Chrome. Open DevTools, Network, WS and select the connection. Watch the Messages tab. Find a ball event, its seq and legalBalls. Explain why they can differ.

## 2. What happens if I miss three balls?

Suppose the browser has 80 and MongoDB has 83. hub.js creates a queue for that socket and captures 83 before any asynchronous database operation. The server reads 81–83 in ascending order. If 84 lands during that read, it waits in the queue. After 83 the writer sends the queue and switches to live delivery. The client skips duplicates and reconnects if a sequence is missing. The screen keeps a rolling window of 25 balls.

Try switching DevTools to Offline and reloading, then reconnecting. Check that the next WebSocket uses your last saved seq.

## 3. How does cricket scoring work?

Read advance in cricket.js. A wide adds one to the team and over total without consuming a legal delivery. Wickets consume a delivery in this simulator. For 13 legal deliveries, the display is 2.1. Calculate run rate as total times six divided by 13. Dividing by 2.1 gives a wrong answer because overs use cricket notation.

## 4. How do you stop a late prediction?

Open api.js and find ordered. A Promise chain serializes deliveries and predictions. Inside that queue, the API checks current.next against the request. The first delivery of the chosen over moves the prediction window, even on a wide. A unique compound MongoDB index prevents duplicate picks. With 8 actual runs, picking 6–10 earns 10 points. Either adjacent bucket earns 3. The leaderboard groups by user and sums settled points.

## 5. Can the model invent stats?

In ai.js the model selects an intent such as top. The server looks it up in a Map of answers derived from the stored score snapshot. It computes the highest batting score and includes tied leaders. Unknown intents get a refusal. The model could select the wrong intent. It cannot insert free text into the numerical answer. Commentary is a separate generation task with weaker safeguards.

## 6. How does auth work?

Signup stores a bcrypt hash and forces the fan role. Login checks the password and issues a signed JWT with the user ID. Protected endpoints verify the signature and expiry and fetch the current MongoDB role. A user changing their displayed role in the browser gains no permissions.

## 7. What breaks first at 100,000 fans?

Measure event-loop delay, sockets, memory, outgoing traffic and replay bursts. A 1 KB event times 100,000 connections is roughly 100 MB each delivery before overhead. A single Node process writes to every socket. Plan multiple WebSocket gateways, shared quotas, one elected simulator, durable ordered storage and a Redis notification channel. Gateways recover gaps from storage. Running this existing server twice would create competing timers.

## Exercise before an interview

Change the points for an adjacent prediction to 4, update the unit test, run npm test, then revert the change. Add one new grounded question, such as balls remaining, and write a test. Explain your changes without reading a script.
