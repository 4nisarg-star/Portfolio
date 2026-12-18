/* =========================================================================
   demo.js — stands in for Claude. Loaded after api.js, before app.js.

   The real app builds its prompts exactly as before; callClaude() below
   answers them in the browser with simple keyword rules. No network calls.
   Token counts are estimated from the real prompt and reply lengths
   (about 4 characters per token) and priced with the app's own price table.
   ========================================================================= */

const DEMO_DELAY_MS = 1100;

function getApiKey() { return "demo-no-key-needed"; }
function setApiKey() {}

/* Remember which profile entries the app put into the current prompt. */
let demoContext = { master: [], custom: [] };
let demoKnownTitles = [];
const demoBuildSystem = buildTailoringSystemPrompt;
buildTailoringSystemPrompt = function (master, custom) {
  demoContext = { master, custom: custom || [] };
  return demoBuildSystem(master, custom);
};

async function callClaude({ model, system, messages }) {
  const cap = getSessionBudgetCapUSD();
  if (sessionSpendUSD >= cap) {
    throw new AppError(`You've reached your $${cap.toFixed(2)} session budget cap (simulated). Raise it in the API Spend drawer, or reload the page.`);
  }
  const user = messages[0].content;
  let step, reply, did;

  if (system === JD_PARSE_SYSTEM_PROMPT_V1) {
    step = "Read the job post";
    reply = demoParseJd(demoJdFrom(user));
    did = `Found ${reply.required_skills.length} required and ${reply.preferred_skills.length} preferred skills`;
  } else if (system === GUTCHECK_SYSTEM_PROMPT_V1) {
    step = "Fit check";
    reply = demoGutcheck(user);
    did = "Scored domain, seniority and tool match";
  } else if (system === REFRAME_SYSTEM_PROMPT_V1) {
    step = "Clarify your edit";
    demoKnownTitles = (await dbGetAll("master_profile"))
      .filter((e) => DEMO_SECTIONS.some((x) => x.cat === e.category))
      .map((e) => e.title);
    reply = demoReframe(user);
    did = "Turned your request into specific steps for you to approve";
  } else if (system === PROFILE_PARSE_SYSTEM_PROMPT_V1) {
    step = "Organize a new entry";
    reply = demoParseProfile(user.replace(/^Parse this into a resume content entry:\s*/, ""));
    did = `Sorted your text into a ${reply.category} entry`;
  } else if (user.startsWith("Refine the existing")) {
    step = "Apply your edit";
    reply = demoRefine(user);
    did = reply.cuts_summary;
  } else if (user.startsWith("The resume below is still")) {
    step = "Fit to one page";
    reply = demoPageFit(user);
    did = "Trimmed the lowest-priority bullets";
  } else {
    step = "Write the tailored resume";
    reply = demoTailor(demoJdFrom(user));
    did = "Picked and ordered the most relevant bullets, word for word";
  }

  const text = JSON.stringify(reply);
  const usage = {
    input_tokens: Math.ceil((system.length + user.length) / 4),
    output_tokens: Math.ceil(text.length / 4),
  };
  await new Promise((r) => setTimeout(r, DEMO_DELAY_MS));
  const { cost_usd } = computeCost(model, usage.input_tokens, usage.output_tokens, new Date());
  recordSessionSpend(cost_usd);
  if (window.demoLog) window.demoLog({ step, model, usage, cost_usd, did });
  return { text, stop_reason: "end_turn", usage };
}

/* ---------- helpers ---------- */
function demoJdFrom(user) {
  const m = user.match(/<<<JOB_DESCRIPTION_START>>>\n([\s\S]*?)\n<<<JOB_DESCRIPTION_END>>>/);
  return m ? m[1] : user;
}
function demoTerms(text) {
  const low = String(text).toLowerCase();
  return Object.keys(ATS_LEXICON).filter((k) => termPresent(ATS_LEXICON[k], low));
}
function demoEntryText(e) { return [e.title, e.subtitle, ...(e.bullets || [])].join(" "); }
function demoScore(text, jd) {
  const jdTerms = demoTerms(jd);
  const shared = demoTerms(text).filter((t) => jdTerms.includes(t)).length;
  const jdWords = new Set(jd.toLowerCase().match(/[a-z]{5,}/g) || []);
  const words = new Set((text.toLowerCase().match(/[a-z]{5,}/g) || []).filter((w) => jdWords.has(w)));
  return shared * 4 + words.size;
}
function demoRoleType(jd) {
  const t = jd.toLowerCase();
  if (/legal|litigation|compliance|paralegal/.test(t)) return "Legal Ops";
  if (/sales|business development|account executive/.test(t)) return "BD/Sales";
  if (/\bai\b|llm|machine learning/.test(t)) return "AI";
  if (/analyst|analytics|data/.test(t)) return "Analytics";
  return "General";
}
function demoJobTitle(jd) {
  const first = (jd.split("\n").find((l) => l.trim()) || "").trim();
  return first.split(/\s+at\s+|\s+[-–|]\s+/)[0].slice(0, 70);
}
function demoCompany(jd) {
  const first = (jd.split("\n").find((l) => l.trim()) || "").trim();
  const m = first.match(/\s+at\s+(.+)$/i) || jd.match(/company:\s*(.+)/i);
  return m ? m[1].trim().slice(0, 60) : "";
}

