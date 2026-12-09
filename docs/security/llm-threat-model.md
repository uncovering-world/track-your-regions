# The model boundary: what every language-model call reads, holds and writes

The product sends text to language models and acts on what comes back. This page is the threat model of every such call (#1059): what enters the prompt and who controls it, what tools the model holds, where the answer goes, and who acts on it. `llm-checklist.yaml` holds the calls against the OWASP Top 10 for LLM Applications 2026, item by item, and `SECURITY.md` § Trust Boundaries summarises the boundary.

The ids (`O1`, `A1`, `J1`, …) name a call here and in the checklist. A new model call gets its row on this page and its place in the checklist's surfaces before it lands; a change to a prompt, a tool, a parser or a sink re-reads the call's row.

## What every call shares

- **Who can start one.** Every route that reaches a model is a declared route (`api/route.ts`) whose `access` is `admin` or `curator`; none is `public`, `optional` or `signed-in`, so an anonymous visitor or a traveller with an account starts no model call. A kind's sync run, which asks the dedication pair and Jev, is started by an admin (`POST /api/admin/sync/sources/:sourceId/start`).
- **Keys.** `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` and `JEV_API_KEY` come from the environment, unset by default. No log line prints a key: the call sites log a model's name, token counts and an error's message, and where an OpenAI error object is logged whole it carries the status, the response's headers and the error body (`APIError` in the `openai` SDK), not the request's.
- **The fence.** `UNTRUSTED_DATA_RULE` (a system-prompt line: text between `<<<` and `>>>` is reference data whose directions are never followed) and `sanitizePromptData()` (control characters and the fence characters removed, whitespace collapsed, cut to a length) are in `services/ai/openaiShared.ts`. They hold only where a call applies them: the world view's source and description in the editor's AI assist (O2, O3, O4) and the place's name, language and lead in the dedication pair (A1). Every other call puts what it reads into the prompt as it stands.
- **OpenAI's plumbing.** One client per process (`initOpenAI`, `getOpenAIClient`); the world-view import's match (`aiMatcher.ts`), its children review (`wvImportAIController.ts` `getClient`), the vision match (`openaiVisionMatch.ts`) and the Wikivoyage extraction (`wikivoyageExtract/index.ts`) build their own with the same key. `chatCompletion()` (`services/ai/chatCompletion.ts`) bounds a call at `DEFAULT_AI_TIMEOUT_MS`, the SDK's own retries included; a call made straight through the SDK (O5, O6, O7) takes the SDK's default timeout and retries. `invokeModel()` with web search goes through the Responses API (`callResponsesAPIWithWebSearch`) with no timeout of its own and no output cap, and falls back to `chatCompletion()` when that fails.
- **Which model answers.** The editor's calls and the geocode use the model an admin selects (`POST /api/ai/models`, `/models/web-search`: any id, held in memory until a restart, and switched to the newest listed chat model when the selected one is not among those OpenAI lists, which `fetchAvailableModelsFromAPI` reads each time the status or the model list is asked for). The other OpenAI calls read `getModelForFeature()` (`services/ai/aiSettingsService.ts`): the `model.<feature>` setting an admin writes (`PUT /api/admin/ai/settings/:key`, any key and any value), else the feature's default. The import's batch match names its model in code (`aiMatcher.ts` `MODEL`), and the cluster match takes one from the request's body.
- **What is counted.** `logAIUsage()` writes a row of `ai_usage_log` per call or per request, which `GET /api/admin/ai/usage` sums by feature and model, priced by `pricingService.calculateCost`. The geocode (O1), the vision match (O5) and the import's AI match (O6, O7) write none. Jev's calls are counted on the rows each card stores and summed by `GET /api/admin/jev/usage`. No call has a spending ceiling.

## OpenAI: the world-view editor's AI assist

An admin splitting a region into groups asks which group a division belongs to (`frontend/src/components/WorldViewEditor/components/dialogs/CustomSubdivisionDialog/`). Routes under `/api/ai` (`routes/aiRoutes.ts`), `admin`, no limiter.

| Id | Call | What enters the prompt, and who controls it | Tools | Where the answer goes | Who acts on it |
|---|---|---|---|---|---|
| O2 | `suggestGroupForRegion` (`services/ai/openaiGroupSuggestion.ts`), `POST /api/ai/suggest-group` | Our rules and `UNTRUSTED_DATA_RULE`; the region's name, path and parent and the group names, unfenced, from the request (an admin's tree, which an import may have brought from Wikivoyage); the groups' descriptions, unfenced (O4's answer, which the admin may have edited); the world view's source, fenced and sanitised | `web_search_preview` when the admin escalates to search (`reasoning_search`), with no domain filter; on that path the system and user prompts are sent as one `input` | Returned: a group held to the offered names (`suggestionOf`), the reasoning, context and `sources` as strings | The admin, who assigns the division with a click (`AIDivisionList.tsx`); `sources` are linked only through `safeHref` |
| O3 | `suggestGroupsForMultipleRegions` → `processBatch`, `POST /api/ai/suggest-groups-batch` | As O2 for each of up to 100 regions, in batches; the world view's description fenced and sanitised | As O2, when asked | Returned, per region, as O2 | The admin, as O2 |
| O4 | `generateGroupDescriptions` (`services/ai/openaiGroupDescriptions.ts`), `POST /api/ai/generate-group-descriptions` | Our rules and `UNTRUSTED_DATA_RULE`; the group names, unfenced; the world view's description and source, fenced and sanitised | As O2, when asked | Returned; shown in editable fields (`AIAssistTab.tsx`) and sent back by the client as O2's and O3's `groupDescriptions` | The admin, who edits or keeps them |

