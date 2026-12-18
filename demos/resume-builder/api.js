/* =========================================================================
   api.js — all Claude API calls + date-aware pricing + cost logging
   ========================================================================= */

const MODELS = {
  TAILOR: "claude-sonnet-5",
  PROFILE_PARSE: "claude-haiku-4-5-20251001",
  REFRAME: "claude-haiku-4-5-20251001",
  JD_PARSE: "claude-haiku-4-5-20251001",
  GUTCHECK: "claude-haiku-4-5-20251001",
};
/* Accessor so external tooling (eval/run-eval.js, loaded via vm) can read a
   model id — top-level `const` objects aren't reachable outside this script's
   own scope in a vm sandbox, but functions are. */
function getModelId(key) {
  return MODELS[key];
}

const PRICING = {
  "claude-sonnet-5": {
    introductory: { input: 2.0, output: 10.0, until: "2026-08-31" },
    standard: { input: 3.0, output: 15.0 },
  },
  "claude-haiku-4-5-20251001": {
    standard: { input: 1.0, output: 5.0 },
  },
};

function getRateForModel(modelId, callDate) {
  const table = PRICING[modelId];
  if (!table) return { input: 3.0, output: 15.0, period: "standard" }; // safe fallback for unknown model
  if (table.introductory && new Date(callDate) <= new Date(table.introductory.until)) {
    return { ...table.introductory, period: "introductory" };
  }
  return { ...table.standard, period: "standard" };
}

function computeCost(modelId, inputTokens, outputTokens, callDate) {
  const rate = getRateForModel(modelId, callDate);
  const cost =
    (inputTokens / 1_000_000) * rate.input +
    (outputTokens / 1_000_000) * rate.output;
  return { cost_usd: Math.round(cost * 10000) / 10000, rate_period: rate.period };
}

/* ---- Session budget guard (Patch 0012) ----
   Soft, client-side, in-memory only — resets on page reload and is enforced
   before each call using the running total of calls already completed THIS
   session, not a prediction of the upcoming call's cost (which isn't known
   until the response returns). See README.md "Security notes" for what this
   does and doesn't protect against. */
const DEFAULT_SESSION_BUDGET_CAP_USD = 2.0;
let sessionSpendUSD = 0;

function getSessionBudgetCapUSD() {
  const stored = localStorage.getItem("demo_resume_budget_cap");
  const parsed = stored ? parseFloat(stored) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_SESSION_BUDGET_CAP_USD;
}
function setSessionBudgetCapUSD(usd) {
  localStorage.setItem("demo_resume_budget_cap", String(usd));
}
function getSessionSpendUSD() {
  return sessionSpendUSD;
}
function recordSessionSpend(usd) {
  sessionSpendUSD += usd || 0;
}

/* callClaude() lives in demo.js in this demo build. */

/* ---- JSON extraction (strip fences / preamble) + repair for truncated output ----
   safeParseJSON handles the three failure modes seen in console: unexpected '}',
   unterminated string, and unexpected EOF (truncation). All model JSON parsing
   (tailor, refine, page-fit recut, profile parse, reframe) routes through this. */
function safeParseJSON(text) {
  // Strip markdown fences
  let clean = text.replace(/```json\s*/gi, "").replace(/```\s*/gi, "").trim();

  // Strip any preamble before the first '{'
  const first = clean.indexOf("{");
  if (first > 0) clean = clean.slice(first);

  // Try a straight parse first
  try {
    return JSON.parse(clean);
  } catch (e) {}

  // Try trimming trailing chatter after the last '}' (e.g. "...} Hope this helps!")
  const last = clean.lastIndexOf("}");
  if (last >= 0 && last < clean.length - 1) {
    const trimmed = clean.slice(0, last + 1);
    try {
      return JSON.parse(trimmed);
    } catch (e) {
      clean = trimmed;
    }
  }

  // Attempt repair: close unclosed structures in the CORRECT nesting order
  // (handles truncated output). This only ever removes an incomplete trailing
  // token or appends closers; it never invents content.
  const repaired = repairTruncatedJson(clean);
  try {
    return JSON.parse(repaired);
  } catch (e) {}

  console.log("RAW API RESPONSE (parse failed):", text);
  throw new AppError("The AI response was malformed. Try again or simplify the instruction.");
}

