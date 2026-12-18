/* =========================================================================
   prompts/reframe-user.v1.js — refine-instruction reframe user message, v1
   Extracted verbatim from api.js during Patch 0008 (was inline in buildReframePrompt).
   ========================================================================= */

function buildReframeUserMessageV1({ rawInstruction, roleType, atsScore, sectionHeadings, entryTitles }) {
  return `Optimize this refine instruction for the resume described below.

RAW INSTRUCTION:
${rawInstruction}

CURRENT RESUME METADATA:
Role type: ${roleType || "Unspecified"}
ATS score: ${atsScore != null ? atsScore : "?"}/10
Sections present: ${(sectionHeadings || []).join(", ")}
Entries present: ${(entryTitles || []).join(", ")}

Return only the JSON object. No explanation.`;
}
