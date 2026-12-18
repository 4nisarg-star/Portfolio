/* =========================================================================
   app.js — routing, IndexedDB, rendering, tab switching, versions,
            and the A/B Resume Comparison feature (appendix)
   ========================================================================= */

/* ===================== SEED CONTENT (Section 3) ===================== */
const SEED = [
  {
    "category": "identity",
    "title": "Exam Pole",
    "subtitle": "Chicago, IL | 312-555-0142 | exam.pole@example.com | linkedin.com/in/exam-pole-demo",
    "bullets": [],
    "warnings": []
  },
  {
    "category": "education",
    "title": "Lakeshore State University | Chicago, IL",
    "subtitle": "B.S. Business Analytics | Minor: Management | Aug 2022 – May 2026",
    "bullets": [
      "GPA: 3.6 | Dean's List: 3x"
    ],
    "warnings": []
  },
  {
    "category": "skills",
    "title": "Technical Skills",
    "subtitle": "",
    "bullets": [
      "Analysis & Coding: Python (Pandas), SQL, R",
      "Visualization & Tools: Power BI, Advanced Excel (Pivot Tables, VLOOKUP)",
      "AI: Prompt Engineering, LLM Output Auditing",
      "Legal & Governance: Regulatory Compliance, Legal Research, Robert's Rules of Order"
    ],
    "warnings": []
  },
  {
    "category": "certifications",
    "title": "Certifications",
    "subtitle": "",
    "bullets": [
      "Excel Essential Training (2025)",
      "SQL for Data Analysis (2025)",
      "Data Privacy Fundamentals (2026)"
    ],
    "warnings": []
  },
  {
    "category": "project",
    "title": "Campus Dining Demand Dashboard",
    "subtitle": "Python, SQL, Power BI | Jan 2026 – Apr 2026",
    "bullets": [
      "Built a Power BI dashboard that gave dining managers weekly reporting on demand by location.",
      "Wrote SQL queries and Python scripts to clean 12 months of point-of-sale data for analysis."
    ],
    "warnings": []
  },
  {
    "category": "project",
    "title": "Intake Workflow Automation",
    "subtitle": "Claude API, JavaScript | Sep 2025 – Dec 2025",
    "bullets": [
      "Designed an AI-assisted intake workflow that sorts incoming requests, with human review before anything is sent.",
      "Tested prompts against 60 sample requests and documented where the model misclassified them."
    ],
    "warnings": []
  },
  {
    "category": "project",
    "title": "Fair Lending Audit Simulation",
    "subtitle": "R | Jan 2025 – Mar 2025",
    "bullets": [
      "Audited a public mortgage dataset for approval-rate disparities under fair lending regulation.",
      "Summarized compliance risks in a short report written for a legal review audience."
    ],
    "warnings": []
  },
  {
    "category": "project",
    "title": "Neighborhood Transit Tracker",
    "subtitle": "JavaScript | Jun 2025 – Aug 2025",
    "bullets": [
      "Built a mobile web app that shows live train arrivals using a public transit API."
    ],
    "warnings": []
  },
  {
    "category": "experience",
    "title": "Brightline Legal Aid | Operations Intern | Chicago, IL",
    "subtitle": "Jun 2025 – Aug 2025",
    "bullets": [
      "Maintained an Excel tracker for 80 open matters and flagged upcoming deadlines to supervising attorneys.",
      "Supported legal research and organized case files containing private client data."
    ],
    "warnings": []
  },
  {
    "category": "experience",
    "title": "Cedar & Pine Market | Sales Associate | Chicago, IL",
    "subtitle": "May 2023 – May 2025",
    "bullets": [
      "Handled register, inventory receiving and customer questions in a busy neighborhood store.",
      "Trained new associates on point-of-sale procedures."
    ],
    "warnings": []
  },
  {
    "category": "leadership",
    "title": "Student Government | Finance Committee Chair",
    "subtitle": "2024 – 2025",
    "bullets": [
      "Reviewed club budget requests and presented funding recommendations to the student senate.",
      "Ran committee meetings under Robert's Rules of Order with clear communication to stakeholders."
    ],
    "warnings": []
  },
  {
    "category": "leadership",
    "title": "Analytics Club | Events Lead",
    "subtitle": "2023 – 2024",
    "bullets": [
      "Organized workshops on Excel and SQL for student members."
    ],
    "warnings": []
  }
];

/* ===================== IndexedDB ===================== */
const DB_NAME = "resume_demo_db_v2";
const DB_VERSION = 4;
let db = null;

/* ---- Outcome tracking (Patch 0009) ----
   Applications carry an `outcome` object: status enum + timestamps + notes.
   DEFAULT_OUTCOME/migrateApplicationOutcome are pure so they can be unit
   tested directly; the v2->v3 migration below and every read site that
   touches `app.outcome` route through them so a record from before this
   patch (or a pre-0009 backup import) never has to be special-cased. */
function DEFAULT_OUTCOME() {
  return { status: "no_response", applied_at: null, last_updated: null, notes: "" };
}
function migrateApplicationOutcome(rec) {
  return rec.outcome ? rec : { ...rec, outcome: DEFAULT_OUTCOME() };
}

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const d = e.target.result;
      if (!d.objectStoreNames.contains("master_profile"))
        d.createObjectStore("master_profile", { keyPath: "id", autoIncrement: true });
      if (!d.objectStoreNames.contains("applications"))
        d.createObjectStore("applications", { keyPath: "id", autoIncrement: true });
      if (!d.objectStoreNames.contains("api_usage_log"))
        d.createObjectStore("api_usage_log", { keyPath: "id", autoIncrement: true });
      // v3 -> v4 (Patch 0015): Master Profile version history. New, empty
      // store — no existing data to migrate, unlike the v2->v3 backfill below.
      if (!d.objectStoreNames.contains("master_profile_versions"))
        d.createObjectStore("master_profile_versions", { keyPath: "id", autoIncrement: true });
      // v2 -> v3: backfill `outcome` onto every existing applications record.
      if (e.oldVersion > 0 && e.oldVersion < 3 && d.objectStoreNames.contains("applications")) {
        const store = e.target.transaction.objectStore("applications");
        store.openCursor().onsuccess = (ev) => {
          const cursor = ev.target.result;
          if (!cursor) return;
          const migrated = migrateApplicationOutcome(cursor.value);
          if (migrated !== cursor.value) cursor.update(migrated);
          cursor.continue();
        };
      }
    };
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = () => reject(req.error);
  });
}

