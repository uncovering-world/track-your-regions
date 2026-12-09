/**
 * The two prompts of a model's review of a region's children: the audit that
 * proposes adding, removing and renaming children, and the enrichment that
 * names each one's Wikivoyage page and Wikidata item. The system message holds
 * our instructions and `UNTRUSTED_DATA_RULE` and nothing else; the region's
 * name, its children's names and the live Wikivoyage page's "Regions" wikitext,
 * which anyone can edit, are in the user message, each quoted between the
 * fence markers with the fence characters taken out of it (#2927).
 */

import { sanitizePromptData, sanitizePromptText, UNTRUSTED_DATA_RULE } from '../../services/ai/openaiShared.js';
import { stripHtmlComments } from '../../services/wikivoyageExtract/parser.js';

/** How much of the section's wikitext either call reads. */
const MAX_WIKITEXT_CHARS = 4000;

/** A chat prompt: our instructions, and the data they are about. */
export interface ChildReviewPrompt {
  system: string;
  user: string;
}

/**
 * The section's wikitext, fenced as one block between its frame lines. Its
 * comments go first: no reader of the page sees them, an entry commented out
 * would read as a live one once its markers are gone, and they are where an
 * editor hides an instruction most easily.
 */
function fencedWikitext(heading: string, wikitext: string): string {
  return `=== ${heading} ===
<<<${sanitizePromptText(stripHtmlComments(wikitext), MAX_WIKITEXT_CHARS)}>>>
=== END WIKITEXT ===`;
}

/**
 * Names as an indented list, fenced as one block. Each name is kept to one line
 * and loses only the fence characters and the controls, never its spacing or its
 * length: the model names a child back by what it was shown, and the answer is
 * matched to the children by name.
 */
function fencedNames(names: readonly string[]): string {
  const lines = names.map((n) => `  - ${sanitizePromptText(n).replace(/\n/g, ' ')}`);
  return `<<<\n${lines.join('\n')}\n>>>`;
}

const AUDIT_INSTRUCTIONS = `You are a travel geography expert. A user is building a region hierarchy for travel tracking.

The user message names the region, lists its existing children and quotes the raw wikitext from the "Regions" section of the region's Wikivoyage page.

YOUR TASK — full audit of the children list:

1. **Add**: Extract ALL sub-regions from the wikitext that are NOT in the existing children list (case-insensitive). The wikitext may use various formats: {{Regionlist}} templates, bullet-point wikilinks, bold text, subsections, or prose. Only include actual regions/areas/provinces/states — NOT cities or towns.

2. **Remove**: Identify existing children that should NOT be in the list. Reasons: it's a city/town (not a region), it doesn't appear in the Wikivoyage page as a sub-region, or it doesn't geographically belong as a direct child of the region.

3. **Rename**: Identify existing children whose names don't match the canonical Wikivoyage name. Suggest the correct name.

4. Provide a brief analysis summary.

Respond with JSON only (no markdown fences):
{
  "actions": [
    { "type": "add", "name": "Region Name", "reason": "brief reason" },
    { "type": "remove", "childName": "Existing Name", "reason": "brief reason" },
    { "type": "rename", "childName": "Current Name", "newName": "Correct Name", "reason": "brief reason" }
  ],
  "analysis": "1-2 sentence summary"
}

Rules:
- Use canonical region names from the Wikivoyage page (not alternate spellings).
- Only suggest regions that genuinely belong as direct children of the region.
- If everything looks correct, return an empty actions array.
- For renames, the childName must exactly match an existing child name.
${UNTRUSTED_DATA_RULE}`;

/** The audit prompt (AI Call 1). */
export function buildAuditPrompt(
  regionName: string, existingChildren: readonly { name: string }[], wikitext: string,
): ChildReviewPrompt {
  const region = `<<<${sanitizePromptData(regionName)}>>>`;
  const existingList = existingChildren.length > 0
    ? fencedNames(existingChildren.map((c) => c.name))
    : '  (none — the region has no children yet)';

  return {
    system: AUDIT_INSTRUCTIONS,
    user: `=== REGION: ${region} ===

=== EXISTING CHILDREN (${existingChildren.length} total): ===
${existingList}

${fencedWikitext('RAW WIKITEXT from the "Regions" section of the Wikivoyage page:', wikitext)}

Audit the children of ${region}: compare wikitext against the ${existingChildren.length} existing children.`,
  };
}

const ENRICH_INSTRUCTIONS = `You are a Wikivoyage and Wikidata expert. Given a list of region names and the raw wikitext they were extracted from, both in the user message, provide the exact Wikivoyage page title and Wikidata QID for each.

For each region, extract:
1. **wikivoyageTitle**: The exact Wikivoyage page title. Look for wikilinks like [[Page Title]] or [[Page Title|Display Name]] in the wikitext. If no wikilink exists, use the region name as-is.
2. **wikidataQID**: The Wikidata QID (e.g. Q12345) if referenced in the wikitext (e.g. in {{Regionlist}} wikidata= parameters). If not in the wikitext, provide your best guess or null.

Respond with JSON only (no markdown fences):
{
  "enrichments": [
    { "name": "Region Name", "wikivoyageTitle": "Page Title", "wikidataQID": "Q12345" }
  ]
}

Rules:
- The "name" field must exactly match one of the regions listed in the user message.
- wikivoyageTitle should be the page title WITHOUT the "en.wikivoyage.org/wiki/" prefix.
- If unsure about a QID, set it to null rather than guessing wrong.
${UNTRUSTED_DATA_RULE}`;

/** The enrichment prompt (AI Call 2). */
export function buildEnrichPrompt(enrichTargets: readonly string[], wikitext: string): ChildReviewPrompt {
  return {
    system: ENRICH_INSTRUCTIONS,
    user: `${fencedWikitext('RAW WIKITEXT:', wikitext)}

=== REGIONS TO ENRICH: ===
${fencedNames(enrichTargets)}

Enrich these ${enrichTargets.length} regions with Wikivoyage titles and Wikidata QIDs.`,
  };
}
