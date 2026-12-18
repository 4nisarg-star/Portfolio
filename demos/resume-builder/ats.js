/* =========================================================================
   ats.js — deterministic, testable ATS keyword-coverage scorer.

   Purpose: replace the "trust whatever integer the model emitted" score with
   a reproducible algorithm computed in the browser from (JD text) x (resume
   text). Same inputs -> same score, every time. Unit-testable with no API key.

   The model's self-assessed score is kept as a SECONDARY signal (see
   blendScores) so the user still gets the model's qualitative read, but the
   headline number can never silently collapse to 0 because a JSON field was
   truncated.
   ========================================================================= */

/* ---- Skill / tool / method lexicon ----
   Canonical term -> list of surface forms (all lowercase) that count as a hit.
   Extend freely; unknown JD nouns still contribute via the generic-term pass. */
const ATS_LEXICON = {
  python: ["python", "pandas", "numpy"],
  r: ["\\br\\b", "tidyverse", "dplyr", "ggplot"],
  sql: ["sql", "postgres", "mysql", "bigquery", "snowflake"],
  excel: ["excel", "pivot table", "vlookup", "spreadsheet"],
  "power bi": ["power bi", "powerbi", "power-bi"],
  tableau: ["tableau"],
  visualization: ["visualization", "visualisation", "dashboard", "reporting"],
  statistics: ["statistics", "statistical", "regression", "econometric", "hypothesis testing", "2sls", "instrumental variable"],
  "machine learning": ["machine learning", "\\bml\\b", "predictive model", "gradient boosting", "lasso", "classification model"],
  "data analysis": ["data analysis", "data analytics", "analytics", "data-driven", "quantitative"],
  ai: ["\\bai\\b", "artificial intelligence", "genai", "generative ai", "llm", "large language model"],
  "prompt engineering": ["prompt engineering", "prompting"],
  rag: ["\\brag\\b", "retrieval-augmented", "retrieval augmented"],
  automation: ["automation", "automate", "workflow", "pipeline"],
  api: ["\\bapi\\b", "rest api", "integration"],
  javascript: ["javascript", "\\bjs\\b", "node", "react"],
  compliance: ["compliance", "regulatory", "regulation", "audit", "governance"],
  legal: ["legal", "litigation", "legal operations", "legal ops", "law firm", "counsel", "matter management"],
  "roberts rules": ["robert's rules", "roberts rules", "parliamentary procedure", "brown act"],
  privacy: ["privacy", "\\bpii\\b", "\\bcpni\\b", "data protection", "gdpr"],
  "risk analysis": ["risk analysis", "risk assessment", "risk management"],
  "stakeholder management": ["stakeholder", "cross-functional", "cross functional"],
  "project management": ["project management", "project manager", "program management"],
  "b2b sales": ["b2b", "sales", "business development", "pipeline", "prospecting", "cold outreach", "quota"],
  crm: ["crm", "hubspot", "salesforce"],
  communication: ["communication", "presentation", "present", "stakeholder communication", "written and verbal"],
  budgeting: ["budget", "budgeting", "financial planning", "forecasting", "fiscal"],
  finance: ["finance", "financial", "accounting", "form 990", "gaap"],
  reporting: ["reporting", "reports", "executive summary", "briefing"],
  research: ["research", "market research", "literature review"],
  leadership: ["leadership", "led a team", "managed a team", "supervised"],
};

/* ---- Generic English stopwords for the fallback keyword pass ---- */
const ATS_STOPWORDS = new Set(
  ("the a an and or but to of in for with by at on that which is are was were been have has had be as its it this their our we you your they them from not also across into will can our must should would could role position candidate company team work working ability strong excellent good years year experience preferred required qualifications responsibilities including etc using use used skills knowledge understanding plus nice familiar familiarity")
    .split(/\s+/)
);

/* Split a JD into (required) vs (preferred) blocks when headers are present.
   Falls back to treating the whole thing as one weighted block. */
function splitJdSections(jd) {
  const lower = jd.toLowerCase();
  const prefIdx = lower.search(/(preferred|nice[ -]to[ -]have|bonus|a plus|desired|pluses)/);
  if (prefIdx === -1) return { requiredText: jd, preferredText: "" };
  return { requiredText: jd.slice(0, prefIdx), preferredText: jd.slice(prefIdx) };
}