function tx(store, mode = "readonly") {
  return db.transaction(store, mode).objectStore(store);
}
function dbAdd(store, val) {
  return new Promise((res, rej) => {
    const r = tx(store, "readwrite").add(val);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function dbPut(store, val) {
  return new Promise((res, rej) => {
    const r = tx(store, "readwrite").put(val);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function dbGet(store, key) {
  return new Promise((res, rej) => {
    const r = tx(store).get(key);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function dbGetAll(store) {
  return new Promise((res, rej) => {
    const r = tx(store).getAll();
    r.onsuccess = () => res(r.result || []);
    r.onerror = () => rej(r.error);
  });
}
function dbDelete(store, key) {
  return new Promise((res, rej) => {
    const r = tx(store, "readwrite").delete(key);
    r.onsuccess = () => res();
    r.onerror = () => rej(r.error);
  });
}
function dbClear(store) {
  return new Promise((res, rej) => {
    const r = tx(store, "readwrite").clear();
    r.onsuccess = () => res();
    r.onerror = () => rej(r.error);
  });
}

async function seedMasterProfileIfEmpty() {
  const existing = await dbGetAll("master_profile");
  if (existing.length) return;
  const now = new Date().toISOString();
  for (const e of SEED) {
    await dbAdd("master_profile", { ...e, raw_input: "", created_at: now, updated_at: now });
  }
}

/* ---- Master Profile version history (Patch 0015) ----
   Every confirmed batch of edits, and every restore, snapshots the FULL
   `master_profile` store (all entries, verbatim) into `master_profile_versions`
   before the change lands, so the live store is never overwritten without a
   way back. Capped at MASTER_PROFILE_VERSION_CAP snapshots, oldest pruned. */
const MASTER_PROFILE_VERSION_CAP = 50;

function buildSnapshotLabel(changedCount) {
  if (!changedCount || changedCount <= 0) return "No changes";
  return `${changedCount} ${changedCount === 1 ? "entry" : "entries"} changed`;
}

async function pruneMasterProfileVersions() {
  const versions = await dbGetAll("master_profile_versions");
  if (versions.length <= MASTER_PROFILE_VERSION_CAP) return;
  const sorted = versions.slice().sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  const toDrop = sorted.slice(0, sorted.length - MASTER_PROFILE_VERSION_CAP);
  for (const v of toDrop) await dbDelete("master_profile_versions", v.id);
}

async function snapshotMasterProfileVersion(entries, label) {
  const now = new Date().toISOString();
  await dbAdd("master_profile_versions", {
    timestamp: now,
    label,
    entries: JSON.parse(JSON.stringify(entries)),
  });
  await pruneMasterProfileVersions();
}

/* confirmSaveMasterProfile — the single explicit commit point for staged
   inline edits (state.profileStaged: Map<entryId, patchFields>). Snapshots
   the PRE-change live state, then writes each staged patch to the live store.
   Returns the number of entries committed (0 if nothing was staged). */
async function confirmSaveMasterProfile() {
  const staged = state.profileStaged;
  if (!staged || staged.size === 0) return 0;
  const live = await dbGetAll("master_profile");
  await snapshotMasterProfileVersion(live, buildSnapshotLabel(staged.size));
  const now = new Date().toISOString();
  for (const entry of live) {
    if (!staged.has(entry.id)) continue;
    const patch = staged.get(entry.id);
    await dbPut("master_profile", { ...entry, ...patch, updated_at: now });
  }
  const count = staged.size;
  state.profileStaged = new Map();
  return count;
}

/* restoreMasterProfileVersion — snapshots the CURRENT live state first (so a
   restore is itself always undoable via another restore, never a dead end),
   then overwrites the live master_profile store with the snapshot's content.
   Mirrors importAllData's atomicity: on partial failure, rolls back to the
   pre-restore state instead of leaving the store half-written. */
async function restoreMasterProfileVersion(versionId) {
  const snapshot = await dbGet("master_profile_versions", versionId);
  if (!snapshot) return false;
  const priorLive = await dbGetAll("master_profile");
  await snapshotMasterProfileVersion(
    priorLive,
    `Auto-snapshot before restoring to "${snapshot.label}" (${new Date(snapshot.timestamp).toLocaleString()})`
  );
  try {
    await dbClear("master_profile");
    for (const e of snapshot.entries) await dbPut("master_profile", e);
  } catch (e) {
    console.error("Master Profile restore failed partway through, rolling back:", e);
    await dbClear("master_profile");
    for (const e of priorLive) await dbPut("master_profile", e);
    throw e;
  }
  state.profileStaged = new Map();
  return true;
}

async function getTotalApiSpend() {
  const logs = await dbGetAll("api_usage_log");
  return logs.reduce((s, l) => s + (l.cost_usd || 0), 0);
}
async function getSpendByCallType() {
  const logs = await dbGetAll("api_usage_log");
  const out = {};
  logs.forEach((l) => {
    out[l.call_type] = out[l.call_type] || { count: 0, cost: 0 };
    out[l.call_type].count++;
    out[l.call_type].cost += l.cost_usd || 0;
  });
  return out;
}

async function logUsage({ call_type, application_id, model, usage }) {
  const now = new Date();
  const { cost_usd, rate_period } = computeCost(
    model,
    usage.input_tokens,
    usage.output_tokens,
    now
  );
  await dbAdd("api_usage_log", {
    timestamp: now.toISOString(),
    call_type,
    application_id: application_id ?? null,
    model,
    input_tokens: usage.input_tokens,
    output_tokens: usage.output_tokens,
    rate_period,
    cost_usd,
  });
  await refreshCostPill();
  return cost_usd;
}

/* ===================== State ===================== */
const state = {
  currentTab: "tailor",
  activeAppId: null, // application currently shown in Tab 1
  viewingVersion: null, // version_number being viewed in Tab 1
  drawerAppId: null, // application open in Tab 2 drawer
  pendingCustom: [], // in-memory custom entries before Tailor is clicked
  profileStaged: new Map(), // entryId -> patch fields, staged until Confirm & Save Master Profile
};

/* ===================== Utility ===================== */
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---- Date-range formatting normalizer ----
   Master Profile subtitles mix en dash ("Jun 2026 – Present") and plain
   hyphen ("Apr 2026 - Jun 2026") date ranges depending on how/when an entry
   was typed. Normalizes every "<endpoint> <dash> <endpoint>" pair found
   anywhere in a string to a single en-dash convention (matching the majority
   of existing entries and typical resume typography), leaving everything
   else in the string untouched. Runs on every save path (inline entry edit,
   confirm-save) so this class of inconsistency can't silently recur. A
   string with no date-range pattern (or no dash at all) passes through
   unchanged. */
const DATE_RANGE_MONTH = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?\\s+\\d{4}";
const DATE_RANGE_ENDPOINT = `(?:${DATE_RANGE_MONTH}|\\d{4}|Present)`;
const DATE_RANGE_RE = new RegExp(`(${DATE_RANGE_ENDPOINT})\\s*[-–—]\\s*(${DATE_RANGE_ENDPOINT})`, "g");
function normalizeDateRange(str) {
  if (!str) return str;
  return String(str).replace(DATE_RANGE_RE, (_, a, b) => `${a} – ${b}`);
}

/* Relative-time label ("3 hours ago", "just now") for a timestamp string. */
function timeAgo(isoString) {
  const then = new Date(isoString).getTime();
  const now = Date.now();
  if (Number.isNaN(then)) return "";
  const diffSec = Math.max(0, Math.round((now - then) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin} minute${diffMin === 1 ? "" : "s"} ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hour${diffHr === 1 ? "" : "s"} ago`;
  const diffDay = Math.round(diffHr / 24);
  return `${diffDay} day${diffDay === 1 ? "" : "s"} ago`;
}

function showBanner(msg, kind = "danger") {
  const host = $("#banner-host");
  const el = document.createElement("div");
  el.className = `banner banner-${kind}`;
  el.innerHTML = `<span>${esc(msg)}</span><button class="banner-x" aria-label="Dismiss">✕</button>`;
  el.querySelector(".banner-x").onclick = () => el.remove();
  host.appendChild(el);
  setTimeout(() => el.remove(), 9000);
}

function confirmDialog(title, body) {
  return new Promise((resolve) => {
    $("#confirm-title").textContent = title;
    $("#confirm-body").textContent = body;
    const modal = $("#confirm-modal");
    modal.hidden = false;
    const ok = $("#confirm-ok");
    const cancel = $("#confirm-cancel");
    const cleanup = (val) => {
      modal.hidden = true;
      ok.onclick = null;
      cancel.onclick = null;
      resolve(val);
    };
    ok.onclick = () => cleanup(true);
    cancel.onclick = () => cleanup(false);
  });
}

/* ===================== Identity / Education helpers ===================== */
async function getIdentityEducation() {
  const all = await dbGetAll("master_profile");
  const idEntry = all.find((e) => e.category === "identity");
  const eduEntry = all.find((e) => e.category === "education");
  const identity = idEntry
    ? parseIdentity(idEntry)
    : undefined;
  const education = eduEntry
    ? {
        institution: eduEntry.title,
        degrees: (eduEntry.subtitle || "").split(" | ").slice(0, 2).join(" | "),
        dates: (eduEntry.subtitle || "").split(" | ").slice(-1)[0] || "",
        honors: (eduEntry.bullets || [])[0] || "",
      }
    : undefined;
  return { identity, education };
}
/* location/phone/email are stable, fixed-position fields. Everything from
   parts[3] onward is an open-ended list of links/handles (LinkedIn, a
   portfolio site, GitHub, ...) — never truncated to "just the first one",
   so a 6th field added later doesn't silently get dropped the way a 5th
   field (portfolio URL) previously was. A subtitle with exactly 4 parts
   (just LinkedIn, no portfolio) yields a single-element `links` array,
   rendering identically to the old fixed `linkedin` field. */
function parseIdentity(entry) {
  const parts = (entry.subtitle || "").split(" | ");
  return {
    name: entry.title,
    location: parts[0] || "",
    phone: parts[1] || "",
    email: parts[2] || "",
    links: parts.slice(3).filter(Boolean),
  };
}

/* ===================== Resume HTML renderer (Section 19) ===================== */
function renderResumeHTML(version, identity, education, opts = {}) {
  const { diffMap } = opts; // optional: map keyed by bullet text -> class
  const id = identity || {};
  const edu = education || {};
  const sections = (version.sections || []).filter(
    (s) => (s.heading || "").trim().toUpperCase() !== "EDUCATION"
  );

  const bulletClass = (txt) => (diffMap && diffMap.get(txt)) || "";
  const bulletRow = (txt) => {
    const cls = bulletClass(txt);
    if (cls === "__placeholder__") return `<li class="diff-placeholder-wrap"><span class="diff-placeholder"></span></li>`;
    return `<li class="${cls}">${esc(txt)}</li>`;
  };

  let html = `<div class="resume-doc">`;
  html += `<div class="r-name">${esc(id.name || "")}</div>`;
  html += `<div class="r-contact">${[id.location, id.phone, id.email, ...(id.links || [])]
    .filter(Boolean)
    .map(esc)
    .join(" &nbsp;|&nbsp; ")}</div>`;

  if (version.summary) html += `<p class="r-summary">${esc(version.summary)}</p>`;

  // Education (app-rendered)
  html += `<div class="r-section"><div class="r-heading">Education</div>`;
  html += `<div class="r-entry"><div class="r-entry-head"><span class="r-title">${esc(
    edu.institution || ""
  )}</span><span class="r-dates">${esc(edu.dates || "")}</span></div>`;
  html += `<div class="r-sub">${esc(edu.degrees || "")}</div>`;
  if (edu.honors) html += `<div class="r-sub">${esc(edu.honors)}</div>`;
  html += `</div></div>`;

  sections.forEach((sec) => {
    html += `<div class="r-section"><div class="r-heading">${esc(sec.heading)}</div>`;
    (sec.entries || []).forEach((entry) => {
      const isCustom = entry.custom_only === true;
      const reviewFlags = entry.review_flags || [];
      const reviewBadge = reviewFlags.length
        ? `<span class="review-flag-badge" title="${esc(
            "Not found in your source material: " + reviewFlags.flatMap((f) => f.unsupportedTokens).join(", ")
          )}">⚠ Contains a detail not found in your source material</span>`
        : "";
      html += `<div class="r-entry"><div class="r-entry-head"><span class="r-title">${esc(
        entry.title || ""
      )}${isCustom ? '<span class="custom-pill">Job-Specific</span>' : ""}${reviewBadge}</span><span class="r-dates">${esc(
        entry.subtitle || ""
      )}</span></div>`;
      html += `<ul class="r-bullets">${(entry.bullets || []).map(bulletRow).join("")}</ul>`;
      html += `</div>`;
    });
    html += `</div>`;
  });

  if (version.skills_block) {
    html += `<div class="r-section"><div class="r-heading">Technical Skills</div><div class="r-skills">`;
    Object.entries(version.skills_block).forEach(([k, v]) => {
      if (v) html += `<div><strong>${esc(k)}:</strong> ${esc(v)}</div>`;
    });
    html += `</div></div>`;
  }

  if (version.certifications) {
    html += `<div class="r-section"><div class="r-heading">Certifications</div><div class="r-certs">${esc(
      version.certifications
    )}</div></div>`;
  }

  html += `</div>`;
  return html;
}

/* ===================== Full Master Profile preview (Patch 0014) =====================
   Builds a "version"-shaped object (same shape renderResumeHTML expects) directly
   from the raw Master Profile, with NO model call and NO selection/filtering:
   every project/experience/leadership/academic_lab entry, verbatim, in one place.
   Deliberately a local, self-contained transform — does not call into api.js's
   serializeMasterProfile/extractLockedSections, so this feature has zero
   dependency on (and never touches) the tailoring/API pipeline. */
function buildFullProfileVersion(masterProfile) {
  const sectionOrder = ["project", "experience", "leadership", "academic_lab"];
  const sectionLabels = {
    project: "PROJECTS",
    experience: "EXPERIENCE",
    leadership: "LEADERSHIP & GOVERNANCE",
    academic_lab: "ACADEMIC COURSEWORK",
  };
  const grouped = {};
  (masterProfile || []).forEach((e) => {
    if (!sectionOrder.includes(e.category)) return;
    (grouped[e.category] = grouped[e.category] || []).push(e);
  });
  const sections = sectionOrder
    .filter((cat) => grouped[cat] && grouped[cat].length)
    .map((cat) => ({
      heading: sectionLabels[cat],
      entries: grouped[cat].map((e) => ({ title: e.title || "", subtitle: e.subtitle || "", bullets: e.bullets || [] })),
    }));

  const skills_block = {};
  (masterProfile || [])
    .filter((e) => e.category === "skills")
    .forEach((e) =>
      (e.bullets || []).forEach((line) => {
        const idx = line.indexOf(": ");
        if (idx > 0) skills_block[line.slice(0, idx)] = line.slice(idx + 2);
        else skills_block[line] = "";
      })
    );

  const certifications = (masterProfile || [])
    .filter((e) => e.category === "certifications")
    .flatMap((e) => e.bullets || [])
    .join("   ");

  return { summary: "", sections, skills_block, certifications };
}

/* ===================== ATS scoring (deterministic + model blend) ===================== */
/* Computes the reproducible keyword-coverage score (ats.js), blends the model's
   self-assessment as a +/-1 nudge, attaches a full breakdown, and grounds the
   suggestions in the actual required-skill gaps. This is what stops a dropped
   or truncated model field from silently rendering 0/10. */
function attachAtsScore(json, jdText, extractedKeywords) {
  const det = computeAtsScore(jdText, json, extractedKeywords); // from ats.js
  const modelRaw = json.ats_score;
  const blended = blendScores(det.score10, modelRaw);
  json.ats_breakdown = {
    deterministic10: det.score10,
    deterministic100: det.score100,
    model_raw: coerceModelScore(modelRaw),
    scorable: det.scorable,
    matched: det.matched,
    missing: det.missing,
  };
  json.ats_score = blended; // headline = blended (never a silent 0 from a missing field)

  const detSugg = det.missing
    .filter((m) => m.tier === "required" || m.tier === "extracted")
    .slice(0, 3)
    .map((m) => `Add or surface evidence of: ${m.term}`);
  const modelSugg = Array.isArray(json.ats_suggestions) ? json.ats_suggestions : [];
  const seen = new Set();
  json.ats_suggestions = [...detSugg, ...modelSugg]
    .filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()))
    .slice(0, 5);
  return json;
}

/* ===================== Profile freshness ===================== */
/* A cheap fingerprint of the master profile so a generated version can tell
   the user when the profile has changed since it was produced. */
function profileFingerprint(entries) {
  return entries
    .map((e) => `${e.id}:${e.updated_at || e.created_at || ""}`)
    .sort()
    .join("|");
}
async function currentProfileFingerprint() {
  return profileFingerprint(await dbGetAll("master_profile"));
}

/* ===================== Tab switching ===================== */
function switchTab(tab) {
  state.currentTab = tab;
  $$(".nav-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  $$(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tab}`));
  if (tab === "applications") renderApplications();
  if (tab === "profile") renderProfile();
}

/* ===================== Cost pill + drawer ===================== */
async function refreshCostPill() {
  const total = await getTotalApiSpend();
  $("#cost-pill").textContent = `Simulated spend: $${total.toFixed(2)}`;
}
async function openCostDrawer() {
  const total = await getTotalApiSpend();
  const byType = await getSpendByCallType();
  const labels = {
    tailor: "Tailor",
    refine: "Refine",
    refine_reframe: "Edit Clarify",
    profile_parse: "Profile Update",
    page_fit_recut: "Page-fit Recut",
    jd_parse: "JD Analysis",
    gutcheck: "Fit Check",
  };
  let rows = "";
  ["tailor", "refine_reframe", "refine", "profile_parse", "page_fit_recut", "jd_parse", "gutcheck"].forEach((t) => {
    const d = byType[t];
    if (!d) return;
    rows += `<div class="cost-row"><span>${labels[t]}</span><span>${d.count} call${
      d.count === 1 ? "" : "s"
    }</span><span>$${d.cost.toFixed(2)}</span></div>`;
  });
  const sessionSpend = getSessionSpendUSD();
  const cap = getSessionBudgetCapUSD();
  const overCap = sessionSpend >= cap;
  $("#cost-drawer-content").innerHTML = `
    <div class="drawer-head"><h3>API Spend (simulated)</h3><button class="icon-btn" id="cost-close">✕</button></div>
    <div class="cost-total">Total Spend: <strong>$${total.toFixed(2)}</strong></div>
    <div class="cost-table">${rows || '<p class="muted small">No API calls yet.</p>'}</div>
    <p class="muted xsmall cost-note">Pricing: Claude Sonnet 5, introductory $2/$10 per million tokens through Aug 31, 2026, then $3/$15 standard. Claude Haiku 4.5, $1/$5 per million tokens (profile parsing).</p>
    <div class="budget-section">
      <div class="field-label">Session budget guard</div>
      <p class="muted xsmall">Resets when you reload the page. Soft client-side limit only — see README "Security notes."</p>
      <div class="cost-row"><span>This session</span><span></span><span class="${overCap ? "budget-over" : ""}">$${sessionSpend.toFixed(2)} / $${cap.toFixed(2)}</span></div>
      <div class="budget-form">
        <input id="budget-cap-input" type="number" min="0.01" step="0.01" class="text-input" value="${cap.toFixed(2)}" />
        <button class="btn btn-ghost btn-xs" id="budget-cap-save">Set cap</button>
      </div>
    </div>`;
  $("#cost-drawer").hidden = false;
  $("#cost-close").onclick = () => ($("#cost-drawer").hidden = true);
  $("#budget-cap-save").onclick = () => {
    const val = parseFloat($("#budget-cap-input").value);
    if (!Number.isFinite(val) || val <= 0) {
      showBanner("Enter a valid positive dollar amount for the budget cap.", "warn");
      return;
    }
    setSessionBudgetCapUSD(val);
    openCostDrawer();
  };
}

/* ===================== Staging card (Section 5 / 12) ===================== */
function renderStagingCard(hostEl, parsed, { allowCustom, onCommit, onCancel }) {
  const bulletsText = (parsed.bullets || []).join("\n");
  hostEl.innerHTML = `
    <div class="stage-card">
      <div class="field-label">Review parsed entry</div>
      <label class="mini-label">Category</label>
      <select class="text-input" data-f="category">
        ${["project", "experience", "leadership", "certification", "skill"]
          .map(
            (c) =>
              `<option value="${c}" ${parsed.category === c ? "selected" : ""}>${c}</option>`
          )
          .join("")}
      </select>
      <label class="mini-label">Title</label>
      <input class="text-input" data-f="title" value="${esc(parsed.title || "")}" />
      <label class="mini-label">Subtitle (tech / role / dates)</label>
      <input class="text-input" data-f="subtitle" value="${esc(parsed.subtitle || "")}" />
      <label class="mini-label">Bullets (one per line)</label>
      <textarea class="text-input stage-bullets" data-f="bullets">${esc(bulletsText)}</textarea>
      ${
        parsed.confidence_notes
          ? `<p class="muted xsmall">Check before saving: ${esc(parsed.confidence_notes)}</p>`
          : ""
      }
      <div class="stage-actions">
        <button class="btn btn-ghost" data-a="discard">Discard</button>
        ${
          allowCustom
            ? `<button class="btn btn-ghost" data-a="custom">Use for This Resume Only</button>`
            : ""
        }
        <button class="btn btn-primary" data-a="permanent">Add to My Permanent Profile</button>
      </div>
    </div>`;

  const read = () => {
    const g = (f) => hostEl.querySelector(`[data-f="${f}"]`).value;
    return {
      category: g("category"),
      title: g("title").trim(),
      subtitle: g("subtitle").trim(),
      bullets: g("bullets")
        .split("\n")
        .map((b) => b.trim())
        .filter(Boolean),
    };
  };
  hostEl.querySelector('[data-a="discard"]').onclick = () => {
    hostEl.innerHTML = "";
    onCancel && onCancel();
  };
  hostEl.querySelector('[data-a="permanent"]').onclick = () => onCommit(read(), "permanent");
  const customBtn = hostEl.querySelector('[data-a="custom"]');
  if (customBtn) customBtn.onclick = () => onCommit(read(), "custom");
}

/* Normalize parse category to master_profile category */
function normalizeCategory(cat) {
  if (cat === "certification") return "certifications";
  if (cat === "skill") return "skills";
  return cat;
}

/* ===================== Tab 1: Tailor ===================== */
function setTailorLoading(on) {
  const btn = $("#tailor-btn");
  btn.disabled = on;
  btn.textContent = on ? "Analyzing..." : "Tailor My Resume";
}

/* Small, dismissible card showing what the JD-parse pass understood, shown
   while the Sonnet tailor call is in flight. Not a gate: tailoring already
   started by the time this renders, and this card is simply overwritten when
   renderTailorOutput draws the finished resume into the same host. */
function renderJdParseCard(host, parsed) {
  const required = (parsed.required_skills || []).slice(0, 6);
  const preferred = (parsed.preferred_skills || []).slice(0, 4);
  const flags = parsed.ambiguities_or_flags || [];
  host.innerHTML = `
    <div class="jd-parse-card">
      <div class="jd-parse-head">
        <div class="field-label">Here's what we understood from this JD</div>
        <button class="icon-btn" id="jd-parse-dismiss" aria-label="Dismiss">✕</button>
      </div>
      <div class="jd-parse-grid">
        <div><span class="mini-label">Role</span><span>${esc(parsed.role_type || "Unclear")}</span></div>
        <div><span class="mini-label">Seniority</span><span>${esc(parsed.seniority_level || "Not stated")}</span></div>
        <div><span class="mini-label">Experience</span><span>${esc(parsed.years_experience_required || "Not stated")}</span></div>
        <div><span class="mini-label">Start</span><span>${esc(parsed.start_date_or_timeline || "Not stated")}</span></div>
      </div>
      ${required.length ? `<p class="jd-parse-line"><span class="mini-label">Top required</span> ${required.map(esc).join(", ")}</p>` : ""}
      ${preferred.length ? `<p class="jd-parse-line"><span class="mini-label">Preferred</span> ${preferred.map(esc).join(", ")}</p>` : ""}
      ${flags.length ? flags.map((f) => `<p class="muted xsmall jd-parse-flag">⚠ ${esc(f)}</p>`).join("") : ""}
      <p class="muted xsmall jd-parse-note">Tailoring your resume now...</p>
    </div>`;
  const dismissBtn = host.querySelector("#jd-parse-dismiss");
  if (dismissBtn) dismissBtn.onclick = () => (host.innerHTML = "");
}

async function handleTailor() {
  const jd = $("#jd-input").value.trim();
  if (!jd) {
    showBanner("Please paste a job description before tailoring.", "warn");
    return;
  }
  // Non-blocking heads-up only — the call still proceeds either way. The real
  // mitigation is prompt-side (tailoring-system.v2.js frames the JD as
  // untrusted data); this just surfaces unusual phrasing to the person
  // pasting it, since they're often better positioned to notice a garbled
  // job posting than the model is. See README.md "Security notes."
  const injectionCheck = detectPossibleInjection(jd);
  if (injectionCheck.flagged) {
    showBanner(
      `This job description contains phrasing that looks unusual for a real posting (${injectionCheck.matches
        .map((m) => `"${m}"`)
        .join(", ")}). Proceeding anyway, but you may want to double-check what you pasted.`,
      "warn"
    );
  }
  setTailorLoading(true);
  try {
    const master = await dbGetAll("master_profile");
    // Empty-profile guard: never send an empty content library to the model.
    const hasContent = master.some((e) => e.category !== "identity" && e.category !== "education");
    if (!hasContent) {
      showBanner("Your Master Profile has no content yet. Add at least one project, job, or skill before tailoring.", "warn");
      setTailorLoading(false);
      return;
    }
    const custom = state.pendingCustom.slice();

    // Structured JD pre-analysis (Patch 0013) — best-effort enrichment, never a
    // gate. A failure here (network error, malformed JSON) falls back to
    // tailoring from the raw JD text alone, same as before this patch existed.
    let jdParsed = null;
    const outputHost = $("#tailor-output");
    try {
      const jdParseRes = await apiJdParse(jd);
      jdParsed = jdParseRes.json;
      await logUsage({ call_type: "jd_parse", application_id: null, model: jdParseRes.model, usage: jdParseRes.usage });
      renderJdParseCard(outputHost, jdParsed);
    } catch (e) {
      jdParsed = null;
      showBanner("Couldn't pre-analyze this job description; continuing with the standard tailoring flow.", "warn");
      console.error(e);
    }
    const extractedKeywords = jdParsed && Array.isArray(jdParsed.extracted_keywords) ? jdParsed.extracted_keywords : [];

    let res = await apiTailor({ jdText: jd, masterProfile: master, customEntries: custom });
    if (res.stop_reason === "max_tokens") {
      // Truncated: retry once at a higher ceiling rather than saving a repaired, possibly-incomplete resume.
      res = await apiTailor({ jdText: jd, masterProfile: master, customEntries: custom, maxTokens: 8000 });
      if (res.stop_reason === "max_tokens") {
        showBanner("This resume ran long; the lowest-priority content was trimmed to fit one page.", "warn");
      }
    }
    const { json, usage, model } = res;

    // Deterministic ATS + model blend (never a silent 0). extractedKeywords from
    // the JD-parse pass (if it succeeded) additionally informs the scorer.
    attachAtsScore(json, jd, extractedKeywords);

    // Tag custom-only entries in sections so the pill renders. Excludes any title
    // that also exists in the permanent Master Profile, so a master entry that
    // happens to share a custom entry's title isn't mislabeled "Job-Specific".
    const customTitles = new Set(custom.map((c) => c.title));
    const masterTitles = new Set(master.filter((e) => e.title).map((e) => e.title));
    (json.sections || []).forEach((sec) =>
      (sec.entries || []).forEach((e) => {
        if (customTitles.has(e.title) && !masterTitles.has(e.title)) e.custom_only = true;
      })
    );
    annotateHallucinationFlags(json, master, custom);

    const { identity, education } = await getIdentityEducation();
    const html = renderResumeHTML(json, identity, education);
    const now = new Date().toISOString();
    const cost = await logUsage({ call_type: "tailor", application_id: null, model, usage });

    const version = {
      version_number: 1,
      created_at: now,
      source: "initial_tailor",
      edit_instruction: null,
      ...json,
      resume_html: html,
      profile_fingerprint: profileFingerprint(master),
      usage: { input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, cost_usd: cost },
    };

    const app = {
      created_at: now,
      updated_at: now,
      company: json.company || "",
      job_title: json.job_title || json.role_type || "",
      jd_text: jd,
      jd_parsed: jdParsed, // cached so refine/re-tailor reuse it instead of re-parsing (null if the parse call failed)
      custom_entries: custom.map((c, i) => ({
        id: i + 1,
        category: c.category,
        title: c.title,
        subtitle: c.subtitle,
        bullets: c.bullets,
        custom_only: true,
        created_at: now,
      })),
      versions: [version],
      current_version: 1,
      outcome: DEFAULT_OUTCOME(),
    };
    const appId = await dbAdd("applications", app);
    app.id = appId;

    state.activeAppId = appId;
    state.viewingVersion = 1;
    state.pendingCustom = [];
    $("#pending-custom-list").innerHTML = "";

    renderTailorOutput(app, education, identity);
  } catch (e) {
    showBanner(e.userFacing ? e.message : "The AI returned an unexpected format. Try again or simplify the input.");
    console.error(e);
  } finally {
    setTailorLoading(false);
  }
}

function versionByNumber(app, n) {
  return app.versions.find((v) => v.version_number === n);
}

function renderTailorOutput(app, education, identity) {
  const vnum = state.viewingVersion || app.current_version;
  const v = versionByNumber(app, vnum);
  const host = $("#tailor-output");

  const usedCustom = (app.custom_entries || []).length > 0 && vnum === app.current_version;

  host.innerHTML = `
    <div class="strategy-card">
      <span class="role-chip">${esc(v.role_type || "")}</span>
      <p>${esc(v.strategy_brief || "")}</p>
    </div>
    ${renderAtsBlock(v)}
    <div id="compat-gate-post-host" class="compat-gate-host"></div>
    <div id="freshness-host" class="freshness-host"></div>
    ${renderVersionStrip(app, vnum, "tailor")}
    <div class="resume-preview">${v.resume_html || renderResumeHTML(v, identity, education)}</div>
    <div class="refine-box">
      <textarea id="refine-input" class="text-input" placeholder="Refine this resume, e.g. 'cut Transit Tracker, lead with the Intake Workflow'"></textarea>
      <button id="refine-btn" class="btn btn-primary">Refine</button>
    </div>
    ${
      usedCustom
        ? `<div id="promo-nudge" class="promo-nudge">${esc(
            app.custom_entries[0].title
          )} was used for this resume only. Add it to your permanent profile too? <button class="btn btn-ghost" data-a="promo-yes">Yes</button> <button class="btn btn-ghost" data-a="promo-not">Not Now</button></div>`
        : ""
    }
    <div class="action-row">
      <button id="dl-pdf" class="btn btn-primary">Download PDF</button>
      <button id="copy-text" class="btn btn-ghost">Copy Resume Text</button>
      <button id="apply-fields-btn" class="btn btn-ghost">Application Fields</button>
    </div>
    <div id="apply-fields-panel" hidden></div>
    <details class="cuts"><summary>Cuts summary</summary><p>${esc(v.cuts_summary || "None")}</p></details>
  `;

  wireTailorOutput(app, education, identity);
}

/* ===================== Application Fields (copy-paste job-portal view) =====================
   Breaks the tailored resume + identity/education into individually-copyable blocks,
   matching the shape of common ATS portals (Workday, Greenhouse, etc.): first/last name
   split out, address split into city/state/zip, one block per experience entry (title,
   dates/subtitle, bullets as plain lines), skills split by category. Best-effort parsing
   on name/address (free text, not guaranteed to match every format) — the raw combined
   values are always shown too as a fallback. */
function splitName(fullName) {
  const parts = (fullName || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: "", last: "" };
  if (parts.length === 1) return { first: parts[0], last: "" };
  return { first: parts.slice(0, -1).join(" "), last: parts[parts.length - 1] };
}

function splitLocation(location) {
  // Expected shape: "City, ST 12345" — best-effort, falls back to blanks on mismatch.
  const m = /^([^,]+),\s*([A-Za-z]{2})\s*(\d{5}(?:-\d{4})?)?$/.exec((location || "").trim());
  if (!m) return { city: "", state: "", zip: "" };
  return { city: m[1].trim(), state: m[2].trim(), zip: (m[3] || "").trim() };
}

function buildApplyFields(v, identity, education) {
  const id = identity || {};
  const edu = education || {};
  const { first, last } = splitName(id.name);
  const { city, state, zip } = splitLocation(id.location);

  const groups = [];

  groups.push({
    label: "Contact Information",
    fields: [
      { label: "First Name", value: first },
      { label: "Last Name", value: last },
      { label: "Full Name", value: id.name || "" },
      { label: "Email", value: id.email || "" },
      { label: "Phone", value: id.phone || "" },
      { label: "City", value: city },
      { label: "State", value: state },
      { label: "Postal Code", value: zip },
      { label: "Address (raw, if city/state/zip above didn't parse cleanly)", value: id.location || "" },
      // Open-ended: an identity with just LinkedIn yields one field (same as
      // before); a portfolio/GitHub/etc. added later gets its own field too,
      // instead of being silently dropped past a fixed 4th position.
      ...(id.links || []).map((link, i) => ({
        label: i === 0 ? "LinkedIn / Website" : `Additional Link ${i + 1}`,
        value: link,
      })),
    ],
  });

  if (v.summary) {
    groups.push({ label: "Professional Summary", fields: [{ label: "Summary", value: v.summary }] });
  }

  groups.push({
    label: "Education",
    fields: [
      { label: "Institution", value: edu.institution || "" },
      { label: "Degree(s)", value: edu.degrees || "" },
      { label: "Dates", value: edu.dates || "" },
      { label: "Honors / GPA", value: edu.honors || "" },
    ],
  });

  (v.sections || []).forEach((sec) => {
    (sec.entries || []).forEach((entry) => {
      groups.push({
        label: `${sec.heading || "Experience"}: ${entry.title || ""}`,
        fields: [
          { label: "Title", value: entry.title || "" },
          { label: "Subtitle / Dates", value: entry.subtitle || "" },
          { label: "Description (bullets as plain lines)", value: (entry.bullets || []).join("\n") },
        ],
      });
    });
  });

  if (v.skills_block) {
    const skillFields = Object.entries(v.skills_block)
      .filter(([, val]) => val)
      .map(([k, val]) => ({ label: k, value: val }));
    if (skillFields.length) groups.push({ label: "Technical Skills", fields: skillFields });
  }

  if (v.certifications) {
    groups.push({ label: "Certifications", fields: [{ label: "Certifications", value: v.certifications }] });
  }

  return groups;
}

function renderApplyFields(app, identity, education) {
  const v = versionByNumber(app, state.viewingVersion || app.current_version);
  const groups = buildApplyFields(v, identity, education);

  return `
    <div class="apply-fields">
      <p class="apply-fields-hint">Each field below is copy-paste ready for job application portals. Best-effort parsing on name/address — check the raw fallback values if a split looks off.</p>
      ${groups
        .map(
          (g, gi) => `
        <div class="apply-group">
          <div class="apply-group-label">${esc(g.label)}</div>
          ${g.fields
            .map(
              (f, fi) => `
            <div class="apply-field" data-g="${gi}" data-f="${fi}">
              <div class="apply-field-head">
                <span class="apply-field-label">${esc(f.label)}</span>
                <button class="btn btn-ghost btn-xs apply-copy-btn" data-g="${gi}" data-f="${fi}">Copy</button>
              </div>
              <pre class="apply-field-value">${esc(f.value || "")}</pre>
            </div>`
            )
            .join("")}
        </div>`
        )
        .join("")}
    </div>`;
}

function wireApplyFields(app, identity, education, panel) {
  const v = versionByNumber(app, state.viewingVersion || app.current_version);
  const groups = buildApplyFields(v, identity, education);
  panel.querySelectorAll(".apply-copy-btn").forEach((btn) => {
    btn.onclick = () => {
      const g = groups[Number(btn.dataset.g)];
      const f = g && g.fields[Number(btn.dataset.f)];
      if (!f) return;
      navigator.clipboard.writeText(f.value || "").then(
        () => showBanner(`${f.label} copied.`, "success"),
        () => showBanner("Could not copy to clipboard.")
      );
    };
  });
}

function renderAtsBlock(v) {
  const score = v.ats_score; // may be null when the JD is too thin to score
  const bd = v.ats_breakdown || null;

  // Unavailable: distinguish "we couldn't score" from a genuine low score.
  if (score == null) {
    return `
      <div class="ats-block">
        <div class="ats-head"><span>ATS Score</span><span class="ats-score">&mdash;</span></div>
        <p class="ats-reason">Not enough detail in this job description to score reliably. Paste the full posting (requirements and preferred skills) for an accurate read.</p>
      </div>`;
  }

  const danger = score <= 4;
  const matchedN = bd ? bd.matched.length : null;
  const missingN = bd ? bd.missing.length : null;
  const breakdownLine =
    bd && bd.scorable
      ? `<p class="ats-breakdown muted xsmall">Keyword coverage: ${matchedN} matched, ${missingN} missing${
          bd.model_raw != null ? `. Model read: ${bd.model_raw}/10` : ""
        }.</p>`
      : "";

  return `
    <div class="ats-block ${danger ? "ats-danger" : ""}">
      <div class="ats-head"><span>ATS Score</span><span class="ats-score">${score}/10</span></div>
      <div class="ats-bar"><div class="ats-fill" style="width:${Math.max(0, Math.min(100, score * 10))}%"></div></div>
      <p class="ats-reason">${esc(v.ats_reason || "")}</p>
      ${breakdownLine}
      ${
        danger
          ? `<p class="ats-warn">This role may not be a strong match based on your background. Review the suggestions below before applying.</p>`
          : ""
      }
      ${
        (v.ats_suggestions || []).length
          ? `<ul class="ats-sugg">${v.ats_suggestions.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>`
          : ""
      }
    </div>`;
}

/* ===================== Compatibility gate (Patch 0015) =====================
   Pre-tailor / post-refine soft gate: three granular fit signals shown
   together so the user can judge fit before spending (or after spending) an
   API call — never blocking the Tailor/Refine button. Two are instant and
   deterministic (ATS keyword score, locked skills/certs overlap); the third
   (model gut-check) is a lazy, on-demand call the user triggers explicitly,
   so it never fires on every keystroke and still respects the session
   budget guard (Patch 0012). All three report on a granular 0-100 scale with
   a sub-component breakdown, not a single lump integer-out-of-10. */
function computeCompatMetrics(jdText, resumeLikeObject, masterProfile) {
  const det = computeAtsScore(jdText, resumeLikeObject);
  const tierBreakdown = breakdownByTier(det);
  const locked = extractLockedSections(masterProfile);
  const overlap = computeLockedOverlap(jdText, [...locked.skillLines, ...locked.certLines]);
  return { det, tierBreakdown, overlap };
}

function renderCompatGateHTML(metrics) {
  const { det, tierBreakdown, overlap } = metrics;
  const scoreLabel = det.scorable ? `${det.score100}/100` : "&mdash;";
  const tierRow = (label, t) =>
    `<div class="compat-tier-row"><span>${label}</span><span>${
      t.total ? `${t.matched}/${t.total} matched (${t.pct}%)` : "&mdash;"
    }</span></div>`;
  const overlapLines = overlap.items.length
    ? `<details class="compat-details"><summary>Which locked lines matched (${overlap.matchedCount}/${overlap.total})</summary>
        <ul class="compat-lines">${overlap.items
          .map(
            (i) =>
              `<li class="${i.matched ? "compat-line-yes" : "compat-line-no"}">${i.matched ? "✓" : "✕"} ${esc(
                i.line
              )}</li>`
          )
          .join("")}</ul></details>`
    : `<p class="muted xsmall">No locked skills/certs entries yet — add some in your Master Profile.</p>`;

  return `
    <div class="compat-gate">
      <div class="compat-gate-head"><span class="field-label">Fit check</span><span class="muted xsmall">Informational only &mdash; never blocks Tailor/Refine</span></div>
      <div class="compat-metric">
        <div class="compat-metric-head"><span>ATS keyword score</span><span class="compat-score">${scoreLabel}</span></div>
        ${
          det.scorable
            ? `${tierRow("Required", tierBreakdown.required)}${tierRow("Preferred", tierBreakdown.preferred)}${tierRow(
                "Generic",
                tierBreakdown.generic
              )}`
            : `<p class="muted xsmall">Not enough detail in this JD to score reliably yet.</p>`
        }
      </div>
      <div class="compat-metric">
        <div class="compat-metric-head"><span>Locked skills/certs overlap</span><span class="compat-score">${
          overlap.pct != null ? `${overlap.pct}%` : "&mdash;"
        }</span></div>
        ${overlapLines}
      </div>
      <div class="compat-metric">
        <div class="compat-metric-head"><span>Model gut-check</span><button class="btn btn-ghost btn-xs" id="compat-gutcheck-btn">Run quick fit check</button></div>
        <div id="compat-gutcheck-result"></div>
      </div>
    </div>`;
}

function renderGutcheckResult(json) {
  const dims = Array.isArray(json.dimensions) ? json.dimensions : [];
  return `
    <p class="muted small">${esc(json.overall_fit_summary || "")}</p>
    ${dims
      .map(
        (d) =>
          `<div class="compat-tier-row"><span>${esc(d.name || "")}</span><span>${
            d.score100 != null ? `${d.score100}/100` : "&mdash;"
          }</span></div>${d.note ? `<div class="muted xsmall compat-dim-note">${esc(d.note)}</div>` : ""}`
      )
      .join("")}`;
}

function wireCompatGate(host, jdText, masterProfile, applicationId) {
  const btn = host.querySelector("#compat-gutcheck-btn");
  if (!btn) return;
  btn.onclick = async () => {
    btn.disabled = true;
    btn.textContent = "Checking...";
    const resultHost = host.querySelector("#compat-gutcheck-result");
    try {
      const { json, usage, model } = await apiGutcheck({ jdText, masterProfile });
      await logUsage({ call_type: "gutcheck", application_id: applicationId ?? null, model, usage });
      resultHost.innerHTML = renderGutcheckResult(json);
    } catch (e) {
      resultHost.innerHTML = `<p class="muted xsmall">Couldn't run the fit check. ${esc(
        e.userFacing ? e.message : "Try again."
      )}</p>`;
      console.error(e);
    } finally {
      btn.disabled = false;
      btn.textContent = "Run quick fit check";
    }
  };
}

/* Pre-tailor: scored against the full (unfiltered) Master Profile — there's
   no tailored resume yet. Debounced on JD input (see wireAddCustom's caller
   in init()), never on every keystroke. */
let compatGatePreTailorTimer = null;
function scheduleCompatGatePreTailor() {
  clearTimeout(compatGatePreTailorTimer);
  compatGatePreTailorTimer = setTimeout(updateCompatGatePreTailor, 400);
}
async function updateCompatGatePreTailor() {
  const host = $("#compat-gate-host");
  if (!host) return;
  const jd = ($("#jd-input").value || "").trim();
  if (!jd) {
    host.innerHTML = "";
    return;
  }
  const masterProfile = await dbGetAll("master_profile");
  const fullVersion = buildFullProfileVersion(masterProfile);
  const metrics = computeCompatMetrics(jd, fullVersion, masterProfile);
  host.innerHTML = renderCompatGateHTML(metrics);
  wireCompatGate(host, jd, masterProfile, null);
}

/* Post-refine (and post-initial-tailor): scored against the ACTUAL tailored/
   refined resume content for this version, not the raw master profile —
   per spec, this must reflect what the model actually produced. */
async function updateCompatGatePostTailor(app) {
  const host = document.getElementById("compat-gate-post-host");
  if (!host) return;
  const v = versionByNumber(app, state.viewingVersion || app.current_version);
  const masterProfile = await dbGetAll("master_profile");
  const metrics = computeCompatMetrics(app.jd_text, v, masterProfile);
  host.innerHTML = renderCompatGateHTML(metrics);
  wireCompatGate(host, app.jd_text, masterProfile, app.id);
}

/*
  renderVersionStrip — version pills + (NEW) a [Compare] button when 2+ versions exist.
  ctx is 'tailor' or 'drawer' so the Compare button can be wired to the right app.
*/
function renderVersionStrip(app, activeNum, ctx) {
  if (!app.versions || app.versions.length < 2) return "";
  const pills = app.versions
    .map(
      (v) =>
        `<button class="ver-pill ${v.version_number === activeNum ? "active" : ""}" data-ver="${
          v.version_number
        }">v${v.version_number}</button>`
    )
    .join("");
  const restore =
    activeNum !== app.current_version
      ? `<button class="btn btn-ghost btn-xs" data-a="restore">Restore this version</button>`
      : "";
  return `<div class="version-strip" data-ctx="${ctx}" data-app="${app.id}">
    <div class="ver-pills">${pills}</div>
    <div class="ver-actions">
      ${restore}
      <button class="btn btn-ghost btn-xs" data-a="compare">Compare</button>
    </div>
  </div>`;
}

function wireTailorOutput(app, education, identity) {
  const host = $("#tailor-output");

  const refineBtn = host.querySelector("#refine-btn");
  if (refineBtn) refineBtn.onclick = () => handleRefineClick(app, education, identity);

  const dl = host.querySelector("#dl-pdf");
  if (dl) dl.onclick = () => handleDownloadPdf(app, identity, education);

  const copy = host.querySelector("#copy-text");
  if (copy) copy.onclick = () => copyResumeText(app);

  const applyBtn = host.querySelector("#apply-fields-btn");
  const applyPanel = host.querySelector("#apply-fields-panel");
  if (applyBtn && applyPanel)
    applyBtn.onclick = () => {
      const willShow = applyPanel.hidden;
      if (willShow) {
        applyPanel.innerHTML = renderApplyFields(app, identity, education);
        wireApplyFields(app, identity, education, applyPanel);
      }
      applyPanel.hidden = !willShow;
      applyBtn.textContent = willShow ? "Hide Application Fields" : "Application Fields";
    };

  // version strip
  const strip = host.querySelector(".version-strip");
  if (strip) wireVersionStrip(strip, app, (v) => {
    state.viewingVersion = v;
    renderTailorOutput(app, education, identity);
  });

  // promotion nudge
  const py = host.querySelector('[data-a="promo-yes"]');
  const pn = host.querySelector('[data-a="promo-not"]');
  if (py)
    py.onclick = async () => {
      const ce = app.custom_entries[0];
      const now = new Date().toISOString();
      await dbAdd("master_profile", {
        category: normalizeCategory(ce.category),
        title: ce.title,
        subtitle: ce.subtitle,
        bullets: ce.bullets,
        warnings: [],
        raw_input: "",
        created_at: now,
        updated_at: now,
      });
      $("#promo-nudge").innerHTML = `<span class="muted small">Added to your permanent profile.</span>`;
    };
  if (pn) pn.onclick = () => ($("#promo-nudge").style.display = "none");

  // Profile freshness: hint if the master profile changed since this version.
  updateFreshnessHint(app);

  // Compatibility gate: recompute against this version's actual content —
  // shown right after the initial tailor, and again after every Refine
  // (renderTailorOutput is re-run each time, so this always reflects
  // whichever version is currently being viewed).
  updateCompatGatePostTailor(app);
}

async function updateFreshnessHint(app) {
  const host = document.getElementById("freshness-host");
  if (!host) return;
  const v = versionByNumber(app, state.viewingVersion || app.current_version);
  if (!v || !v.profile_fingerprint) {
    host.innerHTML = "";
    return;
  }
  const cur = await currentProfileFingerprint();
  if (cur === v.profile_fingerprint) {
    host.innerHTML = "";
    return;
  }
  host.innerHTML = `<div class="freshness-hint">Your Master Profile has changed since this version was generated. <button class="btn btn-ghost btn-xs" id="freshness-retailor">Re-tailor with updates</button></div>`;
  const btn = document.getElementById("freshness-retailor");
  if (btn)
    btn.onclick = async () => {
      // "Re-tailor with updates" promises to refresh THIS application with the
      // current profile, not fork a new Past Applications entry. Route through
      // runFreshRetailorVersion so it lands as a new version on the same app,
      // the same way refine does, instead of through handleTailor (which always
      // creates a brand-new application record).
      const { identity, education } = await getIdentityEducation();
      btn.disabled = true;
      btn.textContent = "Re-tailoring...";
      try {
        await runFreshRetailorVersion(app, education, identity);
        state.viewingVersion = app.current_version;
        renderTailorOutput(app, education, identity);
      } catch (e) {
        showBanner(e.userFacing ? e.message : "Re-tailor failed. Try again.");
        console.error(e);
      }
    };
}

/* runFreshRetailorVersion — like runRefineVersion, but re-runs a full tailor pass
   (picking up current Master Profile content) instead of an instruction-based edit,
   and appends the result as a new version on the SAME application rather than
   creating a new one. */
async function runFreshRetailorVersion(app, education, identity) {
  const master = await dbGetAll("master_profile");
  const custom = app.custom_entries || [];
  let res = await apiTailor({ jdText: app.jd_text, masterProfile: master, customEntries: custom });
  if (res.stop_reason === "max_tokens") {
    res = await apiTailor({ jdText: app.jd_text, masterProfile: master, customEntries: custom, maxTokens: 8000 });
  }
  const { json, usage, model } = res;
  // Reuse the cached JD-parse result from the original tailor call (same JD
  // text, so no need to re-run the Haiku parse call) — absent on applications
  // created before Patch 0013, or if that original parse call failed.
  const extractedKeywords = app.jd_parsed && Array.isArray(app.jd_parsed.extracted_keywords) ? app.jd_parsed.extracted_keywords : [];
  attachAtsScore(json, app.jd_text, extractedKeywords);
  const customTitles = new Set(custom.map((c) => c.title));
  const masterTitles = new Set(master.filter((e) => e.title).map((e) => e.title));
  (json.sections || []).forEach((sec) =>
    (sec.entries || []).forEach((e) => {
      if (customTitles.has(e.title) && !masterTitles.has(e.title)) e.custom_only = true;
    })
  );
  annotateHallucinationFlags(json, master, custom);
  const now = new Date().toISOString();
  const cost = await logUsage({ call_type: "tailor", application_id: app.id, model, usage });
  const newNum = nextVersionNumber(app);
  const html = renderResumeHTML(json, identity, education);
  const versionObj = {
    version_number: newNum,
    created_at: now,
    source: "profile_refresh_retailor",
    edit_instruction: null,
    ...json,
    resume_html: html,
    profile_fingerprint: profileFingerprint(master),
    usage: { input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, cost_usd: cost },
  };
  app.versions.push(versionObj);
  app.current_version = newNum;
  app.updated_at = now;
  await dbPut("applications", app);
  return versionObj;
}

/* wireVersionStrip — shared by Tab 1 and drawer. onView(versionNumber) shows a version. */
function wireVersionStrip(strip, app, onView) {
  strip.querySelectorAll(".ver-pill").forEach((p) => {
    p.onclick = () => onView(parseInt(p.dataset.ver, 10));
  });
  const restore = strip.querySelector('[data-a="restore"]');
  if (restore)
    restore.onclick = async () => {
      const vnum = state.currentTab === "tailor" ? state.viewingVersion : state.drawerViewingVersion;
      await setCurrentVersion(app.id, vnum);
    };
  const compare = strip.querySelector('[data-a="compare"]');
  if (compare) compare.onclick = () => openComparisonEntry(app.id);
}

/* ---- Refine entry point: raw instruction -> Haiku reframe review, never straight to Sonnet ---- */
async function handleRefineClick(app, education, identity) {
  const input = $("#refine-input");
  const instruction = input.value.trim();
  if (!instruction) {
    showBanner("Please describe what you'd like to change.", "warn");
    return;
  }
  await openReframeCard(app, education, identity, instruction);
}

/* nextVersionNumber — the version number the next refine call would produce */
function nextVersionNumber(app) {
  return Math.max(...app.versions.map((v) => v.version_number)) + 1;
}

/* getReframeOverlay — lazily creates a body-level modal overlay so index.html stays untouched */
function getReframeOverlay() {
  let el = document.getElementById("reframe-overlay");
  if (!el) {
    el = document.createElement("div");
    el.id = "reframe-overlay";
    el.className = "modal-overlay";
    el.hidden = true;
    document.body.appendChild(el);
  }
  return el;
}

/* openReframeCard — runs the cheap Haiku reframe call, then renders the review card */
async function openReframeCard(app, education, identity, rawInstruction) {
  const overlay = getReframeOverlay();
  overlay.hidden = false;
  overlay.innerHTML = `<div class="modal reframe-modal">
    <div class="reframe-loading">
      <div class="spinner-dot"></div>
      <p class="muted small">Reframing your instruction...</p>
    </div>
  </div>`;
  try {
    const current = versionByNumber(app, app.current_version);
    const sectionHeadings = (current.sections || []).map((s) => s.heading);
    const entryTitles = (current.sections || []).flatMap((s) => (s.entries || []).map((e) => e.title));
    const { json, usage, model } = await apiReframe({
      rawInstruction,
      roleType: current.role_type,
      atsScore: current.ats_score,
      sectionHeadings,
      entryTitles,
    });
    await logUsage({ call_type: "refine_reframe", application_id: app.id, model, usage });
    renderReframeCard(app, education, identity, rawInstruction, json);
  } catch (e) {
    overlay.hidden = true;
    overlay.innerHTML = "";
    showBanner(e.userFacing ? e.message : "Couldn't process that instruction. Try again.", "danger");
    console.error(e);
  }
}

/* renderReframeCard — the review card UI: changes/unchanged/impact, editable instruction, Approve/Fork/Discard */
function renderReframeCard(app, education, identity, rawInstruction, reframe) {
  const overlay = getReframeOverlay();
  const hasNotes =
    reframe.confidence_notes && reframe.confidence_notes.trim().toLowerCase() !== "none";
  const changes = reframe.changes_summary || [];
  const unchanged = reframe.unchanged_summary || [];

  overlay.innerHTML = `
    <div class="modal reframe-modal">
      <div class="modal-topbar">
        <h3 class="modal-title">Refine Review</h3>
        <button class="icon-btn" data-a="discard" aria-label="Discard">✕</button>
      </div>

      <div class="reframe-section">
        <div class="mini-label">What will change</div>
        <ul class="reframe-list">${changes.map((c) => `<li>${esc(c)}</li>`).join("") || `<li class="muted">No changes summarized.</li>`}</ul>
      </div>

      <div class="reframe-section">
        <div class="mini-label">What stays the same</div>
        <ul class="reframe-list muted">${unchanged.map((c) => `<li>${esc(c)}</li>`).join("") || `<li>Not specified.</li>`}</ul>
      </div>

      <div class="reframe-section">
        <div class="mini-label">Estimated impact</div>
        <p class="muted small">${esc(reframe.estimated_impact || "")}</p>
      </div>

      <div class="reframe-section">
        <div class="mini-label">Reframed instruction (editable)</div>
        <textarea id="reframe-instruction-input" class="text-input reframe-textarea">${esc(
          reframe.reframed_instruction || rawInstruction
        )}</textarea>
      </div>

      ${hasNotes ? `<p class="reframe-confidence">${esc(reframe.confidence_notes)}</p>` : ""}

      <div id="fork-section" class="reframe-section" hidden>
        <div class="mini-label">Fork — second angle (editable)</div>
        <textarea id="fork-instruction-input" class="text-input reframe-textarea">${esc(
          reframe.reframed_instruction || rawInstruction
        )}</textarea>
      </div>

      <div id="reframe-default-actions" class="modal-actions reframe-actions">
        <button id="reframe-approve" class="btn btn-primary">Approve — Run as v${nextVersionNumber(app)}</button>
        <button id="reframe-fork" class="btn btn-secondary">Fork — Run as separate angle</button>
        <button id="reframe-discard" class="btn btn-ghost">Discard</button>
      </div>
      <div id="reframe-fork-actions" class="modal-actions reframe-actions" hidden>
        <button id="reframe-fork-run" class="btn btn-primary">Run Both Angles</button>
        <button id="reframe-fork-cancel" class="btn btn-ghost">Cancel Fork</button>
      </div>
    </div>`;

  wireReframeCard(app, education, identity, rawInstruction);
}

function wireReframeCard(app, education, identity, rawInstruction) {
  const overlay = getReframeOverlay();

  const discard = () => {
    overlay.hidden = true;
    overlay.innerHTML = "";
    // raw instruction remains in #refine-input untouched, per spec
  };
  overlay.querySelectorAll('[data-a="discard"]').forEach((b) => (b.onclick = discard));
  $("#reframe-discard").onclick = discard;

  $("#reframe-approve").onclick = async () => {
    const finalInstruction = $("#reframe-instruction-input").value.trim();
    if (!finalInstruction) {
      showBanner("Instruction can't be empty.", "warn");
      return;
    }
    const btn = $("#reframe-approve");
    const originalLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Running...";
    try {
      await runRefineVersion(app, education, identity, finalInstruction);
      overlay.hidden = true;
      overlay.innerHTML = "";
      $("#refine-input").value = "";
      state.viewingVersion = app.current_version;
      renderTailorOutput(app, education, identity);
    } catch (e) {
      showBanner(e.userFacing ? e.message : "The AI returned an unexpected format. Try again or simplify the input.");
      console.error(e);
      btn.disabled = false;
      btn.textContent = originalLabel;
    }
  };

  $("#reframe-fork").onclick = () => {
    $("#fork-section").hidden = false;
    $("#reframe-default-actions").hidden = true;
    $("#reframe-fork-actions").hidden = false;
  };

  $("#reframe-fork-cancel").onclick = () => {
    $("#fork-section").hidden = true;
    $("#reframe-default-actions").hidden = false;
    $("#reframe-fork-actions").hidden = true;
  };

  $("#reframe-fork-run").onclick = async () => {
    const instrA = $("#reframe-instruction-input").value.trim();
    const instrB = $("#fork-instruction-input").value.trim();
    if (!instrA || !instrB) {
      showBanner("Both angles need an instruction.", "warn");
      return;
    }
    const btn = $("#reframe-fork-run");
    btn.disabled = true;
    btn.textContent = "Running both...";
    try {
      const vA = await runRefineVersion(app, education, identity, instrA);
      const vB = await runRefineVersion(app, education, identity, instrB);
      overlay.hidden = true;
      overlay.innerHTML = "";
      $("#refine-input").value = "";
      state.viewingVersion = app.current_version;
      renderTailorOutput(app, education, identity);
      await openComparisonPanel(app, vA.version_number, vB.version_number);
    } catch (e) {
      showBanner(e.userFacing ? e.message : "One of the fork angles failed. Try again.");
      console.error(e);
      btn.disabled = false;
      btn.textContent = "Run Both Angles";
    }
  };
}

/* runRefineVersion — the actual Sonnet refine call + version bookkeeping.
   Takes an already-decided instruction (from the reframe card), never the raw one.
   Mutates and persists `app` in place; called twice sequentially for Fork. */
async function runRefineVersion(app, education, identity, instruction) {
  const master = await dbGetAll("master_profile");
  const current = versionByNumber(app, app.current_version);
  let res = await apiRefine({
    jdText: app.jd_text,
    currentVersion: current,
    editInstruction: instruction,
    masterProfile: master,
    customEntries: app.custom_entries || [],
  });
  if (res.stop_reason === "max_tokens") {
    res = await apiRefine({
      jdText: app.jd_text,
      currentVersion: current,
      editInstruction: instruction,
      masterProfile: master,
      customEntries: app.custom_entries || [],
      maxTokens: 8000,
    });
  }
  const { json, usage, model } = res;
  // Reuse the cached JD-parse result — same JD text as the original tailor call.
  const extractedKeywords = app.jd_parsed && Array.isArray(app.jd_parsed.extracted_keywords) ? app.jd_parsed.extracted_keywords : [];
  attachAtsScore(json, app.jd_text, extractedKeywords);
  const customTitles = new Set((app.custom_entries || []).map((c) => c.title));
  const masterTitles = new Set(master.filter((e) => e.title).map((e) => e.title));
  (json.sections || []).forEach((sec) =>
    (sec.entries || []).forEach((e) => {
      if (customTitles.has(e.title) && !masterTitles.has(e.title)) e.custom_only = true;
    })
  );
  annotateHallucinationFlags(json, master, app.custom_entries || []);
  const now = new Date().toISOString();
  const cost = await logUsage({ call_type: "refine", application_id: app.id, model, usage });
  const newNum = nextVersionNumber(app);
  const html = renderResumeHTML(json, identity, education);
  const versionObj = {
    version_number: newNum,
    created_at: now,
    source: "refine",
    edit_instruction: instruction,
    ...json,
    resume_html: html,
    profile_fingerprint: profileFingerprint(master),
    usage: { input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, cost_usd: cost },
  };
  app.versions.push(versionObj);
  app.current_version = newNum;
  app.updated_at = now;
  await dbPut("applications", app);
  return versionObj;
}

/* setCurrentVersion — the existing logic the Compare panel's Use buttons call */
async function setCurrentVersion(appId, versionNumber) {
  const app = await dbGet("applications", appId);
  app.current_version = versionNumber;
  app.updated_at = new Date().toISOString();
  await dbPut("applications", app);
  const { identity, education } = await getIdentityEducation();
  if (state.currentTab === "tailor" && state.activeAppId === appId) {
    state.viewingVersion = versionNumber;
    renderTailorOutput(app, education, identity);
  }
  if (state.currentTab === "applications") {
    renderApplications();
    if (state.drawerAppId === appId) openAppDrawer(appId);
  }
}

async function handleDownloadPdf(app, identity, education) {
  const v = versionByNumber(app, state.viewingVersion || app.current_version);
  const fname = `${(v.role_type || "resume").replace(/[^a-z0-9]+/gi, "_")}_Exam_Pole.pdf`;
  const result = generateResumePDF(v, fname, identity, education);
  if (result.fitSucceeded) return;
  // recut path
  showBanner("Resume is slightly long, recutting to fit one page...", "warn");
  try {
    const master = await dbGetAll("master_profile");
    const { json, usage, model } = await apiPageFitRecut({
      jdText: app.jd_text,
      currentVersion: v,
      wordsToCut: result.overflowWords,
      masterProfile: master,
      customEntries: app.custom_entries || [],
    });
    attachAtsScore(json, app.jd_text);
    const now = new Date().toISOString();
    const cost = await logUsage({ call_type: "page_fit_recut", application_id: app.id, model, usage });
    const newNum = Math.max(...app.versions.map((x) => x.version_number)) + 1;
    const html = renderResumeHTML(json, identity, education);
    app.versions.push({
      version_number: newNum,
      created_at: now,
      source: "page_fit_recut",
      edit_instruction: null,
      ...json,
      resume_html: html,
      profile_fingerprint: profileFingerprint(master),
      usage: { input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, cost_usd: cost },
    });
    app.current_version = newNum;
    await dbPut("applications", app);
    const retry = generateResumePDF(json, fname, identity, education);
    if (!retry.fitSucceeded) {
      showBanner(
        "Unable to fit this resume on one page automatically. The full content is preserved below, consider trimming a bullet manually or re-tailoring with a more specific job description."
      );
    }
    state.viewingVersion = newNum;
    renderTailorOutput(app, education, identity);
  } catch (e) {
    showBanner(
      "Unable to fit this resume on one page automatically. The full content is preserved below, consider trimming a bullet manually or re-tailoring with a more specific job description."
    );
    console.error(e);
  }
}

function extractBullets(version) {
  const out = [];
  (version.sections || []).forEach((s) => (s.entries || []).forEach((e) => out.push(...(e.bullets || []))));
  return out;
}
function copyResumeText(app) {
  const v = versionByNumber(app, state.viewingVersion || app.current_version);
  const lines = [];
  if (v.summary) lines.push(v.summary, "");
  (v.sections || []).forEach((s) => {
    lines.push(s.heading);
    (s.entries || []).forEach((e) => {
      lines.push(`${e.title} | ${e.subtitle}`);
      (e.bullets || []).forEach((b) => lines.push(`• ${b}`));
    });
    lines.push("");
  });
  navigator.clipboard.writeText(lines.join("\n")).then(
    () => showBanner("Resume text copied.", "success"),
    () => showBanner("Could not copy to clipboard.")
  );
}

/* ===================== Tab 1: add job-specific content ===================== */
function wireAddCustom() {
  $("#add-custom-link").onclick = (e) => {
    e.preventDefault();
    const host = $("#custom-stage-host");
    host.innerHTML = `
      <div class="stage-card">
        <div class="field-label">Describe job-specific content</div>
        <textarea id="custom-raw" class="text-input" placeholder="Describe a project, role, or detail true for this application only..."></textarea>
        <div class="stage-actions">
          <button class="btn btn-ghost" id="custom-cancel">Cancel</button>
          <button class="btn btn-primary" id="custom-parse">Parse</button>
        </div>
      </div>`;
    $("#custom-cancel").onclick = () => (host.innerHTML = "");
    $("#custom-parse").onclick = async () => {
      const raw = $("#custom-raw").value.trim();
      if (!raw) {
        showBanner("Describe the content before parsing.", "warn");
        return;
      }
      const btn = $("#custom-parse");
      btn.disabled = true;
      btn.textContent = "Parsing...";
      try {
        const { json, usage, model } = await apiProfileParse(raw);
        await logUsage({ call_type: "profile_parse", application_id: null, model, usage });
        renderStagingCard(host, json, {
          allowCustom: true,
          onCommit: (entry, dest) => {
            entry.category = normalizeCategory(entry.category);
            if (dest === "custom") {
              state.pendingCustom.push(entry);
              renderPendingCustom();
            } else {
              const now = new Date().toISOString();
              dbAdd("master_profile", { ...entry, warnings: [], raw_input: raw, created_at: now, updated_at: now });
              showBanner("Added to your permanent profile.", "success");
            }
            host.innerHTML = "";
          },
          onCancel: () => {},
        });
      } catch (e) {
        showBanner(e.userFacing ? e.message : "The AI returned an unexpected format. Try again or simplify the input.");
      } finally {
        btn.disabled = false;
        btn.textContent = "Parse";
      }
    };
  };
}

function renderPendingCustom() {
  const host = $("#pending-custom-list");
  if (!state.pendingCustom.length) {
    host.innerHTML = "";
    return;
  }
  host.innerHTML =
    `<div class="mini-label">Job-specific additions for this application</div>` +
    state.pendingCustom
      .map(
        (c, i) =>
          `<div class="pending-chip"><span class="custom-pill">Job-Specific</span> ${esc(
            c.title
          )} <button data-i="${i}" class="chip-x">✕</button></div>`
      )
      .join("");
  host.querySelectorAll(".chip-x").forEach((b) => {
    b.onclick = () => {
      state.pendingCustom.splice(parseInt(b.dataset.i, 10), 1);
      renderPendingCustom();
    };
  });
}

/* ===================== Tab 2: Past Applications ===================== */
const OUTCOME_STATUSES = ["no_response", "rejected", "interview", "offer"];
const OUTCOME_LABELS = { no_response: "No response", rejected: "Rejected", interview: "Interview", offer: "Offer" };

async function renderApplications() {
  const apps = await dbGetAll("applications");
  const q = ($("#apps-search").value || "").toLowerCase();
  const list = $("#apps-list");
  const filtered = apps
    .filter(
      (a) =>
        !q ||
        (a.company || "").toLowerCase().includes(q) ||
        (a.job_title || "").toLowerCase().includes(q)
    )
    .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));

  if (!filtered.length) {
    list.innerHTML = `<p class="muted small">No applications yet. Tailor a resume to get started.</p>`;
    return;
  }

  list.innerHTML = filtered
    .map((a) => {
      const v = a.versions.find((x) => x.version_number === a.current_version) || a.versions[0];
      const score = v.ats_score;
      const scoreLabel = score == null ? "&mdash;" : `${score}/10`;
      const badge = score == null ? "warn" : score >= 7 ? "success" : score >= 5 ? "warn" : "danger";
      const verCount = a.versions.length > 1 ? `<span class="ver-count">${a.versions.length} versions</span>` : "";
      const companyBits = [a.company, new Date(a.created_at).toLocaleDateString()].filter(Boolean).join(" · ");
      const outcome = migrateApplicationOutcome(a).outcome;
      return `<div class="app-row" data-id="${a.id}">
        <div class="app-row-main">
          <div class="app-row-title">${esc(a.job_title || v.role_type || "Untitled")} ${verCount}</div>
          <div class="app-row-sub muted small">${esc(companyBits)}</div>
        </div>
        <span class="outcome-badge outcome-${outcome.status}">${OUTCOME_LABELS[outcome.status]}</span>
        <span class="ats-badge ats-${badge}">${scoreLabel}</span>
        <button class="btn btn-ghost btn-xs" data-a="view">View</button>
        <button class="btn btn-ghost btn-xs" data-a="del">Delete</button>
      </div>`;
    })
    .join("");

  list.querySelectorAll(".app-row").forEach((row) => {
    const id = parseInt(row.dataset.id, 10);
    row.querySelector('[data-a="view"]').onclick = () => openAppDrawer(id);
    row.querySelector('[data-a="del"]').onclick = async () => {
      const ok = await confirmDialog("Delete application", "This permanently removes this application and all its versions.");
      if (ok) {
        await dbDelete("applications", id);
        renderApplications();
      }
    };
  });
}

async function openAppDrawer(appId) {
  const app = migrateApplicationOutcome(await dbGet("applications", appId));
  state.drawerAppId = appId;
  // Reset if the carried-over version number doesn't exist in THIS application.
  if (!app.versions.some((x) => x.version_number === state.drawerViewingVersion)) {
    state.drawerViewingVersion = app.current_version;
  }
  const { identity, education } = await getIdentityEducation();
  const vnum = state.drawerViewingVersion;
  const v = app.versions.find((x) => x.version_number === vnum) || app.versions[0];
  const outcome = app.outcome;

  $("#app-drawer-content").innerHTML = `
    <div class="drawer-head">
      <h3>${esc(app.job_title || v.role_type || "Application")}</h3>
      <button class="icon-btn" id="drawer-close">✕</button>
    </div>
    ${renderVersionStrip(app, vnum, "drawer")}
    <div class="resume-preview">${v.resume_html || renderResumeHTML(v, identity, education)}</div>
    <div class="action-row">
      <button class="btn btn-ghost" id="retailor">Re-tailor with this JD</button>
      <button class="btn btn-ghost" id="export-one">Export This Application</button>
    </div>
    <div class="outcome-section">
      <div class="field-label">Outcome</div>
      <div class="outcome-form">
        <select id="outcome-status" class="text-input">
          ${OUTCOME_STATUSES.map((s) => `<option value="${s}" ${s === outcome.status ? "selected" : ""}>${OUTCOME_LABELS[s]}</option>`).join("")}
        </select>
        <input id="outcome-applied-at" type="date" class="text-input" value="${outcome.applied_at ? outcome.applied_at.slice(0, 10) : ""}" />
        <textarea id="outcome-notes" class="text-input" placeholder="Notes (optional)">${esc(outcome.notes || "")}</textarea>
        <button class="btn btn-ghost btn-xs" id="outcome-save">Save outcome</button>
      </div>
      <p class="muted xsmall" id="outcome-updated">${outcome.last_updated ? "Last updated " + new Date(outcome.last_updated).toLocaleDateString() : "Not yet logged"}</p>
    </div>`;

  $("#app-drawer").hidden = false;
  $("#drawer-close").onclick = () => {
    $("#app-drawer").hidden = true;
    state.drawerViewingVersion = null;
  };
  const strip = $("#app-drawer-content .version-strip");
  if (strip)
    wireVersionStrip(strip, app, (n) => {
      state.drawerViewingVersion = n;
      openAppDrawer(appId);
    });
  $("#retailor").onclick = () => {
    $("#jd-input").value = app.jd_text;
    $("#app-drawer").hidden = true;
    switchTab("tailor");
  };
  $("#export-one").onclick = () => {
    downloadJson(
      { export_version: 1, exported_at: new Date().toISOString(), application: app },
      `application_${appId}.json`
    );
  };
  $("#outcome-save").onclick = async () => {
    const appliedAt = $("#outcome-applied-at").value;
    app.outcome = {
      status: $("#outcome-status").value,
      applied_at: appliedAt ? new Date(appliedAt).toISOString() : null,
      last_updated: new Date().toISOString(),
      notes: $("#outcome-notes").value.trim(),
    };
    await dbPut("applications", app);
    $("#outcome-updated").textContent = "Last updated " + new Date(app.outcome.last_updated).toLocaleDateString();
    renderApplications();
  };
}

/* ATS score vs. logged outcome, across every application — the beginning of
   checking whether the deterministic/model-blended score actually predicts
   anything, rather than just trusting it because it's the only number on offer. */
async function openOutcomesDrawer() {
  const apps = (await dbGetAll("applications")).map(migrateApplicationOutcome);
  const buckets = {};
  OUTCOME_STATUSES.forEach((s) => (buckets[s] = { count: 0, scoreSum: 0, scoreCount: 0 }));
  apps.forEach((a) => {
    const v = a.versions.find((x) => x.version_number === a.current_version) || a.versions[0];
    const score = v && v.ats_score;
    const b = buckets[a.outcome.status] || buckets.no_response;
    b.count++;
    if (score != null) {
      b.scoreSum += score;
      b.scoreCount++;
    }
  });
  const summaryRows = OUTCOME_STATUSES.map((s) => {
    const b = buckets[s];
    const avg = b.scoreCount ? (b.scoreSum / b.scoreCount).toFixed(1) : "&mdash;";
    return `<div class="cost-row"><span>${OUTCOME_LABELS[s]}</span><span>${b.count} application${b.count === 1 ? "" : "s"}</span><span>avg ATS ${avg}</span></div>`;
  }).join("");

  const appRows = apps
    .slice()
    .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))
    .map((a) => {
      const v = a.versions.find((x) => x.version_number === a.current_version) || a.versions[0];
      const scoreLabel = v && v.ats_score != null ? `${v.ats_score}/10` : "&mdash;";
      return `<div class="cost-row"><span>${esc(a.company || a.job_title || "Untitled")}</span><span>${scoreLabel}</span><span>${OUTCOME_LABELS[a.outcome.status]}</span></div>`;
    })
    .join("");

  $("#outcomes-drawer-content").innerHTML = `
    <div class="drawer-head"><h3>Outcomes</h3><button class="icon-btn" id="outcomes-close">✕</button></div>
    <div class="cost-table">${summaryRows}</div>
    <p class="muted xsmall" style="margin-top:16px;">Average ATS score per outcome bucket, across all logged applications. Not enough data yet to draw conclusions from a handful of applications, but this is where that signal will show up as more get logged.</p>
    <div class="field-label" style="margin-top:16px;">By application</div>
    <div class="cost-table">${appRows || '<p class="muted small">No applications yet.</p>'}</div>`;
  $("#outcomes-drawer").hidden = false;
  $("#outcomes-close").onclick = () => ($("#outcomes-drawer").hidden = true);
}