/* Stack-based structural repair for truncated JSON.
   Walks the string tracking string/escape state and the open {/[ stack, trims
   any incomplete trailing token, then closes open structures in reverse order.
   Retries with progressive trailing trims if the first close is still invalid. */
function repairTruncatedJson(s) {
  const scan = (str) => {
    const stack = [];
    let inStr = false, esc = false;
    for (let i = 0; i < str.length; i++) {
      const c = str[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === "{" || c === "[") stack.push(c);
      else if (c === "}") { if (stack[stack.length - 1] === "{") stack.pop(); }
      else if (c === "]") { if (stack[stack.length - 1] === "[") stack.pop(); }
    }
    return { stack, inStr };
  };

  const closeUp = (str) => {
    const { stack, inStr } = scan(str);
    let out = str;
    if (inStr) out += '"';
    // Drop a trailing comma (with optional whitespace) before we add closers.
    out = out.replace(/,\s*$/, "");
    for (let i = stack.length - 1; i >= 0; i--) out += stack[i] === "{" ? "}" : "]";
    return out;
  };

  // First try: close as-is.
  let candidate = closeUp(s);
  try { JSON.parse(candidate); return candidate; } catch (e) {}

  // Progressive fallback: trim back to the last completed value boundary
  // (a closing quote, brace, bracket, or digit) and retry closing.
  let cut = s;
  for (let attempt = 0; attempt < 40 && cut.length > 1; attempt++) {
    const m = cut.match(/[\]}"\d](?=[^\]}"\d]*$)/);
    if (!m) break;
    cut = cut.slice(0, m.index + 1);
    candidate = closeUp(cut);
    try { JSON.parse(candidate); return candidate; } catch (e) {}
    cut = cut.slice(0, -1);
  }
  return candidate; // caller will throw if still invalid
}

/* kept for call-site compatibility; routes through the repair-capable parser */
function parseModelJson(text) {
  return safeParseJSON(text);
}

/* ---- Tailoring / refine system prompt (built from IndexedDB) ---- */
function serializeMasterProfile(entries) {
  const order = ["skills", "certifications", "project", "academic_lab", "experience", "leadership"];
  const labels = {
    skills: "TECHNICAL SKILLS",
    certifications: "CERTIFICATIONS",
    project: "PROJECTS",
    academic_lab: "ACADEMIC COURSEWORK",
    experience: "EXPERIENCE",
    leadership: "LEADERSHIP & GOVERNANCE",
  };
  const grouped = {};
  entries
    .filter((e) => e.category !== "identity" && e.category !== "education")
    .forEach((e) => {
      (grouped[e.category] = grouped[e.category] || []).push(e);
    });

  const entryBlock = (e) => {
    let block = "";
    if (e.title) block += `${e.title}\n`;
    if (e.subtitle) block += `${e.subtitle}\n`;
    (e.bullets || []).forEach((b) => (block += `• ${b}\n`));
    (e.warnings || []).forEach((w) => (block += `⚠ WARNING: ${w}\n`));
    return block.trim();
  };

  const out = [];
  const emitted = new Set();
  for (const cat of order) {
    if (!grouped[cat]) continue;
    out.push(`\n## ${labels[cat] || cat.toUpperCase()}`);
    for (const e of grouped[cat]) out.push(entryBlock(e));
    emitted.add(cat);
  }
  // No silent drops: any category not in the fixed order still reaches the model.
  for (const cat of Object.keys(grouped)) {
    if (emitted.has(cat)) continue;
    out.push(`\n## ${(labels[cat] || cat.toUpperCase())}`);
    for (const e of grouped[cat]) out.push(entryBlock(e));
  }
  return out.join("\n");
}

/* ---- Locked sections (skills + certifications render verbatim from the profile) ----
   The model never rewrites these. Skills always render in full; certifications
   render at the indices the model selects (verbatim), defaulting to all. */
function extractLockedSections(entries) {
  const skillLines = entries
    .filter((e) => e.category === "skills")
    .flatMap((e) => e.bullets || []);
  const certLines = entries
    .filter((e) => e.category === "certifications")
    .flatMap((e) => e.bullets || []);
  const skills_block = {};
  skillLines.forEach((line) => {
    const idx = line.indexOf(": ");
    if (idx > 0) skills_block[line.slice(0, idx)] = line.slice(idx + 2);
    else skills_block[line] = "";
  });
  return { skillLines, certLines, skills_block };
}

