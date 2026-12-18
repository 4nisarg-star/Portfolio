/* demo-ui.js — the guide strip: sample jobs, how it works, activity log, reset. */
const DEMO_JOBS = [
  { fit: "Strong fit", level: 5, title: "Business Operations Analyst", company: "Northwind Logistics",
    profile: "Entry level. Dashboards, SQL and fixing manual workflows.",
    jd: `We are hiring an entry-level analyst to improve how our teams work.

Required:
- SQL and advanced Excel for data analysis
- Build dashboards and reporting for leadership
- Automate manual workflows
- Clear communication with cross-functional stakeholders

Preferred:
- Python
- Power BI
- Experience with AI tools and prompt engineering` },
  { fit: "Good fit", level: 4, title: "Legal Operations Analyst", company: "Harbor & Vale LLP",
    profile: "Early career. Compliance, case tracking and legal research.",
    jd: `Our litigation operations group is hiring an early-career analyst.

Required:
- Regulatory compliance and audit support
- Legal research and matter management
- Excel reporting on case progress
- Data privacy awareness
- E-discovery review in Relativity

Preferred:
- SQL
- Project management` },
  { fit: "Partial fit", level: 3, title: "Marketing Analyst", company: "Bluebird Outdoor Co.",
    profile: "Campaign reporting. Some skills carry over, the marketing ones don't.",
    jd: `We need an analyst to measure and improve our marketing campaigns.

Required:
- Excel reporting and data analysis
- Salesforce and HubSpot CRM
- Google Analytics and SEO
- Tableau dashboards
- Email marketing campaigns

Preferred:
- SQL
- Project management` },
  { fit: "Stretch", level: 2, title: "Senior Machine Learning Engineer", company: "Quantum Harbor Labs",
    profile: "5+ years. Production models and cloud infrastructure.",
    jd: `We are looking for a senior engineer with 5+ years of experience shipping models.

Required:
- Machine learning in production
- Python, PyTorch and TensorFlow
- Kubernetes, Docker and AWS
- Java or C++
- Distributed systems and MLOps

Preferred:
- SQL, APIs and data analysis
- Workflow automation
- Spark
- Terraform` },
  { fit: "Poor fit", level: 1, title: "Head Pastry Chef", company: "The Flaky Crust",
    profile: "Kitchen leadership and lamination. Here to show a bad match.",
    jd: `Our bakery needs a head pastry chef with 7+ years in professional kitchens.

Required:
- Laminated dough and croissant production
- Chocolate tempering and sugar work
- Food safety certification
- Menu development and food costing
- Leading a kitchen team

Preferred:
- Culinary degree
- Wedding cake design` },
];

/* Three edits built from whatever is on the current resume, so each one does something. */
async function demoSuggestEdits() {
  const box = document.querySelector("#tailor-output .refine-box");
  if (!box || box.dataset.demo || !state.activeAppId) return;
  box.dataset.demo = "1";
  const app = await dbGet("applications", state.activeAppId);
  const v = versionByNumber(app, app.current_version);
  const entries = (v.sections || []).flatMap((s) => s.entries);
  const shown = entries.map((e) => e.title);
  const short = (t) => t.split("|")[0].trim();
  const spare = (await dbGetAll("master_profile")).find((e) => e.category === "project" && !shown.includes(e.title));
  const lead = entries.find((e, i) => i > 0 && /Intern|Chair|Automation|Dashboard/.test(e.title)) || entries[1] || entries[0];
  const edits = [
    ["Make it tighter", "Shorten every entry to 1 bullet"],
    ["Change the focus", `Lead with ${short(lead.title)}`],
    spare
      ? ["Swap a project", `Add ${short(spare.title)} and cut ${short(entries[entries.length - 1].title)}`]
      : ["Trim an entry", `Cut ${short(entries[entries.length - 1].title)}`],
  ];
  const wrap = document.createElement("div");
  wrap.className = "demo-edits";
  wrap.innerHTML = `<div class="mini-label">Try an edit: pick one, then click Refine</div>`;
  edits.forEach(([label, text]) => {
    const b = document.createElement("button");
    b.className = "demo-edit";
    b.innerHTML = "<strong></strong><span></span>";
    b.querySelector("strong").textContent = label;
    b.querySelector("span").textContent = text;
    b.onclick = () => {
      document.getElementById("refine-input").value = text;
      wrap.querySelectorAll(".demo-edit").forEach((x) => x.classList.toggle("on", x === b));
    };
    wrap.appendChild(b);
  });
  box.before(wrap);
}

window.demoLog = function ({ step, model, usage, cost_usd, did }) {
  const list = document.getElementById("demo-log");
  list.querySelector(".demo-empty")?.remove();
  const li = document.createElement("li");
  const name = model.includes("sonnet") ? "Sonnet" : "Haiku";
  li.innerHTML = `<span class="demo-step">${step}</span><span class="demo-model">${name}</span><span class="demo-did"></span><span class="demo-cost">${usage.input_tokens.toLocaleString()} in · ${usage.output_tokens.toLocaleString()} out · $${cost_usd.toFixed(4)}</span>`;
  li.querySelector(".demo-did").textContent = did;
  list.prepend(li);
  document.getElementById("demo-count").textContent = list.children.length;
};

document.addEventListener("DOMContentLoaded", () => {
  const host = document.getElementById("demo-jobs");
  DEMO_JOBS.forEach((job) => {
    const card = document.createElement("button");
    card.className = "demo-job";
    card.dataset.level = job.level;
    card.innerHTML = `<span class="demo-fit">${job.fit}</span><strong>${job.title}</strong><span class="demo-co">${job.company}</span><span class="muted xsmall">${job.profile}</span>`;
    card.onclick = () => {
      host.querySelectorAll(".demo-job").forEach((c) => c.classList.toggle("on", c === card));
      document.querySelector('.nav-tab[data-tab="tailor"]').click();
      const box = document.getElementById("jd-input");
      box.value = `${job.title} at ${job.company}\n\n${job.jd}`;
      box.dispatchEvent(new Event("input"));
      box.scrollIntoView({ behavior: "smooth", block: "center" });
    };
    host.appendChild(card);
  });
  new MutationObserver(demoSuggestEdits).observe(document.getElementById("tailor-output"), { childList: true });
  document.getElementById("demo-reset").onclick = () => {
    if (db) db.close();
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => {
      localStorage.removeItem("demo_resume_budget_cap");
      location.reload();
    };
  };
});