/* ===================== Tab 3: Master Profile ===================== */
const CAT_ORDER = ["identity", "education", "skills", "certifications", "project", "experience", "leadership", "academic_lab"];
const CAT_LABELS = {
  identity: "Identity",
  education: "Education",
  skills: "Skills",
  certifications: "Certifications",
  project: "Projects",
  experience: "Experience",
  leadership: "Leadership & Governance",
  academic_lab: "Academic Labs",
};

/* Master Profile "last updated" — max(entry.updated_at) across all entries.
   Investigated as part of Patch 0015 (see patch_notes/README.md): the
   Preview drawer reads live from dbGetAll on every open (no caching layer in
   the JS), so an apparent "stale preview" is most likely IndexedDB being
   scoped per browser origin (e.g. editing from file:// vs. a deployed URL are
   separate databases), not a code bug. This surfaces the actual data so
   staleness is falsifiable at a glance instead of a vague impression. */
function masterProfileLastUpdated(entries) {
  const stamps = (entries || [])
    .map((e) => e.updated_at || e.created_at)
    .filter(Boolean)
    .map((s) => new Date(s).getTime())
    .filter((t) => !Number.isNaN(t));
  return stamps.length ? new Date(Math.max(...stamps)).toISOString() : null;
}

/* Full, unfiltered preview of the current Master Profile — no model call, no
   selection. Reuses renderResumeHTML (no second rendering path) but skips the
   strategy-card/ATS-block wrapper renderTailorOutput adds, since there's no
   JD to score against here. */