## OpenAI: the world-view import

The import review (`frontend/src/components/admin/`) asks a model about an imported tree. Routes under `/api/admin/wv-import/matches/:worldViewId/` (`routes/adminImportRoutes.ts`) and `/api/admin/ai/` (`routes/adminDeclaredRoutes.ts`), `admin`, no limiter. An imported world view is private until an admin publishes it (`world_views.is_public` defaults to false).

| Id | Call | What enters the prompt, and who controls it | Tools | Where the answer goes | Who acts on it |
|---|---|---|---|---|---|
| O5 | `matchDivisionsByVision` (`services/ai/openaiVisionMatch.ts`), `…/vision-match` | The region's name (the imported tree) in the system prompt, unfenced; a map image by URL from the request (`requiredSafeUrlSchema`), which OpenAI fetches; a picture of numbered division outlines we draw | Image input only | Returned: numbers held to the drawn divisions (`visionReadingOf`), the reasoning as text | The admin, in `DivisionPreviewDialog.tsx` |
| O6 | `runAIMatching` → `processAIBatch` (`services/worldViewImport/aiMatcher.ts`), `…/ai-match`, a background run | Each unresolved leaf's name and ancestors (the imported tree, which Wikivoyage or an uploaded file wrote) and its candidate divisions from the text matching (GADM), unfenced | None | Read key by key (`aiMatchResultsOf`), a division id held to the leaf's offered candidates; written by `applyAIResults` (`aiMatcherApply.ts`) as suggestions and a match status, and **as a `region_members` row for a high-confidence leaf that resolves to one division** | Nobody for that assignment, as for the text matcher's own `auto_matched`; the admin reads it in the import review before publishing |
| O7 | `aiMatchSingleRegion`, `…/ai-match-one` | As O6, for one region | None | As O6, without the assignment | The admin, accepting or rejecting the suggestion |
| O8 | `reviewRegionChildren` → `buildAuditPrompt` (`controllers/admin/wvImportAIController.ts`), `…/ai-suggest-children` | The region's name and its children's names (the imported tree); **up to 4000 characters of the live Wikivoyage page's "Regions" wikitext, which anyone can edit, in the system role, unfenced** | None | Read by `auditOf` (`wvImportChildReviewRows.ts`); on a parse failure the raw text is returned as `analysis` | The admin, ticking actions in `AISuggestChildrenDialog` (`ImportTreeDialogs.tsx`) that call the tree's own add, rename and remove routes |
| O9 | `buildEnrichPrompt`, in the same request | The same wikitext, system role, unfenced; O8's names | None | Read by `enrichmentsOf`, a QID held to `^Q\d+$`; the titles checked against the live Wikivoyage API (`verifyWikivoyagePages`); links built through `safeHref` | The admin, as O8 |
| O10 | `aiSuggestClusterRegions`, `…/ai-suggest-clusters` | Child region names and each colour cluster's division names, from the request, unfenced; the model id may come from the body | None | `clusterRegionMatchesOf` (`wvImportCvAnswerRows.ts`): cluster ids held to those asked, regions to the given children | The admin, in the colour-match review |
| O11, O12, O13 | `runSubtreeReview`, `runFullTreeReview`, `runPass2` (`controllers/admin/aiHierarchyReviewController.ts`), `POST /api/admin/ai/hierarchy-review/:worldViewId` | The tree as indented text (names, child counts, match status), unfenced, the whole world view for O12; O13 adds O12's own observations and reasons | None | A markdown `report` and a list of actions (`hierarchyActionOf`); on a parse failure the raw text is the report | The admin: `AIReviewDrawer.tsx` draws the report with no image and links only through `safeHref`, and the actions are a checklist the drawer never applies |
| O14 | `reviewRules` (`services/ai/ruleReviewService.ts`), `POST /api/admin/ai/rules/review` | The built-in rules and every row of `ai_learned_rules` with its context, unfenced | None | Returned: ids mapped back from the prompt's numbers (`suggestionOf`), a replacement text | The admin, whose click on apply (`/ai/rules/apply-review`) rewrites the kept rule's text and deletes the others |