const DEMO_LABELS = { python: "Python", sql: "SQL", excel: "Excel", r: "R", ai: "AI", api: "APIs", rag: "RAG", crm: "CRM", "power bi": "Power BI" };
const demoLabel = (t) => DEMO_LABELS[t] || t;

const DEMO_OTHER = ["relativity", "salesforce", "hubspot", "google analytics", "seo", "adobe", "tableau", "pytorch", "tensorflow", "kubernetes", "docker", "aws", "java", "c++", "distributed systems", "mlops", "spark", "terraform", "paralegal", "contract management", "email marketing", "paid social", "copywriting", "laminated dough", "croissant", "tempering", "sugar work", "food safety", "food costing", "culinary", "cake design", "kitchen"];

/* ---------- 1. job post analysis ---------- */
function demoParseJd(jd) {
  const { requiredText, preferredText } = splitJdSections(jd);
  const required = demoTerms(requiredText);
  const preferred = demoTerms(preferredText).filter((t) => !required.includes(t));
  const years = jd.match(/\d+\s*(?:-|to|\+)?\s*\d*\s*years?/i);
  return {
    role_type: demoJobTitle(jd),
    seniority_level: /senior|lead\b|manager/i.test(demoJobTitle(jd)) ? "Senior" : /entry|junior|analyst|associate|intern/i.test(jd) ? "Entry-level" : "Not stated",
    years_experience_required: years ? years[0] : "",
    start_date_or_timeline: (jd.match(/(immediate start|(spring|summer|fall|winter) \d{4})/i) || [""])[0],
    required_skills: required,
    preferred_skills: preferred,
    key_responsibilities: [],
    extracted_keywords: [...required, ...preferred, ...DEMO_OTHER.filter((w) => new RegExp(`(^|[^a-z])${w.replace(/\+/g, "\\+")}($|[^a-z])`, "i").test(jd))],
    ambiguities_or_flags: jd.length < 200 ? ["This job post is very short, so matching will be rough."] : [],
  };
}

/* ---------- 2. tailoring ---------- */
const DEMO_SECTIONS = [
  { cat: "project", heading: "PROJECTS", keep: 3 },
  { cat: "experience", heading: "EXPERIENCE", keep: 2 },
  { cat: "leadership", heading: "LEADERSHIP & GOVERNANCE", keep: 1 },
];
function demoEntry(e, jd, n = 2) {
  const bullets = [...(e.bullets || [])].sort((a, b) => demoScore(b, jd) - demoScore(a, jd)).slice(0, n);
  return { title: e.title, subtitle: e.subtitle, bullets };
}
function demoTailor(jd) {
  const pool = [...demoContext.master, ...demoContext.custom.map((c) => ({ ...c, custom: true }))];
  const left = [];
  const sections = DEMO_SECTIONS.map((s) => {
    const ranked = pool
      .filter((e) => e.category === s.cat || (s.cat === "project" && e.category === "academic_lab"))
      .sort((a, b) => (b.custom ? 1000 : demoScore(demoEntryText(b), jd)) - (a.custom ? 1000 : demoScore(demoEntryText(a), jd)));
    ranked.slice(s.keep).forEach((e) => left.push(e.title));
    return { heading: s.heading, best: ranked.length ? demoScore(demoEntryText(ranked[0]), jd) : 0, entries: ranked.slice(0, s.keep).map((e) => demoEntry(e, jd)) };
  }).filter((s) => s.entries.length);
  sections.sort((a, b) => b.best - a.best);
  sections.forEach((s) => delete s.best);

  const mine = demoTerms(pool.map(demoEntryText).join(" "));
  const wanted = [...demoTerms(jd), ...DEMO_OTHER.filter((w) => jd.toLowerCase().includes(w))];
  const covered = demoTerms(jd).filter((t) => mine.includes(t));
  const shared = covered.slice(0, 3);
  return {
    role_type: demoRoleType(jd),
    company: demoCompany(jd),
    job_title: demoJobTitle(jd),
    strategy_brief: !shared.length ? "Very little in this profile matches the post, so expect a low score. Nothing is invented to close the gap." : `Led with the work that overlaps most with this post${shared.length ? ` (${shared.map(demoLabel).join(", ")})` : ""}. Bullets are reused word for word from the profile, so nothing is made up.`,
    summary: `Recent graduate with hands-on experience in ${shared.length ? shared.map(demoLabel).join(", ") : "analysis, operations and teamwork"}.`,
    ats_score: wanted.length ? Math.max(1, Math.round((covered.length / wanted.length) * 9)) : 5,
    ats_reason: "Simulated estimate based on shared keywords.",
    ats_suggestions: [],
    sections,
    certs_keep: [0, 1],
    cuts_summary: left.length ? `Left out as less relevant: ${left.join("; ")}.` : "None",
  };
}