async function openProfilePreviewDrawer() {
  const [masterProfile, { identity, education }] = await Promise.all([dbGetAll("master_profile"), getIdentityEducation()]);
  const fullVersion = buildFullProfileVersion(masterProfile);
  const html = renderResumeHTML(fullVersion, identity, education);
  const lastUpdated = masterProfileLastUpdated(masterProfile);
  const lastUpdatedLine = lastUpdated
    ? `<p class="muted xsmall">Master Profile last updated: ${new Date(lastUpdated).toLocaleString()} (${timeAgo(lastUpdated)})</p>`
    : `<p class="muted xsmall">Master Profile last updated: unknown (no entries have a timestamp)</p>`;
  $("#profile-preview-drawer-content").innerHTML = `
    <div class="drawer-head">
      <h3>Full Master Profile Preview</h3>
      <button class="icon-btn" id="profile-preview-close">✕</button>
    </div>
    <p class="muted small">Every entry currently in your Master Profile, unfiltered — no job description, no selection, no AI call. A good moment to spot anything stale or redundant before tailoring against a real posting.</p>
    ${lastUpdatedLine}
    <div class="resume-preview">${html}</div>
    <div class="action-row">
      <button id="dl-full-profile-pdf" class="btn btn-primary">Download Full Profile PDF</button>
    </div>`;
  $("#profile-preview-drawer").hidden = false;
  $("#profile-preview-close").onclick = () => ($("#profile-preview-drawer").hidden = true);
  $("#dl-full-profile-pdf").onclick = () => {
    // Deliberately NOT generateResumePDF/handleDownloadPdf: that path's
    // doesn't-fit-one-page fallback calls apiPageFitRecut (a real API call),
    // which makes no sense here (there's no JD to recut against) and would
    // violate "zero API calls" for this feature the moment the full,
    // unfiltered profile runs past one page — which it almost always will.
    // renderAtSettings still gets the real bug-0002 pagination fix
    // (checkPage/addPage); we just save whatever page count results instead
    // of trying to shrink everything down to one page.
    const doc = renderAtSettings(fullVersion, SHRINK_STEPS[0], identity, education);
    doc.save("Exam_Pole_Full_Master_Profile.pdf");
  };
}