function termPresent(surfaceForms, haystack) {
  return surfaceForms.some((form) => {
    if (form.startsWith("\\b") || form.includes("\\b")) {
      try { return new RegExp(form, "i").test(haystack); } catch (_) { return haystack.includes(form); }
    }
    return haystack.includes(form);
  });
}

/* Extract the set of lexicon canonical terms that the JD explicitly asks for,
   tagged with a weight (required = 2, preferred = 1). Also pulls generic
   high-signal nouns the JD repeats, so niche JDs aren't blind-spotted.

   extractedKeywords (optional, Patch 0013) are terms the Haiku JD-parse call
   pulled out — purely additive: every existing call site (all of
   ats.test.js) omits this argument and gets byte-identical behavior to
   before. When provided, a keyword not already covered by the lexicon or the
   generic-noun pass adds one more scorable term, tier "extracted", weighted
   like "required" since the model flagged it as JD-relevant. */
function extractJdRequirements(jd, extractedKeywords) {
  const { requiredText, preferredText } = splitJdSections(jd);
  const reqLower = requiredText.toLowerCase();
  const prefLower = preferredText.toLowerCase();
  const terms = new Map(); // canonical -> { weight, label }

  for (const [canonical, forms] of Object.entries(ATS_LEXICON)) {
    const inReq = termPresent(forms, reqLower);
    const inPref = termPresent(forms, prefLower);
    if (inReq) terms.set(canonical, { weight: 2, tier: "required" });
    else if (inPref) terms.set(canonical, { weight: 1, tier: "preferred" });
  }

  // Generic-term fallback: nouns appearing 2+ times that aren't already covered.
  const freq = {};
  (jd.toLowerCase().match(/[a-z][a-z+#.\-]{2,}/g) || []).forEach((w) => {
    if (ATS_STOPWORDS.has(w)) return;
    freq[w] = (freq[w] || 0) + 1;
  });
  Object.entries(freq)
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .forEach(([w]) => {
      const alreadyCovered = [...terms.keys()].some((c) => ATS_LEXICON[c] && ATS_LEXICON[c].some((f) => f.replace(/\\b/g, "") === w));
      if (!alreadyCovered && !terms.has(w)) terms.set(w, { weight: 1, tier: "generic" });
    });

  (extractedKeywords || []).forEach((raw) => {
    const w = String(raw || "").trim().toLowerCase();
    if (!w || terms.has(w)) return;
    const coveredByLexicon = Object.values(ATS_LEXICON).some((forms) => forms.some((f) => f.replace(/\\b/g, "") === w));
    if (coveredByLexicon) return; // already scorable via the lexicon pass above; don't double-count
    terms.set(w, { weight: 2, tier: "extracted" });
  });

  return terms;
}

/* Flatten a tailored resume version (or raw text) into one lowercase haystack. */
function resumeToText(resume) {
  if (typeof resume === "string") return resume.toLowerCase();
  const parts = [];
  if (resume.summary) parts.push(resume.summary);
  (resume.sections || []).forEach((s) => {
    parts.push(s.heading || "");
    (s.entries || []).forEach((e) => {
      parts.push(e.title || "", e.subtitle || "");
      (e.bullets || []).forEach((b) => parts.push(b));
    });
  });
  if (resume.skills_block) parts.push(Object.values(resume.skills_block).join(" "));
  if (resume.certifications) parts.push(resume.certifications);
  return parts.join(" \n ").toLowerCase();
}

/* Core scorer. Returns a 0-10 integer plus full breakdown for transparency.
   NEVER returns 0 unless the JD had scorable terms and the resume matched none.
   extractedKeywords is optional (Patch 0013) — see extractJdRequirements. */
function computeAtsScore(jd, resume, extractedKeywords) {
  const requirements = extractJdRequirements(jd, extractedKeywords);
  const resumeText = resumeToText(resume);

  if (requirements.size === 0) {
    // JD too thin to score deterministically; signal "unavailable", not 0.
    return { score10: null, score100: null, matched: [], missing: [], scorable: false };
  }

  let earned = 0, possible = 0;
  const matched = [], missing = [];
  for (const [canonical, meta] of requirements) {
    possible += meta.weight;
    const forms = ATS_LEXICON[canonical] || [canonical];
    if (termPresent(forms, resumeText)) {
      earned += meta.weight;
      matched.push({ term: canonical, tier: meta.tier });
    } else {
      missing.push({ term: canonical, tier: meta.tier });
    }
  }

  const score100 = Math.round((earned / possible) * 100);
  // Map to 1-10 when there's any coverage; reserve 0 for true zero overlap.
  let score10;
  if (score100 === 0) score10 = 0;
  else score10 = Math.min(10, Math.max(1, Math.round(score100 / 10)));

  // Surface required/extracted-tier gaps first in suggestions (both weight 2 -
  // "extracted" is the model explicitly flagging a term as JD-relevant).
  const isHighPriority = (t) => t === "required" || t === "extracted";
  missing.sort((a, b) => isHighPriority(b.tier) - isHighPriority(a.tier));

  return { score10, score100, matched, missing, scorable: true };
}

/* Reconcile the deterministic score with the model's self-assessed 1-10.
   - deterministic is the spine (reproducible, truncation-proof)
   - model score nudges +/-1 at most, and only when it is a valid 1-10 integer
   This keeps the model's qualitative judgment without letting a dropped field
   zero out the headline. */
function coerceModelScore(raw) {
  if (raw == null) return null;
  if (typeof raw === "number" && Number.isFinite(raw)) return clamp10(raw);
  const m = String(raw).match(/\d+(\.\d+)?/);
  return m ? clamp10(parseFloat(m[0])) : null;
}
function clamp10(n) { return Math.min(10, Math.max(0, Math.round(n))); }

function blendScores(deterministic, modelRaw) {
  const model = coerceModelScore(modelRaw);
  if (deterministic == null) return model; // JD unscorable -> defer to model
  if (model == null) return deterministic;  // model dropped/garbled -> deterministic wins (THE 0/10 FIX)
  const delta = Math.max(-1, Math.min(1, model - deterministic));
  return clamp10(deterministic + delta);
}

/* ---- Un-blended required/preferred/generic breakdown (compatibility gate) ----
   computeAtsScore already tags every matched/missing term with a tier, but
   attachAtsScore (app.js) blends it all into one headline number for the
   post-tailor ATS block. The compatibility gate wants the pre-blend view:
   coverage % per tier, granular (one decimal), not a single lump number.
   "extracted" (Patch 0013's JD-parse keywords) is grouped with "required" —
   both are weight-2, JD-flagged-as-relevant tiers. */
function breakdownByTier(det) {
  const group = (tiers) => {
    const matched = det.matched.filter((m) => tiers.includes(m.tier)).length;
    const missing = det.missing.filter((m) => tiers.includes(m.tier)).length;
    const total = matched + missing;
    return { matched, total, pct: total ? Math.round((matched / total) * 1000) / 10 : null };
  };
  return {
    required: group(["required", "extracted"]),
    preferred: group(["preferred"]),
    generic: group(["generic"]),
  };
}

/* ---- Locked skills/certs overlap (compatibility gate) ----
   Deterministic, client-side, no API call: of the Master Profile's
   verbatim-locked skill/cert lines (see api.js's extractLockedSections —
   these can never be embellished by the model), what fraction are actually
   referenced by this JD's text? Reports per-line so the UI can show which
   specific locked lines matched, not just an aggregate percentage. */
function tokenizeForOverlap(line) {
  return (String(line || "").toLowerCase().match(/[a-z][a-z0-9+#.\-]{2,}/g) || []).filter(
    (w) => !ATS_STOPWORDS.has(w)
  );
}
function computeLockedOverlap(jdText, lockedLines) {
  const haystack = String(jdText || "").toLowerCase();
  const items = (lockedLines || []).map((line) => {
    const tokens = tokenizeForOverlap(line);
    const matched = tokens.length > 0 && tokens.some((t) => haystack.includes(t));
    return { line, matched };
  });
  const matchedCount = items.filter((i) => i.matched).length;
  const total = items.length;
  const pct = total ? Math.round((matchedCount / total) * 1000) / 10 : null;
  return { items, matchedCount, total, pct };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    ATS_LEXICON, extractJdRequirements, resumeToText,
    computeAtsScore, blendScores, coerceModelScore,
    breakdownByTier, computeLockedOverlap,
  };
}
