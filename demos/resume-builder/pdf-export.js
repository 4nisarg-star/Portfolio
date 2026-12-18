/* =========================================================================
   pdf-export.js — jsPDF one-page resume with shrink cascade

   BUGFIX (see BUGLIST.md #2): renderAtSettings previously defined a `need(h)`
   overflow check but never called it or doc.addPage() anywhere. jsPDF does
   NOT auto-paginate, so any content past the bottom margin was silently
   drawn off-page and lost, while getNumberOfPages() always reported 1 --
   meaning fitSucceeded was always true and the shrink cascade / page-fit
   recut never engaged, even for resumes that genuinely overflowed.

   Fix: every content-drawing call now goes through checkPage(h), which adds
   a real page (and re-applies current font/size, since jsPDF resets state on
   addPage) whenever the next line would cross the bottom margin. This makes
   getNumberOfPages() an honest signal again.
   ========================================================================= */

const SHRINK_STEPS = [
  { margin: 40, headSize: 11, bodySize: 10, bulletGap: 1 }, // default
  { margin: 32, headSize: 11, bodySize: 10, bulletGap: 1 },
  { margin: 26, headSize: 10.5, bodySize: 9.5, bulletGap: 0.5 },
  { margin: 26, headSize: 10, bodySize: 9, bulletGap: 0 },
];

const IDENTITY_DEFAULT = {
  name: "Exam Pole",
  location: "Chicago, IL",
  phone: "312-555-0142",
  email: "exam.pole@example.com",
  linkedin: "linkedin.com/in/exam-pole-demo",
};

const EDUCATION_DEFAULT = {
  institution: "Lakeshore State University | Chicago, IL",
  degrees: "B.S. Business Analytics | Minor: Management",
  dates: "Aug 2022 – May 2026",
  honors: "GPA: 3.6 | Dean's List: 3x",
};