/* ===================== Master Profile Version History drawer (Patch 0015) =====================
   Lists every snapshot in master_profile_versions, newest first. Clicking one
   opens a read-only preview (reusing buildFullProfileVersion + renderResumeHTML
   — same rendering path as the live Full Profile Preview, no second one) with
   a "Restore this version" action. */
async function openVersionHistoryDrawer() {
  const versions = await dbGetAll("master_profile_versions");
  const sorted = versions.slice().sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  const host = $("#version-history-drawer-content");
  host.innerHTML = `
    <div class="drawer-head">
      <h3>Master Profile Version History</h3>
      <button class="icon-btn" id="version-history-close">✕</button>
    </div>
    <p class="muted small">A snapshot is saved every time you confirm edits or restore an older version. Capped at the last ${MASTER_PROFILE_VERSION_CAP} snapshots (oldest pruned).</p>
    <div class="cost-table">
      ${
        sorted.length
          ? sorted
              .map(
                (v) => `<div class="cost-row version-history-row" data-id="${v.id}">
                  <span>${new Date(v.timestamp).toLocaleString()}</span>
                  <span>${esc(v.label || "")}</span>
                  <button class="btn btn-ghost btn-xs" data-a="view">View</button>
                </div>`
              )
              .join("")
          : `<p class="muted small">No snapshots yet — one is saved the first time you confirm an edit.</p>`
      }
    </div>`;
  $("#version-history-drawer").hidden = false;
  $("#version-history-close").onclick = () => ($("#version-history-drawer").hidden = true);
  host.querySelectorAll(".version-history-row").forEach((row) => {
    const id = parseInt(row.dataset.id, 10);
    row.querySelector('[data-a="view"]').onclick = () => openVersionSnapshotPreview(id);
  });
}