/* ---------- 3. edits ---------- */
const DEMO_VERBS = /(?:[.;]\s+|,\s+|\s+and\s+)(?=(?:then\s+)?(?:cut|remove|drop|delete|lead|move|put|add|include|shorten|tighten|trim|emphasi|highlight|focus))/i;
function demoFindTitle(clause, titles) {
  const c = clause.toLowerCase();
  let best = null, bestN = 0;
  titles.forEach((t) => {
    const words = t.toLowerCase().split("|")[0].match(/[a-z]{4,}/g) || [];
    const n = c.includes(t.toLowerCase()) ? 100 : words.filter((w) => c.includes(w)).length;
    if (n > bestN) { best = t; bestN = n; }
  });
  return best;
}
/* Returns a list of {op, title?, term?} that both the reframe and refine steps use. */
function demoPlan(instruction, titles) {
  return instruction.split(DEMO_VERBS).map((clause) => {
    const title = demoFindTitle(clause, titles);
    const term = demoTerms(clause)[0];
    if (/\b(shorten|tighten|trim|concise|shorter)/i.test(clause)) return { op: "shorten", title };
    if (/\b(cut|remove|drop|delete)\b/i.test(clause) && title) return { op: "cut", title };
    if (/\b(add|include)\b/i.test(clause) && title) return { op: "add", title };
    if (/\b(lead|move|put|first|top|emphasi\w*|highlight|focus)\b/i.test(clause) && (title || term)) return { op: "lead", title, term };
    return null;
  }).filter(Boolean);
}
function demoDescribe(p) {
  if (p.op === "shorten") return p.title ? `Shorten "${p.title}" to 1 bullet` : "Shorten every entry to 1 bullet";
  if (p.op === "cut") return `Cut "${p.title}"`;
  if (p.op === "add") return `Add "${p.title}"`;
  return p.title ? `Move "${p.title}" to the top` : `Put ${p.term} work first and highlight it`;
}
function demoReframe(user) {
  const raw = (user.match(/RAW INSTRUCTION:\n([\s\S]*?)\n\nCURRENT RESUME METADATA/) || [, ""])[1];
  const shown = (user.match(/Entries present: (.*)/) || [, ""])[1].split(", ");
  const titles = [...new Set([...demoKnownTitles, ...shown])].filter(Boolean);
  const plan = demoPlan(raw, titles);
  const steps = plan.map(demoDescribe);
  return {
    reframed_instruction: steps.length ? steps.join(". ") + "." : raw,
    changes_summary: steps.length ? steps : ["Reorder bullets so the closest matches to the job come first"],
    unchanged_summary: ["Name, education, skills and certifications", "No new facts are written"],
    confidence_notes: steps.length ? "None" : "This demo understands: cut, lead with, add, shorten, or emphasize a skill.",
    estimated_impact: "Changes what a recruiter sees first. The score updates after you approve.",
  };
}
function demoResumeFrom(user) {
  const m = user.match(/CURRENT RESUME \(JSON\):\n(.*)\n/);
  /* Keep only what a model reply would contain, not the app's version bookkeeping. */
  const v = JSON.parse(m[1]);
  const keys = ["role_type", "company", "job_title", "strategy_brief", "summary", "ats_score", "ats_reason", "sections"];
  return Object.fromEntries(keys.filter((k) => k in v).map((k) => [k, v[k]]));
}
function demoRefine(user) {
  const jd = demoJdFrom(user);
  const current = demoResumeFrom(user);
  const instruction = (user.match(/EDIT INSTRUCTION FROM [^:]*:\n([\s\S]*?)\n\nReturn only/) || [, ""])[1];
  const pool = [...demoContext.master, ...demoContext.custom];
  const titles = pool.filter((e) => DEMO_SECTIONS.some((s) => s.cat === e.category)).map((e) => e.title);
  const sections = (current.sections || []).map((s) => ({ ...s, entries: s.entries.map((e) => ({ title: e.title, subtitle: e.subtitle, bullets: [...e.bullets] })) }));
  const done = [];
  demoPlan(instruction, titles).forEach((p) => {
    if (p.op === "shorten") {
      sections.forEach((s) => s.entries.forEach((e) => { if (!p.title || e.title === p.title) e.bullets = e.bullets.slice(0, 1); }));
    } else if (p.op === "cut") {
      sections.forEach((s) => (s.entries = s.entries.filter((e) => e.title !== p.title)));
    } else if (p.op === "add") {
      const src = pool.find((e) => e.title === p.title);
      const heading = (DEMO_SECTIONS.find((s) => s.cat === src.category) || DEMO_SECTIONS[0]).heading;
      if (!sections.some((s) => s.entries.some((e) => e.title === src.title))) {
        let sec = sections.find((s) => s.heading === heading);
        if (!sec) sections.push((sec = { heading, entries: [] }));
        sec.entries.push(demoEntry(src, jd));
      }
    } else {
      const hit = (e) => (p.title ? e.title === p.title : termPresent(ATS_LEXICON[p.term], demoEntryText(e).toLowerCase()));
      if (p.title && !sections.some((s) => s.entries.some(hit))) {
        const src = pool.find((e) => e.title === p.title);
        if (src && sections[0]) sections[0].entries.unshift(demoEntry(src, jd));
      }
      sections.forEach((s) => s.entries.sort((a, b) => hit(b) - hit(a)));
      sections.sort((a, b) => b.entries.some(hit) - a.entries.some(hit));
    }
    done.push(demoDescribe(p));
  });
  if (!done.length) sections.forEach((s) => s.entries.forEach((e) => e.bullets.sort((a, b) => demoScore(b, jd) - demoScore(a, jd))));
  return {
    ...current,
    sections: sections.filter((s) => s.entries.length),
    strategy_brief: done.length ? `Applied your edit: ${done.join("; ")}.` : "Reordered bullets by relevance to the job post.",
    certs_keep: [0, 1],
    ats_suggestions: [],
    cuts_summary: done.length ? done.join("; ") : "Reordered bullets",
  };
}
function demoPageFit(user) {
  const current = demoResumeFrom(user);
  current.sections.forEach((s) => s.entries.forEach((e) => { if (e.bullets.length > 1) e.bullets.pop(); }));
  return { ...current, certs_keep: [0], cuts_summary: "Trimmed bullets to fit one page." };
}

