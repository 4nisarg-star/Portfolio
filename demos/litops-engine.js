// Scoring rules from the LitOps stress-test document, with two corrections (see NOTES.md).
const MILESTONES = { 'Intake form': 3, 'Identity verification': 5, 'Medical records': 45, 'Records review': 7, 'Evidence scoring': 2, 'Client sign-off': 4 };
const MEAN_DAYS = Object.values(MILESTONES).reduce((a, b) => a + b, 0) / Object.keys(MILESTONES).length;

function score(c) {
  const { size, remaining, daysLeft, totalDays, perDay, milestone } = c;
  if (remaining <= 0) return { flag: 'green', label: 'Complete', steps: ['No clients remaining.'] };
  if ((size < 20 && daysLeft < 45) || (size < 50 && daysLeft >= 45))
    return { flag: 'gray', label: 'Too small to score', steps: [`${size} clients is too few for a reliable rate. Analyst awareness only.`] };
  if (daysLeft <= 5)
    return { flag: 'red', label: 'Critical timeline', steps: [`${daysLeft} days left: no ratio is computed. ${remaining} clients remain. Manual review.`] };
  if (perDay <= 0)
    return { flag: 'red', label: 'Zero completions', steps: ['No completions in the window. Check for a data problem or a stalled vendor.'] };
  const lookback = Math.min(14, Math.floor(daysLeft / 2));
  const required = remaining / daysLeft;
  const weight = MILESTONES[milestone] / MEAN_DAYS;
  const adjRequired = required * weight;
  const pace = perDay / adjRequired * 100;
  const elapsed = Math.min(1, Math.max(0, 1 - daysLeft / totalDays));
  const urgency = 1 + elapsed ** 2;
  const adjusted = pace / urgency;
  const [flag, label] = adjusted >= 145 ? ['gray', 'Anomaly, check data'] : adjusted >= 85 ? ['green', 'On track']
    : adjusted >= 65 ? ['yellow', 'Watch'] : adjusted >= 50 ? ['orange', 'Investigate'] : ['red', 'Act now'];
  return { flag, label, adjusted, steps: [
    `Lookback window: ${lookback} business days`,
    `Required pace: ${remaining} remaining / ${daysLeft} days = ${required.toFixed(2)} per day`,
    `Milestone weight (${milestone}, ${MILESTONES[milestone]} days vs ${MEAN_DAYS} average): ${weight.toFixed(2)}x, so ${adjRequired.toFixed(2)} per day`,
    `Raw pace: ${perDay} actual / ${adjRequired.toFixed(2)} = ${pace.toFixed(0)}%`,
    `Urgency: ${(elapsed * 100).toFixed(0)}% of timeline used, ${urgency.toFixed(2)}x stricter`,
    `Adjusted score: ${adjusted.toFixed(0)}%`] };
}
if (typeof module !== 'undefined') module.exports = { score, MILESTONES, MEAN_DAYS };