/* Apply locked skills/certs onto a model-produced resume JSON, enforcing the
   verbatim guard: certs_keep must be valid indices; anything else is ignored. */
function applyLockedSections(json, locked) {
  json.skills_block = locked.skills_block;
  let idxs = Array.isArray(json.certs_keep)
    ? [...new Set(json.certs_keep.filter((i) => Number.isInteger(i) && i >= 0 && i < locked.certLines.length))]
    : [];
  if (!idxs.length) idxs = locked.certLines.map((_, i) => i); // default: all, verbatim
  json.certifications = idxs.map((i) => locked.certLines[i]).join("   ");
  delete json.certs_keep;
  return json;
}

/* Prompt text lives in prompts/*.vN.js (loaded before this file — see index.html
   and prompts/CHANGELOG.md). The wrapper below is the single place that points
   at the currently-active version; bump it here when you cut a new version. */
function buildTailoringSystemPrompt(masterProfileEntries, customEntriesForThisJob) {
  return buildTailoringSystemPromptV2(masterProfileEntries, customEntriesForThisJob);
}

/* ---- Tailor call ----
   maxTokens override supports a one-shot retry at a higher ceiling if the first
   attempt truncates. Skills/certs no longer appear in model output, so the JSON
   is smaller and far less likely to truncate than in v2. */
function buildTailorUserMessage(jdText) {
  return buildTailorUserMessageV2(jdText);
}

async function apiTailor({ jdText, masterProfile, customEntries, maxTokens = 5000 }) {
  const system = buildTailoringSystemPrompt(masterProfile, customEntries);
  const locked = extractLockedSections(masterProfile);
  const userMsg = buildTailorUserMessage(jdText);
  const { text, usage, stop_reason } = await callClaude({
    model: MODELS.TAILOR,
    system,
    messages: [{ role: "user", content: userMsg }],
    maxTokens,
  });
  const json = applyLockedSections(parseModelJson(text), locked);
  return { json, usage, model: MODELS.TAILOR, stop_reason };
}

/* ---- Refine call ---- */
function buildRefineUserMessage(jdText, refJson, editInstruction) {
  return buildRefineUserMessageV2(jdText, refJson, editInstruction);
}

async function apiRefine({ jdText, currentVersion, editInstruction, masterProfile, customEntries, maxTokens = 5000 }) {
  const system = buildTailoringSystemPrompt(masterProfile, customEntries);
  const locked = extractLockedSections(masterProfile);
  // Strip locked/app-rendered fields from the reference copy so the model does
  // not try to echo or reword them.
  const ref = { ...currentVersion };
  delete ref.skills_block;
  delete ref.certifications;
  delete ref.resume_html;
  delete ref.ats_breakdown;
  const userMsg = buildRefineUserMessage(jdText, ref, editInstruction);
  const { text, usage, stop_reason } = await callClaude({
    model: MODELS.TAILOR,
    system,
    messages: [{ role: "user", content: userMsg }],
    maxTokens,
  });
  const json = applyLockedSections(parseModelJson(text), locked);
  return { json, usage, model: MODELS.TAILOR, stop_reason };
}

/* =========================================================================
   APPENDIX B: Smart Refine Layer — Haiku reframe step
   Interprets a raw, possibly ambiguous refine instruction into a precise,
   surgical brief before the Sonnet refine call ever runs. Cheap and fast:
   receives only structural metadata, never full master content or bullets.
   ========================================================================= */
function buildReframePrompt({ rawInstruction, roleType, atsScore, sectionHeadings, entryTitles }) {
  return {
    system: REFRAME_SYSTEM_PROMPT_V1,
    userMsg: buildReframeUserMessageV1({ rawInstruction, roleType, atsScore, sectionHeadings, entryTitles }),
  };
}