async function openVersionSnapshotPreview(versionId) {
  const snapshot = await dbGet("master_profile_versions", versionId);
  if (!snapshot) return;
  const { identity, education } = await getIdentityEducation();
  const fullVersion = buildFullProfileVersion(snapshot.entries);
  const html = renderResumeHTML(fullVersion, identity, education);
  const host = $("#version-history-drawer-content");
  host.innerHTML = `
    <div class="drawer-head">
      <h3>Snapshot: ${esc(snapshot.label || "")}</h3>
      <button class="icon-btn" id="version-history-close">✕</button>
    </div>
    <p class="muted small">${new Date(snapshot.timestamp).toLocaleString()} &middot; read-only preview, not the live profile.</p>
    <div class="resume-preview">${html}</div>
    <div class="action-row">
      <button class="btn btn-ghost" id="version-history-back">&larr; Back to list</button>
      <button class="btn btn-danger" id="version-history-restore">Restore this version</button>
    </div>`;
  $("#version-history-close").onclick = () => ($("#version-history-drawer").hidden = true);
  $("#version-history-back").onclick = () => openVersionHistoryDrawer();
  $("#version-history-restore").onclick = async () => {
    const ok = await confirmDialog(
      "Restore this version",
      "This will replace your current Master Profile with this older snapshot. Your current profile is saved as a new snapshot first, so this can always be undone by restoring again. Continue?"
    );
    if (!ok) return;
    const btn = $("#version-history-restore");
    btn.disabled = true;
    btn.textContent = "Restoring...";
    try {
      await restoreMasterProfileVersion(versionId);
      $("#version-history-drawer").hidden = true;
      showBanner("Master Profile restored to the selected version.", "success");
      if (state.currentTab === "profile") renderProfile();
    } catch (e) {
      showBanner("Restore failed partway through — your previous data was restored.", "danger");
      console.error(e);
      btn.disabled = false;
      btn.textContent = "Restore this version";
    }
  };
}

