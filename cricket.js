const squads = [
  "Arjun Dev|Ravi Shah|Kabir Rao|Om Das|Raj Ali|Aman Roy|Jay Sen|Sam Lal|Neil Kumar|Yash Gill|Dev Pal",
  "Max Reed|Leo Green|Ben West|Tom Lane|Joe Woods|Jack Fox|Sam Lee|Will Cook|Nick Hall|Dan Page|Alex Day",
].map((team) => team.split("|"));
export const buckets = ["0-5", "6-10", "11+"];
export function points(bucket, runs) {
  const correct = runs <= 5 ? 0 : runs <= 10 ? 1 : 2;
  return [10, 3, 0][Math.abs(correct - buckets.indexOf(bucket))];
}
function simulate() {
  const outcomes = ["0", "1", "2", "3", "4", "6", "W", "WD"];
  const thresholds = [30, 63, 73, 74, 88, 93, 98, 100];
  const r = Math.random() * 100;
  return outcomes[thresholds.findIndex((t) => r < t)];
}
// Each event contains the post-delivery score and enough state to resume after a restart.
export function advance(prev, result = simulate()) {
  let s = prev;
  if (!s || s.ended) {
    const innings = (s?.innings || 0) + 1;
    s = {
      seq: s?.seq || 0,
      innings,
      team: innings % 2 ? "India" : "Australia",
      target: innings % 2 ? null : s.total + 1,
      total: 0,
      wickets: 0,
      legalBalls: 0,
      scores: {},
      strike: 0,
      other: 1,
      over: 0,
    };
  }
  const legal = result !== "WD",
    wicket = result === "W";
  const runs = wicket ? 0 : legal ? Number(result) : 1;
  const over = Math.floor(s.legalBalls / 6) + 1;
  const legalBalls = s.legalBalls + Number(legal);
  const total = s.total + runs,
    wickets = s.wickets + Number(wicket);
  const batter = squads[(s.innings - 1) % 2][s.strike];
  const scores = {
    ...s.scores,
    [batter]: (s.scores[batter] || 0) + (legal ? runs : 0),
  };
  const ended =
    wickets === 10 ||
    legalBalls === 120 ||
    (s.target !== null && total >= s.target);
  const settled = ended || (legal && legalBalls % 6 === 0);
  let strike = wicket ? wickets + 1 : s.strike,
    other = s.other;
  if (legal && runs % 2) [strike, other] = [other, strike];
  if (legal && legalBalls % 6 === 0) [strike, other] = [other, strike];
  const next =
    ended || over === 20
      ? { innings: s.innings + 1, over: 1 }
      : { innings: s.innings, over: over + 1 };
  const commentary = wicket
    ? batter + " is bowled!"
    : !legal
      ? "Wide, one extra."
      : runs === 0
        ? "Dot ball for " + batter + "."
        : batter + " scores " + runs + (runs === 1 ? " run." : " runs.");
  return {
    type: "ball",
    matchId: "demo",
    seq: s.seq + 1,
    ts: Date.now(),
    innings: s.innings,
    team: s.team,
    target: s.target,
    over,
    overs: Math.floor(legalBalls / 6) + "." + (legalBalls % 6),
    legalBalls,
    runRate: legalBalls ? Number(((total * 6) / legalBalls).toFixed(2)) : 0,
    total,
    wickets,
    result,
    legal,
    runs,
    wicket,
    batter,
    scores,
    strike,
    other,
    ended,
    settled,
    next,
    overRuns: (s.over === over ? s.overRuns : 0) + runs,
    recent: [...(s.over === over ? s.recent : []), result],
    commentary,
    ai: false,
  };
}