/* ---- Reframe call (Haiku) ---- */
async function apiReframe({ rawInstruction, roleType, atsScore, sectionHeadings, entryTitles }) {
  const { system, userMsg } = buildReframePrompt({
    rawInstruction,
    roleType,
    atsScore,
    sectionHeadings,
    entryTitles,
  });
  const { text, usage } = await callClaude({
    model: MODELS.REFRAME,
    system,
    messages: [{ role: "user", content: userMsg }],
    maxTokens: 600, // small structured JSON, metadata-only payload
  });
  return { json: safeParseJSON(text), usage, model: MODELS.REFRAME };
}

/* ---- JD parse call (Haiku, Patch 0013) ----
   Cheap structured pre-analysis of the JD, run before the Sonnet tailor call.
   Failures here must never block tailoring — callers catch and fall back to
   the raw JD text; see handleTailor in app.js. */
function buildJdParseSystemPrompt() {
  return JD_PARSE_SYSTEM_PROMPT_V1;
}
function buildJdParseUserMessage(jdText) {
  return buildJdParseUserMessageV1(jdText);
}
async function apiJdParse(jdText) {
  const { text, usage } = await callClaude({
    model: MODELS.JD_PARSE,
    system: buildJdParseSystemPrompt(),
    messages: [{ role: "user", content: buildJdParseUserMessage(jdText) }],
    maxTokens: 800,
  });
  return { json: safeParseJSON(text), usage, model: MODELS.JD_PARSE };
}

/* ---- Gut-check call (Haiku, compatibility gate) ----
   One short, cheap call: not a tailored resume, just a qualitative fit read
   plus a granular per-dimension score. Caller (app.js) decides when to fire
   it (on demand / debounced) so this never runs on every keystroke. */
function buildGutcheckSystemPrompt() {
  return GUTCHECK_SYSTEM_PROMPT_V1;
}
function buildGutcheckUserMessage(jdText, masterProfileSummary) {
  return buildGutcheckUserMessageV1(jdText, masterProfileSummary);
}
async function apiGutcheck({ jdText, masterProfile }) {
  const summary = serializeMasterProfile(masterProfile);
  const system = buildGutcheckSystemPrompt();
  const userMsg = buildGutcheckUserMessage(jdText, summary);
  const { text, usage } = await callClaude({
    model: MODELS.GUTCHECK,
    system,
    messages: [{ role: "user", content: userMsg }],
    maxTokens: 500,
  });
  return { json: safeParseJSON(text), usage, model: MODELS.GUTCHECK };
}

/* ---- Page-fit recut call ---- */
function buildPageFitUserMessage(jdText, refJson, wordsToCut) {
  return buildPageFitUserMessageV2(jdText, refJson, wordsToCut);
}

async function apiPageFitRecut({ jdText, currentVersion, wordsToCut, masterProfile, customEntries }) {
  const system = buildTailoringSystemPrompt(masterProfile, customEntries);
  const locked = extractLockedSections(masterProfile);
  const ref = { ...currentVersion };
  delete ref.skills_block;
  delete ref.certifications;
  delete ref.resume_html;
  delete ref.ats_breakdown;
  const userMsg = buildPageFitUserMessage(jdText, ref, wordsToCut);
  const { text, usage, stop_reason } = await callClaude({
    model: MODELS.TAILOR,
    system,
    messages: [{ role: "user", content: userMsg }],
    maxTokens: 5000,
  });
  const json = applyLockedSections(parseModelJson(text), locked);
  return { json, usage, model: MODELS.TAILOR, stop_reason };
}

/* ---- Profile parse call (Haiku) ---- */
function buildProfileParseSystemPrompt() {
  return PROFILE_PARSE_SYSTEM_PROMPT_V1;
}
function buildProfileParseUserMessage(rawText) {
  return buildProfileParseUserMessageV1(rawText);
}

async function apiProfileParse(rawText) {
  const system = buildProfileParseSystemPrompt();
  const { text, usage } = await callClaude({
    model: MODELS.PROFILE_PARSE,
    system,
    messages: [{ role: "user", content: buildProfileParseUserMessage(rawText) }],
    maxTokens: 1500,
  });
  return { json: parseModelJson(text), usage, model: MODELS.PROFILE_PARSE };
}

/* ---- Custom AppError so app.js can distinguish user-facing messages ---- */
class AppError extends Error {
  constructor(msg) {
    super(msg);
    this.name = "AppError";
    this.userFacing = true;
  }
}
