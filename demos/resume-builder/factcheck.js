/* =========================================================================
   factcheck.js — generalized hallucination-mitigation pattern (Patch 0010)

   Locking skills/certs to render verbatim (api.js's extractLockedSections /
   applyLockedSections) is a narrow, two-section allowlist. This is the
   general version: after a tailor/refine call, diff each generated entry's
   bullets against the matching source entry's own bullets/subtitle, and flag
   numbers or proper-noun-ish phrases that appear in the generated text but
   not anywhere in that entry's source material.

   Deliberately cheap (regex-only, no extra API call) and deliberately a
   non-blocking hint, not an allowlist enforcement: unlike skills/certs, prose
   bullets are SUPPOSED to be lightly rephrased, so this can't safely reject
   output the way applyLockedSections does. It surfaces a warning badge; the
   person reviewing the resume still decides.

   Known limitations (documented, not silently hidden):
   - Only catches numbers and proper-noun-ish phrases. A fabricated claim with
     neither ("significantly improved team morale") is invisible to this.
   - No cross-entry matching: if no source entry's title matches the
     generated entry's title, that entry is skipped entirely (silently — we
     don't have anything to diff against, so we don't guess).
   - Case-insensitive substring match only. A number reformatted in a way
     that's still faithful (e.g. "10000" vs "10,000") is treated as
     unsupported, since it isn't a literal substring match. False positives
     are expected and acceptable for a non-blocking hint.
   ========================================================================= */

const NUMBER_TOKEN_RE = /\$?\d[\d,]*\.?\d*%?\+?/g;
const PROPER_NOUN_PHRASE_RE = /\b[A-Z][a-zA-Z]*(?:\s+[A-Z][a-zA-Z]*){1,4}\b/g;
const ACRONYM_RE = /\b[A-Z]{2,}\b/g;

function extractCheckableTokens(text) {
  const s = String(text || "");
  const tokens = new Set();
  (s.match(NUMBER_TOKEN_RE) || []).forEach((t) => tokens.add(t));
  (s.match(PROPER_NOUN_PHRASE_RE) || []).forEach((t) => tokens.add(t));
  (s.match(ACRONYM_RE) || []).forEach((t) => tokens.add(t));
  return [...tokens].filter((t) => t.trim().length > 1);
}

function sourceTextForEntry(sourceEntry) {
  if (!sourceEntry) return "";
  return [sourceEntry.title, sourceEntry.subtitle, ...(sourceEntry.bullets || [])]
    .filter(Boolean)
    .join(" \n ")
    .toLowerCase();
}

/* Returns [{ bulletIndex, bulletText, unsupportedTokens }] for bullets that
   contain at least one checkable token not found anywhere in sourceEntry. */
function flagUnsupportedDetails(generatedEntry, sourceEntry) {
  const sourceText = sourceTextForEntry(sourceEntry);
  const flags = [];
  (generatedEntry.bullets || []).forEach((bulletText, bulletIndex) => {
    const tokens = extractCheckableTokens(bulletText);
    const unsupportedTokens = tokens.filter((t) => !sourceText.includes(t.toLowerCase()));
    if (unsupportedTokens.length) flags.push({ bulletIndex, bulletText, unsupportedTokens });
  });
  return flags;
}

/* Mutates json in place: sets entry.review_flags on any section entry whose
   matching source entry (by exact title, checked against customEntries then
   masterProfile) has at least one unsupported-detail bullet. Entries with no
   matching source entry are skipped, not flagged. */
function annotateHallucinationFlags(json, masterProfile, customEntries) {
  const byTitle = new Map();
  (masterProfile || []).forEach((e) => e.title && byTitle.set(e.title, e));
  (customEntries || []).forEach((e) => e.title && byTitle.set(e.title, e)); // custom entries win on title collision
  (json.sections || []).forEach((sec) =>
    (sec.entries || []).forEach((entry) => {
      const source = byTitle.get(entry.title);
      if (!source) return;
      const flags = flagUnsupportedDetails(entry, source);
      if (flags.length) entry.review_flags = flags;
    })
  );
  return json;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { extractCheckableTokens, sourceTextForEntry, flagUnsupportedDetails, annotateHallucinationFlags };
}