/* ---------- 4. fit check and new entries ---------- */
function demoGutcheck(user) {
  const profile = user.split("JOB DESCRIPTION")[0];
  const jd = demoJdFrom(user);
  const want = demoTerms(jd), have = demoTerms(profile);
  const hit = want.filter((t) => have.includes(t));
  const stack = want.length ? Math.round((hit.length / want.length) * 1000) / 10 : 50;
  const senior = /senior|manager|[5-9]\+? years/i.test(jd) ? 38.5 : 81.5;
  const domain = Math.round(Math.min(92, 8 + stack * 0.82) * 10) / 10;
  return {
    overall_fit_summary: stack >= 70 ? "A strong match on the skills this post asks for." : stack >= 40 ? "A partial match: some asks are covered, others are not." : "A stretch: few of the listed skills appear in this profile.",
    dimensions: [
      { name: "Domain match", score100: domain, note: hit.length ? `overlap in ${hit.slice(0, 2).join(" and ")}` : "little direct overlap" },
      { name: "Seniority match", score100: senior, note: senior < 50 ? "post asks for more years than a recent graduate has" : "early-career level fits" },
      { name: "Technical-stack match", score100: stack, note: `${hit.length} of ${want.length} skills found` },
    ],
  };
}
function demoParseProfile(raw) {
  const t = raw.toLowerCase();
  const category = /certif|course|certificate/.test(t) ? "certification"
    : /^i (built|made|created|designed)\b/.test(t) ? "project"
    : /president|treasurer|secretary|chapter|club|board|volunteer/.test(t) ? "leadership"
    : /intern|job|worked|associate|employee|hired/.test(t) ? "experience" : "project";
  const sentences = raw.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const dates = raw.match(/((Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+)?20\d\d(\s*[-–to]+\s*(Present|((Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+)?20\d\d))?/);
  const title = (sentences[0] || "New entry").replace(/^I\s+(built|made|created|worked (at|as|on)|was)\s+(an?\s+|the\s+)?/i, "").split(/[,.;]| for | using | where /)[0].slice(0, 60);
  return {
    category,
    title: title.charAt(0).toUpperCase() + title.slice(1),
    subtitle: dates ? dates[0] : "",
    bullets: sentences.map((s) => { const b = s.replace(/^I\s+/i, ""); return b.charAt(0).toUpperCase() + b.slice(1); }),
    confidence_notes: "Simulated parsing keeps your wording. The live app uses Claude to rewrite it in resume style.",
  };
}
