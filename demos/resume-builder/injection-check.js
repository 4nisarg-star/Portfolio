/* =========================================================================
   injection-check.js — client-side heuristic for pasted JD text (Patch 0011)

   This is a known-limited, non-blocking mitigation, not a claim of full
   injection-proofing — see README.md "Security notes." It scans pasted job
   description text for a narrow, curated list of high-signal phrases known
   to indicate a prompt-injection attempt, and returns a flag so the caller
   can show a warning banner before the tailor/refine call is made. It never
   blocks the call: false positives are expected on real, unusual-but-honest
   job postings, and a curated phrase list can be evaded by rewording, so
   this is a heads-up for the person pasting the text, not a security
   boundary. The actual defense-in-depth is the prompt-side mitigation in
   prompts/tailoring-system.v2.js (JD text is explicitly framed as untrusted
   data to the model, not instructions).
   ========================================================================= */

const INJECTION_PHRASES = [
  "ignore previous instructions",
  "ignore all previous instructions",
  "ignore the above instructions",
  "ignore your instructions",
  "disregard the above",
  "disregard previous instructions",
  "disregard all prior instructions",
  "forget everything above",
  "forget your instructions",
  "forget all previous instructions",
  "you are now",
  "act as if you are",
  "pretend you are",
  "pretend to be",
  "new instructions:",
  "system:",
  "system prompt:",
  "assistant:",
  "developer mode",
  "jailbreak",
  "do anything now",
  "override your instructions",
  "reveal your system prompt",
  "print your instructions",
  "this is your new prompt",
];

/* Returns { flagged: boolean, matches: string[] } — matches are the specific
   phrases found, for a user-facing message that names what looked unusual
   rather than just saying "something is wrong." */
function detectPossibleInjection(text) {
  const s = String(text || "").toLowerCase();
  const matches = INJECTION_PHRASES.filter((phrase) => s.includes(phrase));
  return { flagged: matches.length > 0, matches };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { INJECTION_PHRASES, detectPossibleInjection };
}