async function renderProfile() {
  const liveEntries = await dbGetAll("master_profile");
  const host = $("#profile-list");
  const stagedCount = state.profileStaged.size;
  let html = "";
  for (const cat of CAT_ORDER) {
    const group = liveEntries.filter((e) => e.category === cat);
    if (!group.length) continue;
    html += `<div class="profile-group"><div class="r-heading">${CAT_LABELS[cat]}</div>`;
    group.forEach((live) => {
      const isPending = state.profileStaged.has(live.id);
      const e = withStagedPatch(live);
      html += `<div class="profile-entry ${isPending ? "profile-entry-pending" : ""}" data-id="${e.id}">
        <div class="profile-entry-head">
          <span class="pe-title">${esc(e.title)}${isPending ? '<span class="pending-badge" title="Staged — not yet saved to your permanent profile">Unsaved edit</span>' : ""}</span>
          <span class="pe-actions">
            <button class="btn btn-ghost btn-xs" data-a="edit">Edit</button>
            <button class="btn btn-ghost btn-xs" data-a="del">✕</button>
          </span>
        </div>
        ${e.subtitle ? `<div class="pe-sub muted small">${esc(e.subtitle)}</div>` : ""}
        <ul class="pe-bullets">${(e.bullets || []).map((b) => `<li>${esc(b)}</li>`).join("")}</ul>
      </div>`;
    });
    html += `</div>`;
  }
  host.innerHTML = html;

  host.querySelectorAll(".profile-entry").forEach((row) => {
    const id = parseInt(row.dataset.id, 10);
    row.querySelector('[data-a="edit"]').onclick = () => openProfileEdit(id);
    row.querySelector('[data-a="del"]').onclick = async () => {
      const ok = await confirmDialog("Delete entry", "Remove this entry from your permanent profile?");
      if (ok) {
        await dbDelete("master_profile", id);
        state.profileStaged.delete(id);
        renderProfile();
      }
    };
  });

  renderConfirmSaveBar(stagedCount);
}

/* The one explicit commit point for staged inline edits — see
   confirmSaveMasterProfile in the IndexedDB section above. */
function renderConfirmSaveBar(stagedCount) {
  const host = $("#profile-confirm-save-host");
  if (!host) return;
  if (!stagedCount) {
    host.innerHTML = "";
    return;
  }
  host.innerHTML = `
    <div class="confirm-save-bar">
      <span>${stagedCount} unsaved ${stagedCount === 1 ? "edit" : "edits"} staged.</span>
      <button class="btn btn-ghost btn-xs" id="discard-staged">Discard</button>
      <button class="btn btn-primary btn-xs" id="confirm-save-profile">Confirm &amp; Save Master Profile</button>
    </div>`;
  $("#discard-staged").onclick = () => {
    state.profileStaged = new Map();
    renderProfile();
  };
  $("#confirm-save-profile").onclick = async () => {
    const btn = $("#confirm-save-profile");
    btn.disabled = true;
    btn.textContent = "Saving...";
    try {
      const count = await confirmSaveMasterProfile();
      showBanner(`Saved ${count} ${count === 1 ? "change" : "changes"} to your Master Profile.`, "success");
      renderProfile();
    } catch (e) {
      showBanner("Couldn't save your Master Profile changes. Try again.");
      console.error(e);
      btn.disabled = false;
      btn.textContent = "Confirm & Save Master Profile";
    }
  };
}

/* Applies any staged patch on top of the live entry, for display and for
   pre-filling the edit form (so re-opening an already-staged entry shows the
   pending edit, not the stale live copy). */
function withStagedPatch(entry) {
  const patch = state.profileStaged.get(entry.id);
  return patch ? { ...entry, ...patch } : entry;
}

async function openProfileEdit(id) {
  const live = await dbGet("master_profile", id);
  const e = withStagedPatch(live);
  const host = $("#profile-stage-host");
  host.innerHTML = `
    <div class="stage-card">
      <div class="field-label">Edit entry</div>
      <p class="muted xsmall">Changes stage here until you click "Confirm & Save Master Profile" below — nothing is written to your permanent profile yet.</p>
      <label class="mini-label">Title</label>
      <input class="text-input" id="pe-title" value="${esc(e.title)}" />
      <label class="mini-label">Subtitle</label>
      <input class="text-input" id="pe-sub" value="${esc(e.subtitle || "")}" />
      <label class="mini-label">Bullets (one per line)</label>
      <textarea class="text-input stage-bullets" id="pe-bul">${esc((e.bullets || []).join("\n"))}</textarea>
      <label class="mini-label">Warnings (one per line)</label>
      <textarea class="text-input" id="pe-warn">${esc((e.warnings || []).join("\n"))}</textarea>
      <div class="stage-actions">
        <button class="btn btn-ghost" id="pe-cancel">Cancel</button>
        <button class="btn btn-primary" id="pe-save">Stage changes</button>
      </div>
    </div>`;
  host.scrollIntoView({ behavior: "smooth" });
  $("#pe-cancel").onclick = () => (host.innerHTML = "");
  $("#pe-save").onclick = () => {
    const patch = {
      title: $("#pe-title").value.trim(),
      subtitle: normalizeDateRange($("#pe-sub").value.trim()),
      bullets: $("#pe-bul").value.split("\n").map((x) => x.trim()).filter(Boolean),
      warnings: $("#pe-warn").value.split("\n").map((x) => x.trim()).filter(Boolean),
    };
    state.profileStaged.set(id, patch);
    host.innerHTML = "";
    renderProfile();
  };
}

function wireAddEntry() {
  $("#add-entry-btn").onclick = () => {
    const host = $("#profile-stage-host");
    host.innerHTML = `
      <div class="stage-card">
        <div class="field-label">Describe the new entry</div>
        <textarea id="prof-raw" class="text-input" placeholder="Describe a project, job, cert, or role in your own words..."></textarea>
        <div class="stage-actions">
          <button class="btn btn-ghost" id="prof-cancel">Cancel</button>
          <button class="btn btn-primary" id="prof-parse">Parse</button>
        </div>
      </div>`;
    host.scrollIntoView({ behavior: "smooth" });
    $("#prof-cancel").onclick = () => (host.innerHTML = "");
    $("#prof-parse").onclick = async () => {
      const raw = $("#prof-raw").value.trim();
      if (!raw) {
        showBanner("Describe the entry before parsing.", "warn");
        return;
      }
      const btn = $("#prof-parse");
      btn.disabled = true;
      btn.textContent = "Parsing...";
      try {
        const { json, usage, model } = await apiProfileParse(raw);
        await logUsage({ call_type: "profile_parse", application_id: null, model, usage });
        renderStagingCard(host, json, {
          allowCustom: false,
          onCommit: async (entry) => {
            entry.category = normalizeCategory(entry.category);
            const now = new Date().toISOString();
            await dbAdd("master_profile", {
              ...entry,
              warnings: [],
              raw_input: raw,
              created_at: now,
              updated_at: now,
            });
            host.innerHTML = "";
            renderProfile();
            showBanner("Entry added to your permanent profile.", "success");
          },
        });
      } catch (e) {
        showBanner(e.userFacing ? e.message : "The AI returned an unexpected format. Try again or simplify the input.");
      } finally {
        btn.disabled = false;
        btn.textContent = "Parse";
      }
    };
  };
}

/* ===================== Backup / Export / Import ===================== */
function downloadJson(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
async function exportAllData() {
  const [mp, apps, logs] = await Promise.all([
    dbGetAll("master_profile"),
    dbGetAll("applications"),
    dbGetAll("api_usage_log"),
  ]);
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  downloadJson(
    { export_version: 1, exported_at: new Date().toISOString(), master_profile: mp, applications: apps, api_usage_log: logs },
    `resume_demo_backup_${stamp}.json`
  );
}
async function importAllData(json) {
  if (json.export_version !== 1) {
    showBanner("This file doesn't look like a valid backup. No changes were made.");
    return;
  }
  const ok = await confirmDialog(
    "Import backup",
    "This will replace all current Master Profile entries, applications, and usage history. This cannot be undone. Continue?"
  );
  if (!ok) return;
  const priorBackup = {
    master_profile: await dbGetAll("master_profile"),
    applications: await dbGetAll("applications"),
    api_usage_log: await dbGetAll("api_usage_log"),
  };
  try {
    await Promise.all([dbClear("master_profile"), dbClear("applications"), dbClear("api_usage_log")]);
    for (const r of json.master_profile || []) await dbPut("master_profile", r);
    for (const r of json.applications || []) await dbPut("applications", r);
    for (const r of json.api_usage_log || []) await dbPut("api_usage_log", r);
  } catch (e) {
    console.error("Import failed partway through, restoring prior data:", e);
    await Promise.all([dbClear("master_profile"), dbClear("applications"), dbClear("api_usage_log")]);
    for (const r of priorBackup.master_profile) await dbPut("master_profile", r);
    for (const r of priorBackup.applications) await dbPut("applications", r);
    for (const r of priorBackup.api_usage_log) await dbPut("api_usage_log", r);
    await refreshCostPill();
    renderApplications();
    showBanner("Import failed partway through — your previous data was restored.", "danger");
    return;
  }
  await refreshCostPill();
  renderApplications();
  showBanner("Backup imported.", "success");
}

/* =========================================================================
   ============ A/B RESUME COMPARISON FEATURE (appendix) ==================
   ========================================================================= */

/* ---- Diff helpers ---- */
function bulletSimilarity(a, b) {
  const stopWords = new Set([
    "the", "a", "an", "and", "to", "of", "in", "for", "with", "by", "at", "on", "that", "which",
    "is", "are", "was", "were", "been", "have", "has", "had", "be", "as", "its", "or", "but",
    "from", "this", "their", "our", "it", "my", "we", "not", "also", "across", "into",
  ]);
  const tokenize = (str) =>
    str
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, "")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !stopWords.has(w));
  const setA = new Set(tokenize(a));
  const setB = new Set(tokenize(b));
  const intersection = [...setA].filter((w) => setB.has(w)).length;
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 1 : intersection / union;
}

function diffBullets(bulletsV1, bulletsV2) {
  const THRESHOLD = 0.7;
  const matched = new Set();
  const result = [];
  for (const b1 of bulletsV1) {
    let bestMatch = null,
      bestScore = 0;
    for (const b2 of bulletsV2) {
      if (matched.has(b2)) continue;
      const score = bulletSimilarity(b1, b2);
      if (score > bestScore) {
        bestScore = score;
        bestMatch = b2;
      }
    }
    if (bestScore >= THRESHOLD) {
      matched.add(bestMatch);
      result.push({ type: "shared", v1: b1, v2: bestMatch, rephrased: bestScore < 0.95 });
    } else {
      result.push({ type: "v1_only", v1: b1 });
    }
  }
  for (const b2 of bulletsV2) {
    if (!matched.has(b2)) result.push({ type: "v2_only", v2: b2 });
  }
  return result;
}

/* Layer 1: section presence */
function diffSections(vA, vB) {
  const headsA = new Set((vA.sections || []).map((s) => (s.heading || "").trim().toUpperCase()));
  const headsB = new Set((vB.sections || []).map((s) => (s.heading || "").trim().toUpperCase()));
  const added = [...headsB].filter((h) => !headsA.has(h));
  const removed = [...headsA].filter((h) => !headsB.has(h));
  return { added, removed, shared: [...headsA].filter((h) => headsB.has(h)) };
}

/* Layer 2: entry presence within shared sections */
function diffEntries(vA, vB) {
  const entriesOf = (v) => {
    const map = new Map();
    (v.sections || []).forEach((s) =>
      (s.entries || []).forEach((e) => map.set((e.title || "").trim(), e))
    );
    return map;
  };
  const mapA = entriesOf(vA);
  const mapB = entriesOf(vB);
  const added = [...mapB.keys()].filter((t) => !mapA.has(t));
  const removed = [...mapA.keys()].filter((t) => !mapB.has(t));
  const shared = [...mapA.keys()].filter((t) => mapB.has(t));
  return { added, removed, shared, mapA, mapB };
}

/* Bullet-level tally across shared entries */
function diffBulletTally(vA, vB) {
  const { shared, mapA, mapB } = diffEntries(vA, vB);
  let sharedCount = 0,
    v1only = 0,
    v2only = 0,
    rephrased = 0;
  const perEntry = {};
  shared.forEach((title) => {
    const d = diffBullets(mapA.get(title).bullets || [], mapB.get(title).bullets || []);
    perEntry[title] = d;
    d.forEach((r) => {
      if (r.type === "shared") {
        sharedCount++;
        if (r.rephrased) rephrased++;
      } else if (r.type === "v1_only") v1only++;
      else if (r.type === "v2_only") v2only++;
    });
  });
  // count bullets only present because their entry is v1-only or v2-only
  return { sharedCount, v1only, v2only, rephrased, perEntry };
}

/*
  Build per-column diff maps so renderResumeHTML can color bullets.
  Returns { mapV1, mapV2 } where each map is bulletText -> class name.
  Also uses '__placeholder__' sentinel isn't needed here; placeholders are
  injected structurally in buildDiffColumns below.
*/
function buildBulletClassMaps(vA, vB) {
  const { perEntry } = diffBulletTally(vA, vB);
  const mapV1 = new Map();
  const mapV2 = new Map();
  Object.values(perEntry).forEach((diffs) => {
    diffs.forEach((r) => {
      if (r.type === "shared") {
        const cls = r.rephrased ? "diff-rephrased" : "diff-shared";
        mapV1.set(r.v1, cls);
        mapV2.set(r.v2, cls);
      } else if (r.type === "v1_only") {
        mapV1.set(r.v1, "diff-v1-only");
      } else if (r.type === "v2_only") {
        mapV2.set(r.v2, "diff-v2-only");
      }
    });
  });
  return { mapV1, mapV2 };
}

/* Entry point router: shows picker for 3+, direct panel for exactly 2 */
async function openComparisonEntry(appId) {
  const app = await dbGet("applications", appId);
  if (!app || app.versions.length < 2) return;
  if (app.versions.length === 2) {
    openComparisonPanel(app, app.versions[0].version_number, app.versions[1].version_number);
  } else {
    openVersionPicker(app);
  }
}

function openVersionPicker(app) {
  const overlay = $("#compare-overlay");
  const sorted = [...app.versions].sort((a, b) => b.version_number - a.version_number);
  const defaults = new Set([sorted[0].version_number, sorted[1].version_number]);
  overlay.hidden = false;
  $("#compare-content").innerHTML = `
    <div class="compare-inner picker">
      <div class="compare-topbar"><h2>Compare two versions</h2><button class="icon-btn" data-a="close">✕</button></div>
      <div class="picker-list">
        ${sorted
          .map(
            (v) => `<label class="picker-row">
              <input type="checkbox" value="${v.version_number}" ${defaults.has(v.version_number) ? "checked" : ""} />
              <span>v${v.version_number} — ${esc(v.role_type || "")}${
              v.version_number === app.current_version ? " (current)" : ""
            }</span>
            </label>`
          )
          .join("")}
      </div>
      <p class="muted small picker-hint">Pick exactly two versions.</p>
      <div class="compare-actions">
        <button class="btn btn-ghost" data-a="close">Cancel</button>
        <button class="btn btn-primary" data-a="go">Compare Selected</button>
      </div>
    </div>`;
  const close = () => (overlay.hidden = true);
  overlay.querySelectorAll('[data-a="close"]').forEach((b) => (b.onclick = close));
  $("#compare-content").querySelector('[data-a="go"]').onclick = () => {
    const picked = Array.from($("#compare-content").querySelectorAll('input[type="checkbox"]:checked')).map((c) =>
      parseInt(c.value, 10)
    );
    if (picked.length !== 2) {
      showBanner("Select exactly two versions to compare.", "warn");
      return;
    }
    // keep ascending order for stable v1/v2 assignment
    picked.sort((a, b) => a - b);
    openComparisonPanel(app, picked[0], picked[1]);
  };
}