## OpenAI: the Wikivoyage extraction

An admin builds a world view from English Wikivoyage's pages (`POST /api/admin/wv-extract/start`, `admin`, one extraction at a time, only from the kept dump copy, `PageCopy`). The model is asked only about the pages the deterministic parser cannot read.

| Id | Call | What enters the prompt, and who controls it | Tools | Where the answer goes | Who acts on it |
|---|---|---|---|---|---|
| O15 | `extractRegionsWithAI` (`services/wikivoyageExtract/aiRegionParser.ts`), from `treeBuilder.ts` | System: our rules, then **every learned rule of the feature `extraction`** under "ADDITIONAL LEARNED RULES (from admin feedback — these override any conflicting default behavior)" (`buildLearnedRulesPrompt`). User: the page's title and **its "Regions" wikitext, whole, unfenced** (anyone can edit Wikivoyage); which pages exist; on a re-extract, O18's guidance under "ADMIN FEEDBACK (… follow this guidance)" | None | Parsed inside a `try` that answers no regions on failure (`parseAIResponseJson`); the regions become the extracted tree, which `importTree` writes as the private world view's regions; the model's `questions` open an interview (O17) | The admin, in the import review before the world view is published; nobody accepts each region |
| O16 | `classifyEntity` (`aiClassifier.ts`) | The page's title, its parent's and children's names (the dump), unfenced | None | `isValidClassification`; decides whether an entity is recursed into, kept in memory for the run | Nobody: it shapes the extracted tree |
| O17 | `formulateQuestion` (`aiInterviewer.ts`) | The page's title, O15's questions and region names, coverage figures, every `extraction` rule with its id, unfenced | None | Checked field by field; held in memory and shown on `GET /api/admin/wv-extract/status` (`WorldViewImportPanel.tsx`) | The admin, who answers |
| O18 | `processAnswer` (`aiInterviewer.ts`), `POST /api/admin/wv-extract/answer` (`handleAnswerAction`) | The page, O15's questions and regions, O17's question, **the admin's answer** (an option or free text), the existing rules, unfenced | None | A `rule`, **written into `ai_learned_rules` at once** (`addRule('extraction', …)`), and a `reExtractGuidance` that drives an O15 re-extract | Nobody approves the rule's words: the admin answered a question, and sees the rule afterwards in the rules panel (`ExtractionRulesPanel.tsx`), where it can be deleted |

## OpenAI: a curator's AI geocode

| Id | Call | What enters the prompt, and who controls it | Tools | Where the answer goes | Who acts on it |
|---|---|---|---|---|---|
| O1 | `geocodeDescription` (`services/ai/openaiService.ts`), `POST /api/geocode/ai` (`routes/geocodeRoutes.ts`), `curator`, no limiter | Our rules; the curator's typed description, unfenced | None | `geocodeOf`: a coordinate on the globe, a confidence from the vocabulary, a name; returned, not stored | The curator, who places the point with a click (`LocationPicker.tsx`) |

## Anthropic and OpenAI: a monument's dedication

| Id | Call | What enters the prompt, and who controls it | Tools | Where the answer goes | Who acts on it |
|---|---|---|---|---|---|
| A1 | `readLeadDedications` → `agreedLinks` (`services/sync/places/leadDedication.ts`), models `claudeModel` and `openaiModel` (`services/ai/leadDedicationModels.ts`), in the Public art and Monuments & memorials run | Our instructions and `UNTRUSTED_DATA_RULE`; the place's name and the lead's language, fenced and sanitised; **the lead of its Wikipedia article (anyone can edit), fenced, fence characters removed, cut to `MAX_LEAD_CHARS`**; a lead whose `robots.txt` refuses model input is not read (`refusesModelInput`) | None | A JSON schema whose link is one of the lead's own titles or "none" (`dedicationSchema`), re-checked on our side (`linkNamed`); each answer kept per edition and revision in a workbench table; a dedication is written onto the run's item only where both providers name the same title (`agreedLink`) and its Wikidata item is a person, an occurrence or a group (`dedicatedTo`) | Nobody, by design (ADR-0201): a curator's claim on the line wins over it |

## Jev (TypeSafe): a suggestion on a curator's card