/*
  renderAtSettings — builds a jsPDF doc at the given size settings and returns it
  WITHOUT saving, so the caller can check page count first.
*/
function renderAtSettings(resumeJson, settings, identity, education) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const m = settings.margin;
  const contentW = pageW - m * 2;
  let y = m;

  // Track current font so we can restore it after an addPage() (jsPDF resets
  // font/size to its defaults on every new page).
  let curFont = "helvetica", curStyle = "normal", curSize = settings.bodySize;
  const setF = (style, size) => {
    curStyle = style; curSize = size;
    doc.setFont(curFont, curStyle);
    doc.setFontSize(curSize);
  };

  const need = (h) => y + h > pageH - m; // would overflow
  const checkPage = (h) => {
    if (need(h)) {
      doc.addPage();
      y = m;
      doc.setFont(curFont, curStyle);
      doc.setFontSize(curSize);
      return true;
    }
    return false;
  };
  const line = (gap) => (y += gap);

  // ---- Name ----
  setF("bold", settings.headSize + 7);
  doc.text(identity.name, pageW / 2, y + 4, { align: "center" });
  y += settings.headSize + 10;

  // ---- Contact line ----
  setF("normal", settings.bodySize - 1);
  const contact = [identity.location, identity.phone, identity.email, ...(identity.links || [])]
    .filter(Boolean)
    .join("  |  ");
  doc.text(contact, pageW / 2, y, { align: "center" });
  y += settings.bodySize + 6;

  const rule = () => {
    doc.setDrawColor(120);
    doc.setLineWidth(0.5);
    doc.line(m, y, pageW - m, y);
    y += settings.bulletGap + 6;
  };

  const heading = (txt) => {
    checkPage(settings.headSize + settings.bulletGap + 10);
    line(4);
    setF("bold", settings.headSize);
    doc.text(txt.toUpperCase(), m, y);
    y += 3;
    rule();
  };

  const wrapped = (txt, size, indent, gap, bold) => {
    setF(bold ? "bold" : "normal", size);
    const lines = doc.splitTextToSize(txt, contentW - indent);
    lines.forEach((ln) => {
      checkPage(size + gap);
      doc.text(ln, m + indent, y);
      y += size + gap;
    });
  };

  // ---- Summary ----
  if (resumeJson.summary) {
    wrapped(resumeJson.summary, settings.bodySize, 0, settings.bulletGap + 1, false);
    line(2);
  }

  // ---- Education (rendered by the app, never by the model) ----
  heading("Education");
  checkPage(settings.bodySize + settings.bulletGap);
  setF("bold", settings.bodySize);
  doc.text(education.institution, m, y);
  setF("normal", settings.bodySize);
  doc.text(education.dates, pageW - m, y, { align: "right" });
  y += settings.bodySize + settings.bulletGap;
  wrapped(education.degrees, settings.bodySize, 0, settings.bulletGap, false);
  wrapped(education.honors, settings.bodySize - 0.5, 0, settings.bulletGap, false);

  // ---- Dynamic sections (EDUCATION filtered defensively) ----
  const sections = (resumeJson.sections || []).filter(
    (s) => (s.heading || "").trim().toUpperCase() !== "EDUCATION"
  );
  sections.forEach((sec) => {
    heading(sec.heading);
    (sec.entries || []).forEach((entry) => {
      checkPage(settings.bodySize + settings.bulletGap);
      setF("bold", settings.bodySize);
      if (entry.title) doc.text(entry.title, m, y);
      if (entry.subtitle) {
        setF("italic", settings.bodySize - 1);
        doc.text(entry.subtitle, pageW - m, y, { align: "right" });
      }
      y += settings.bodySize + settings.bulletGap;
      (entry.bullets || []).forEach((b) => {
        setF("normal", settings.bodySize);
        const lines = doc.splitTextToSize(b, contentW - 14);
        lines.forEach((ln, i) => {
          checkPage(settings.bodySize + settings.bulletGap);
          doc.text(i === 0 ? "•" : "", m + 4, y);
          doc.text(ln, m + 14, y);
          y += settings.bodySize + settings.bulletGap;
        });
      });
      line(2);
    });
  });

  // ---- Skills ----
  if (resumeJson.skills_block) {
    heading("Technical Skills");
    Object.entries(resumeJson.skills_block).forEach(([k, v]) => {
      if (!v) return;
      checkPage(settings.bodySize + settings.bulletGap);
      setF("bold", settings.bodySize);
      const label = `${k}: `;
      doc.text(label, m, y);
      const labelW = doc.getTextWidth(label);
      setF("normal", settings.bodySize);
      const lines = doc.splitTextToSize(v, contentW - labelW);
      lines.forEach((ln, i) => {
        checkPage(settings.bodySize + settings.bulletGap);
        doc.text(ln, i === 0 ? m + labelW : m, y);
        y += settings.bodySize + settings.bulletGap;
      });
    });
  }

  // ---- Certifications ----
  if (resumeJson.certifications) {
    heading("Certifications");
    wrapped(resumeJson.certifications, settings.bodySize - 0.5, 0, settings.bulletGap, false);
  }

  return doc;
}

/*
  generateResumePDF — tries each shrink step, saves the first that fits one page.
  Returns { fitSucceeded, overflowWords } so caller can trigger a recut if needed.
*/
function generateResumePDF(resumeJson, filename, identity, education) {
  const id = identity || IDENTITY_DEFAULT;
  const edu = education || EDUCATION_DEFAULT;
  let lastDoc = null;
  for (const settings of SHRINK_STEPS) {
    const doc = renderAtSettings(resumeJson, settings, id, edu);
    lastDoc = doc;
    if (doc.internal.getNumberOfPages() === 1) {
      doc.save(filename);
      return { fitSucceeded: true };
    }
  }
  // Estimate overflow: extra pages worth of words (~450 words per letter page)
  const extraPages = lastDoc.internal.getNumberOfPages() - 1;
  const overflowWords = Math.max(20, Math.round(extraPages * 120));
  return { fitSucceeded: false, overflowWords };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { SHRINK_STEPS, IDENTITY_DEFAULT, EDUCATION_DEFAULT, renderAtSettings, generateResumePDF };
}