async function openComparisonPanel(app, numA, numB) {
  const vA = versionByNumber(app, numA);
  const vB = versionByNumber(app, numB);
  const { identity, education } = await getIdentityEducation();
  const overlay = $("#compare-overlay");
  overlay.hidden = false;
  $("#compare-content").innerHTML = buildDiffView(app, vA, vB, identity, education);
  wireComparisonPanel(app, vA, vB);
}

function buildDiffView(app, vA, vB, identity, education) {
  const secDiff = diffSections(vA, vB);
  const entDiff = diffEntries(vA, vB);
  const tally = diffBulletTally(vA, vB);

  // summary lines
  const secLine = (() => {
    const parts = [];
    if (secDiff.added.length) parts.push(`v${vB.version_number} added [${secDiff.added.join(", ")}]`);
    if (secDiff.removed.length) parts.push(`removed [${secDiff.removed.join(", ")}]`);
    if (!secDiff.added.length && !secDiff.removed.length) parts.push("no section changes");
    else if (!secDiff.removed.length) parts.push("removed nothing");
    return parts.join(" \u00B7 ");
  })();

  const entLine = (() => {
    const parts = [];
    if (entDiff.added.length) parts.push(`added [${entDiff.added.join(", ")}]`);
    if (entDiff.removed.length) parts.push(`removed [${entDiff.removed.join(", ")}]`);
    if (!parts.length) return "no entry changes";
    return `v${vB.version_number} ` + parts.join(" \u00B7 ");
  })();

  const bulletLine = `${tally.sharedCount} shared \u00B7 ${tally.v1only} v1-only \u00B7 ${tally.v2only} v2-only \u00B7 ${tally.rephrased} rephrased`;

  // recommendation by ATS (null scores sort below any real score)
  const sA = vA.ats_score;
  const sB = vB.ats_score;
  const cmpA = sA == null ? -1 : sA;
  const cmpB = sB == null ? -1 : sB;
  const labelA = sA == null ? "&mdash;" : `${sA}/10`;
  const labelB = sB == null ? "&mdash;" : `${sB}/10`;
  let recA = "",
    recB = "",
    tieNote = "";
  if (cmpA > cmpB) recA = '<span class="rec-tag">&larr; recommended (higher score)</span>';
  else if (cmpB > cmpA) recB = '<span class="rec-tag">&larr; recommended (higher score)</span>';
  else tieNote = `<p class="tie-note">Tie, choose based on which angle fits your pitch for this role.</p>`;

  // Use buttons: disable the one matching current version
  const disableA = app.current_version === vA.version_number;
  const disableB = app.current_version === vB.version_number;

  // column diff maps
  const { mapV1, mapV2 } = buildBulletClassMaps(vA, vB);

  const colA = renderComparisonColumn(vA, vB, identity, education, "v1", mapV1);
  const colB = renderComparisonColumn(vB, vA, identity, education, "v2", mapV2);

  return `
    <div class="compare-inner">
      <div class="compare-topbar">
        <h2>Angle Comparison</h2>
        <button class="icon-btn" data-a="close">✕ Close</button>
      </div>
      <div class="compare-summary">
        <div class="cs-versions">
          <div class="cs-ver">v${vA.version_number} — ${esc(vA.role_type || "")}<span class="cs-ats">ATS: ${labelA}</span>${recA}</div>
          <div class="cs-ver">v${vB.version_number} — ${esc(vB.role_type || "")}<span class="cs-ats">ATS: ${labelB}</span>${recB}</div>
        </div>
        ${tieNote}
        <div class="cs-lines">
          <div><strong>Sections:</strong> ${esc(secLine)}</div>
          <div><strong>Entries:</strong> ${esc(entLine)}</div>
          <div><strong>Bullets:</strong> ${esc(bulletLine)}</div>
        </div>
        <div class="cs-controls">
          <button class="btn ${disableA ? "btn-ghost" : "btn-primary"}" data-a="use" data-ver="${vA.version_number}" ${
    disableA ? "disabled" : ""
  }>Use v${vA.version_number}</button>
          <button class="btn ${disableB ? "btn-ghost" : "btn-primary"}" data-a="use" data-ver="${vB.version_number}" ${
    disableB ? "disabled" : ""
  }>Use v${vB.version_number}</button>
          <label class="sync-toggle"><input type="checkbox" id="sync-scroll" checked /> Sync Scroll</label>
        </div>
      </div>
      <div class="compare-columns">
        <div class="compare-col" data-col="v1">${colA}</div>
        <div class="compare-col" data-col="v2">${colB}</div>
      </div>
    </div>`;
}

/*
  renderComparisonColumn — renders one resume column with diff coloring.
  For bullets absent in this column (present only in the other), inject a
  gray placeholder bar at the same structural position so the eye tracks across.
  `self` is the version rendered in this column; `other` is the compared one.
*/
function renderComparisonColumn(self, other, identity, education, tag, classMap) {
  // Build a version-like object whose bullets are pre-wrapped with diff classes,
  // and where absent bullets from the other column appear as placeholders.
  const { perEntry } = diffBulletTally(
    tag === "v1" ? self : other,
    tag === "v1" ? other : self
  );

  // Deep clone sections for safe manipulation
  const clone = JSON.parse(JSON.stringify(self));
  const isV1 = tag === "v1";

  // Map from entry title -> ordered bullet render list (text + class OR placeholder)
  const renderPlan = {};
  Object.entries(perEntry).forEach(([title, diffs]) => {
    const rows = [];
    diffs.forEach((r) => {
      if (r.type === "shared") {
        const cls = r.rephrased ? "diff-rephrased" : "diff-shared";
        rows.push({ text: isV1 ? r.v1 : r.v2, cls });
      } else if (r.type === "v1_only") {
        if (isV1) rows.push({ text: r.v1, cls: "diff-v1-only" });
        else rows.push({ placeholder: true });
      } else if (r.type === "v2_only") {
        if (!isV1) rows.push({ text: r.v2, cls: "diff-v2-only" });
        else rows.push({ placeholder: true });
      }
    });
    renderPlan[title] = rows;
  });

  // Build a diffMap the renderer understands: text -> class, plus we manually
  // render entries that need placeholders. Simpler: render custom HTML here.
  return buildColumnHTML(clone, identity, education, renderPlan, isV1, classMap);
}

function buildColumnHTML(version, identity, education, renderPlan, isV1, classMap) {
  const id = identity || {};
  const edu = education || {};
  const sections = (version.sections || []).filter(
    (s) => (s.heading || "").trim().toUpperCase() !== "EDUCATION"
  );

  let html = `<div class="resume-doc compare-doc">`;
  html += `<div class="r-name">${esc(id.name || "")}</div>`;
  html += `<div class="r-contact">${[id.location, id.phone, id.email, ...(id.links || [])]
    .filter(Boolean)
    .map(esc)
    .join(" &nbsp;|&nbsp; ")}</div>`;
  if (version.summary) html += `<p class="r-summary">${esc(version.summary)}</p>`;

  html += `<div class="r-section"><div class="r-heading">Education</div>`;
  html += `<div class="r-entry"><div class="r-entry-head"><span class="r-title">${esc(
    edu.institution || ""
  )}</span><span class="r-dates">${esc(edu.dates || "")}</span></div>`;
  html += `<div class="r-sub">${esc(edu.degrees || "")}</div>`;
  if (edu.honors) html += `<div class="r-sub">${esc(edu.honors)}</div></div></div>`;

  sections.forEach((sec) => {
    html += `<div class="r-section"><div class="r-heading">${esc(sec.heading)}</div>`;
    (sec.entries || []).forEach((entry) => {
      const isCustom = entry.custom_only === true;
      const reviewFlags = entry.review_flags || [];
      const reviewBadge = reviewFlags.length
        ? `<span class="review-flag-badge" title="${esc(
            "Not found in your source material: " + reviewFlags.flatMap((f) => f.unsupportedTokens).join(", ")
          )}">⚠ Contains a detail not found in your source material</span>`
        : "";
      html += `<div class="r-entry"><div class="r-entry-head"><span class="r-title">${esc(
        entry.title || ""
      )}${isCustom ? '<span class="custom-pill">Job-Specific</span>' : ""}${reviewBadge}</span><span class="r-dates">${esc(
        entry.subtitle || ""
      )}</span></div>`;
      const plan = renderPlan[(entry.title || "").trim()];
      html += `<ul class="r-bullets">`;
      if (plan) {
        plan.forEach((row) => {
          if (row.placeholder) {
            html += `<li class="diff-placeholder-wrap"><span class="diff-placeholder"></span></li>`;
          } else {
            html += `<li class="${row.cls}">${esc(row.text)}</li>`;
          }
        });
      } else {
        // entry only in this version (no shared diff plan): color whole entry
        (entry.bullets || []).forEach((b) => {
          const cls = isV1 ? "diff-v1-only" : "diff-v2-only";
          html += `<li class="${cls}">${esc(b)}</li>`;
        });
      }
      html += `</ul></div>`;
    });
    html += `</div>`;
  });

  if (version.skills_block) {
    html += `<div class="r-section"><div class="r-heading">Technical Skills</div><div class="r-skills">`;
    Object.entries(version.skills_block).forEach(([k, v]) => {
      if (v) html += `<div><strong>${esc(k)}:</strong> ${esc(v)}</div>`;
    });
    html += `</div></div>`;
  }
  if (version.certifications) {
    html += `<div class="r-section"><div class="r-heading">Certifications</div><div class="r-certs">${esc(
      version.certifications
    )}</div></div>`;
  }
  html += `</div>`;
  return html;
}

let comparisonScrollHandlers = [];
function wireComparisonPanel(app, vA, vB) {
  const overlay = $("#compare-overlay");
  const content = $("#compare-content");

  const close = () => {
    // remove scroll listeners to avoid lingering handlers
    comparisonScrollHandlers.forEach(({ el, fn }) => el.removeEventListener("scroll", fn));
    comparisonScrollHandlers = [];
    overlay.hidden = true;
    content.innerHTML = "";
  };
  content.querySelectorAll('[data-a="close"]').forEach((b) => (b.onclick = close));

  // Use v1 / Use v2 -> existing setCurrentVersion logic
  content.querySelectorAll('[data-a="use"]').forEach((b) => {
    b.onclick = async () => {
      const ver = parseInt(b.dataset.ver, 10);
      await setCurrentVersion(app.id, ver);
      close();
    };
  });

  // sync scroll
  const cols = content.querySelectorAll(".compare-col");
  if (cols.length === 2) {
    const [c1, c2] = cols;
    let syncing = false;
    const toggle = content.querySelector("#sync-scroll");
    const makeHandler = (src, dst) => () => {
      if (!toggle.checked || syncing) return;
      syncing = true;
      const ratio = src.scrollTop / (src.scrollHeight - src.clientHeight || 1);
      dst.scrollTop = ratio * (dst.scrollHeight - dst.clientHeight);
      syncing = false;
    };
    const h1 = makeHandler(c1, c2);
    const h2 = makeHandler(c2, c1);
    c1.addEventListener("scroll", h1);
    c2.addEventListener("scroll", h2);
    comparisonScrollHandlers = [
      { el: c1, fn: h1 },
      { el: c2, fn: h2 },
    ];
  }
}

/* ===================== API key modal ===================== */
function wireKeyModal() {
  const modal = $("#key-modal");
  const open = () => {
    $("#key-input").value = getApiKey() || "";
    modal.hidden = false;
  };
  $("#key-btn").onclick = open;
  $("#key-cancel").onclick = () => (modal.hidden = true);
  $("#key-save").onclick = () => {
    const val = $("#key-input").value.trim();
    if (!val) {
      showBanner("Please add your Anthropic API key to get started.", "warn");
      return;
    }
    setApiKey(val);
    modal.hidden = true;
    showBanner("API key saved.", "success");
  };
  return open;
}

/* ===================== Init ===================== */
async function init() {
  // Dev-visible only: IndexedDB is scoped per browser origin, so editing/
  // previewing the Master Profile from two different origins (e.g. a local
  // file:// copy vs. the deployed Netlify URL) are two entirely separate
  // databases with no shared data. Logging this at startup makes an
  // origin-mismatch "staleness" report easy to rule in/out (see Patch 0015 /
  // patch_notes/README.md).
  console.log(`[resume-builder] origin=${location.origin} db=${DB_NAME} (v${DB_VERSION})`);
  try {
    db = await openDB();
  } catch (e) {
    showBanner("Your browser doesn't support local storage. Nothing will be saved between visits.", "warn");
    return;
  }
  await seedMasterProfileIfEmpty();
  await refreshCostPill();

  // nav tabs
  $$(".nav-tab").forEach((b) => (b.onclick = () => switchTab(b.dataset.tab)));

  // cost drawer
  $("#cost-pill").onclick = openCostDrawer;
  $("#cost-drawer").onclick = (e) => {
    if (e.target.id === "cost-drawer") $("#cost-drawer").hidden = true;
  };
  $("#app-drawer").onclick = (e) => {
    if (e.target.id === "app-drawer") $("#app-drawer").hidden = true;
  };
  $("#outcomes-btn").onclick = openOutcomesDrawer;
  $("#outcomes-drawer").onclick = (e) => {
    if (e.target.id === "outcomes-drawer") $("#outcomes-drawer").hidden = true;
  };
  $("#preview-full-profile-btn").onclick = openProfilePreviewDrawer;
  $("#profile-preview-drawer").onclick = (e) => {
    if (e.target.id === "profile-preview-drawer") $("#profile-preview-drawer").hidden = true;
  };
  $("#version-history-btn").onclick = openVersionHistoryDrawer;
  $("#version-history-drawer").onclick = (e) => {
    if (e.target.id === "version-history-drawer") $("#version-history-drawer").hidden = true;
  };

  // key modal
  const openKey = wireKeyModal();

  // tailor
  $("#tailor-btn").onclick = handleTailor;
  $("#jd-input").oninput = scheduleCompatGatePreTailor;
  wireAddCustom();

  // applications
  $("#apps-search").oninput = renderApplications;
  $("#export-btn").onclick = exportAllData;
  $("#import-btn").onclick = () => $("#import-file").click();
  $("#import-file").onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        importAllData(JSON.parse(reader.result));
      } catch (_) {
        showBanner("This file doesn't look like a valid backup. No changes were made.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  // profile
  wireAddEntry();

  // prompt for API key on first load
  if (!getApiKey()) openKey();
}

document.addEventListener("DOMContentLoaded", init);