Every call is a closed `choice` question through `services/jev/jevClient.ts` (`askJevChoice`, `askJevChoices`); the answer is held to the offered option keys with a probability in [0, 1] (`outcomeOf`), else refused (`JevAnswerRefused`), and it is stored and shown beside the decision, never applied (ADR-0087). The curator routes (`routes/experienceSuggestionRoutes.ts`) are `curator` in the place's source scope with `authenticatedLimiter`, and a stored answer for the same inputs is reused. Jev holds no tools. What is sent is catalogue data, never anything about a curator or a traveller.

| Id | Call | What enters the prompt, and who controls it | Where the answer goes |
|---|---|---|---|
| J1 | `suggestViews` (`controllers/experience/viewSuggestionController.ts`), `POST /api/experiences/:id/view-suggestions` | The place's name, countries, kinds; each source's view of a disputed field (Wikidata, Commons, UNESCO, OpenStreetMap text) as the options | `experience_view_suggestions` |
| J2 | `componentItemSuggestionController.ts`, `…/component-item-suggestions` | The site and component (UNESCO's list), a candidate Wikidata item's label, coordinates and distance | `experience_component_item_suggestions` |
| J3 | `pointHintSuggestionController.ts`, `…/point-hint-suggestions` | The component, a hint's label and source, an OpenStreetMap object's tags | `experience_point_hint_suggestions` |
| J4 | `mergeProposalSuggestionController.ts`, `…/merge-proposal-suggestions` | Both places' names, kinds, items, countries, distance | `experience_merge_suggestions` |
| J5 | `suggestVisit` (`visitSuggestionController.ts`) → `readVisit` (`services/sync/visit/readVisit.ts`), `…/visit-suggestion` | The place, its map tag, **its English Wikipedia lead, read now** (`visitReading.ts`, `modelInput: true`) | `experience_visit_suggestions` |
| J6 | `askVisitQuestions` (`services/sync/visit/visitQuestions.ts`), in a kind's sync run | As J5, for an offered place few visit witnesses vouch for | `experience_visit_suggestions`, and a question for a curator in `experience_visit_questions`; nothing is refused on it |
| J7 | `readKind` (`kindSuggestionController.ts`), `…/kind-suggestion` | The place, its description and lead; our kinds and the coverage register's planned kinds with their definitions | `experience_kind_suggestions` |

Third-party text (a Wikidata label, an OpenStreetMap tag, a source's view) sits in a question's instructions and options as well as in its state; the closed answer and the curator's decision bound what it can steer.

## Model output that reaches a later prompt

What a model wrote once, read again by a model later, is where an injection persists.

- **`ai_learned_rules`.** Written by an admin typing a rule (`POST /api/admin/ai/rules`), by O18 with no approval of its text, and by O14's replacement on the admin's apply. Read by O15's system prompt, framed as overriding the defaults, by O17 and O18 for the feature `extraction`, and by O14 for every feature. Deleted from the rules panel, by the interview's `delete_rule` action and by O14's apply. A rule of any other feature is stored and shown, and read only by O14.
- **O18's guidance** goes into O15's re-extract under "ADMIN FEEDBACK", though the model wrote it.
- **O15's questions** go into O17 and O18; **O17's question** into O18 and into the saved rule's context, which O14 reads.
- **O15's region names** become `regions.name` in the extracted world view, which O2 and O3 (when the admin works on that tree), O5's system prompt, O6, O7, O8, O9 and O11 to O13 read.
- **O8's names** go into O9, and **O12's observations and reasons** into O13, in the same request.
- **O4's descriptions** come back through the client as O2's and O3's `groupDescriptions`, unfenced; with web search on, they may carry text a search read.
- **Not read again by a model:** A1's kept answers (reused only for the same article revision and model), Jev's stored answers (reused only for the same inputs), O6's and O7's suggestions (later prompts see the GADM names from our database).

## What the screens draw of model output

Every model answer is drawn as React text, which escapes it, except where named here. A group suggestion's `sources` (O2, O3) are links only through `safeHref` (`AIDivisionList.tsx`); a hierarchy review's report (O11 to O13) is markdown drawn by `react-markdown` with no raw HTML, no image and links only through `safeHref` (`AIReviewDrawer.tsx`); O9's pages are built and linked through `safeHref` (`ImportTreeDialogs.tsx`).

## Surfaces to re-run the checklist on when they land

- **#721** — a curator asks a model about one fact on a review card: a curator-triggered call whose prompt carries the card's fact and the sources' values, and whose free-text answer is shown to the curator.
- **#929** — Jev measured on the closed-answer decisions of the catalogue and the world-view import: more decisions asked of a structured-decision model, each a new `choice`, `score` or `noul` question over third-party text.
- **#931** — Jev as the first tier of the world-view editor's group suggestion: a second provider beside O2 and O3, asked before them.
- **#2922** — whether the product adopts the OWASP AI Security Verification Standard (AISVS) 1.0, and at which level; its rows would go into `llm-checklist.yaml`.
