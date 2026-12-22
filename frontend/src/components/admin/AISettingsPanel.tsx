/**
 * AI Settings Panel
 *
 * Admin page for AI model configuration and usage dashboard.
 */

import { useState } from 'react';
import {
  Box,
  Typography,
  Card,
  CardContent,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Select,
  MenuItem,
  Chip,
  Snackbar,
  Alert,
  CircularProgress,
  Tooltip,
  Button,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { plural } from '../../utils/plural';
import {
  getAISettings,
  updateAISetting,
  getAIUsage,
  updatePricing,
  type AIModelOption,
} from '../../api/admin/ai';
import { queryKeys } from '../../api/queryKeys';
import { AISpendingLimitsCard } from './AISpendingLimitsCard';
import { formatCost } from './aiCost';
import { JevUsageCard } from './JevUsageCard';
import { JEV_COMPONENT_RUNS_SETTING, MODEL_SETTING_KEYS, type AISettingKey, type ModelSettingKey } from '@tyr/shared/aiSettings';
import { featureModel } from './featureModel';
import { unavailableMark } from './unavailableMark';

/** One row per feature whose model a setting chooses (`MODEL_SETTING_KEYS`), so no row saves a setting nothing reads (#2931). */
const FEATURE_LABELS: Record<ModelSettingKey, { label: string; description: string }> = {
  'model.hierarchy_review': { label: 'Hierarchy Review', description: 'Reviews the import tree for structural issues (missing regions, odd nesting, depth imbalance). Triggered by the "AI Review" button in the import tree toolbar.' },
  'model.review_children': { label: 'Suggest Children', description: 'Fetches a region\'s Wikivoyage page, extracts listed sub-regions, and uses AI to identify missing children. Triggered by the sparkle button on nodes with a source URL.' },
  'model.extraction': { label: 'Extraction (Wikivoyage)', description: 'Classifies ambiguous Wikivoyage pages during region extraction (is this a region, a city, or a redirect?). Runs during the initial Wikivoyage import.' },
  'model.extraction_interview': { label: 'Extraction Interview', description: 'Formulates and processes questions about ambiguous region classifications during extraction. Works alongside the extraction model.' },
  'model.rule_review': { label: 'Rule Review', description: 'Reviews learned AI rules for duplicates and contradictions. Triggered from the Extraction Rules panel.' },
  'model.vision_match': { label: 'Vision Match', description: 'Uses GPT-4o vision to identify which GADM divisions fall within a region by analyzing the region\'s map image. Triggered by the "Suggest with AI" button in the union/split preview dialog.' },
  'model.cv_cluster_match': { label: 'CV Cluster Match', description: 'Matches K-means color clusters to Wikivoyage region names using geographic knowledge of GADM division names. Triggered by "AI Suggest" in the CV match assignment review.' },
  'model.lead_dedication': { label: 'Dedication from a lead', description: 'Reads whom a monument was raised for from the opening of its English Wikipedia article, beside Claude Haiku. A dedication is written only where both name the same linked article. Runs during the Public art and Monuments & memorials sync, for an article whose text changed.' },
};

/** Maps raw feature names (from DB) to display labels */
const RAW_FEATURE_LABELS: Record<string, string> = {
  matching: 'AI Matching',
  hierarchy_review: 'Hierarchy Review',
  review_children: 'Suggest Children',
  extraction: 'Extraction',
  extraction_interview: 'Extraction Interview',
  subdivision_assist: 'Subdivision Assist',
  rule_review: 'Rule Review',
  vision_match: 'Vision Match',
  cv_cluster_match: 'CV Cluster Match',
  lead_dedication: 'Dedication from a lead',
  geocode: 'AI Geocode',
};

/**
 * Estimated total token usage for a standard full session of each feature.
 * Extraction: ~400 ambiguous pages (7% of ~5700) × ~1K in / ~200 out per call
 * Hierarchy review: ~50 flagged nodes × ~1.5K in / ~400 out per node
 */
const SESSION_ESTIMATES: Partial<Record<ModelSettingKey, { inputTokens: number; outputTokens: number; session: string; description: string }>> = {
  'model.extraction': { inputTokens: 400_000, outputTokens: 80_000, session: 'Full Wikivoyage extraction (~5,700 regions)', description: '~400 AI calls for ambiguous region pages (7% of total)' },
  'model.extraction_interview': { inputTokens: 50_000, outputTokens: 15_000, session: 'Interview for ambiguous extractions', description: '~30 questions × 2 calls each (formulate + process answer)' },
  'model.hierarchy_review': { inputTokens: 75_000, outputTokens: 20_000, session: 'Review all flagged hierarchy nodes', description: '~50 flagged nodes × AI review for missing children' },
  'model.review_children': { inputTokens: 3_000, outputTokens: 1_000, session: 'Single suggest-children call', description: '~1 call per region: Wikivoyage page + AI analysis for missing sub-regions' },
  'model.rule_review': { inputTokens: 2_000, outputTokens: 1_000, session: 'Review learned rules', description: '1 call to analyze all rules for duplicates/contradictions' },
  'model.vision_match': { inputTokens: 5_000, outputTokens: 500, session: 'Single vision match call', description: '1 GPT-4o vision call per region: image analysis + division list matching' },
  'model.cv_cluster_match': { inputTokens: 4_000, outputTokens: 500, session: 'Single cluster-to-region match', description: '1 call per CV match: division names per cluster → region name mapping' },
  'model.lead_dedication': { inputTokens: 130_000, outputTokens: 130_000, session: 'First sync of Public art and Monuments & memorials', description: 'About 160 leads. Later syncs ask only about changed articles.' },
};

function formatTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}K`;
  return tokens.toString();
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function sessionCostInfo(model: AIModelOption, featureKey: ModelSettingKey): { cost: string; session: string; tooltip: string } | null {

  const est = SESSION_ESTIMATES[featureKey];
  if (!est) return null;
  const cost = (est.inputTokens / 1_000_000) * model.inputPer1M + (est.outputTokens / 1_000_000) * model.outputPer1M;
  return {
    cost: `~${formatCost(cost)}`,
    session: est.session,
    tooltip: `${est.description}\n~${formatTokens(est.inputTokens)} in / ~${formatTokens(est.outputTokens)} out`,
  };
}

export function AISettingsPanel() {
  const queryClient = useQueryClient();
  const [snackbar, setSnackbar] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({
    open: false, message: '', severity: 'success',
  });
  const { data: settingsData, isLoading: settingsLoading, isError: settingsError, error: settingsErrorObj } = useQuery({
    queryKey: queryKeys.ai.settings,
    queryFn: getAISettings,
  });

  const { data: usageData, isLoading: usageLoading, isError: usageError, error: usageErrorObj } = useQuery({
    queryKey: queryKeys.ai.usage,
    queryFn: getAIUsage,
    refetchInterval: 30_000,
  });

  const updateMutation = useMutation({
    mutationFn: ({ key, value }: { key: AISettingKey; value: string }) => updateAISetting(key, value),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.ai.settings });
      setSnackbar({ open: true, message: 'Model updated', severity: 'success' });
    },
    onError: (err: Error) => {
      setSnackbar({ open: true, message: `Failed: ${err.message}`, severity: 'error' });
    },
  });

  const pricingMutation = useMutation({
    mutationFn: updatePricing,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.ai.settings });
      setSnackbar({
        open: true,
        message: `Pricing updated: ${plural(data.modelsUpdated, 'price')} changed, ${plural(data.modelsAdded, 'model')} added, ${plural(data.totalModels, 'model')} priced`,
        severity: 'success',
      });
    },
    onError: (err: Error) => {
      setSnackbar({ open: true, message: `Failed to update pricing: ${err.message}`, severity: 'error' });
    },
  });

  return (
    <Box>
      <Typography variant="h4" gutterBottom>
        AI Settings
      </Typography>

      {/* Card 1: Model Configuration */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 1 }}>
            <Typography variant="h6">
              Model Configuration
            </Typography>
            <Button
              size="small"
              variant="outlined"
              startIcon={pricingMutation.isPending ? <CircularProgress size={14} /> : <RefreshIcon />}
              onClick={() => pricingMutation.mutate()}
              disabled={pricingMutation.isPending}
            >
              Update Pricing
            </Button>
          </Box>
          {settingsLoading && (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}>
              <CircularProgress size={24} />
            </Box>
          )}
          {!settingsLoading && (settingsError || !settingsData) && (
            <Alert severity="error">
              Failed to load AI settings{settingsErrorObj instanceof Error ? `: ${settingsErrorObj.message}` : ''}.
            </Alert>
          )}
          {!settingsLoading && !settingsError && settingsData && (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Feature</TableCell>
                  <TableCell>Model</TableCell>
                  <TableCell>Price per 1M tokens</TableCell>
                  <TableCell>Est. Full Session</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {MODEL_SETTING_KEYS.map(key => {

                  // A choice OpenAI retired is kept as chosen and shown, while the feature runs on its default (#3140).
                  const { chosen: currentValue, retired, runsOn } = featureModel(settingsData, key);
                  const models = settingsData.models;
                  // Priced as the model the feature runs on: a retired choice is no longer among the models.
                  const currentModel = models.find(m => m.id === runsOn);
                  const info = currentModel ? sessionCostInfo(currentModel, key) : null;
                  const unavailable = unavailableMark(settingsData.settings, key, currentValue);
                  return (
                    <TableRow key={key}>
                      <TableCell>
                        <Tooltip title={FEATURE_LABELS[key].description} placement="right">
                          <span>{FEATURE_LABELS[key].label}</span>
                        </Tooltip>
                      </TableCell>
                      <TableCell>
                        <Select
                          size="small"
                          value={currentValue}
                          onChange={e => updateMutation.mutate({ key, value: e.target.value })}
                          sx={{ minWidth: 200 }}
                        >
                          {retired && <MenuItem value={currentValue} disabled>{currentValue}</MenuItem>}
                          {models.map(m => (
                            <MenuItem key={m.id} value={m.id}>{m.id}</MenuItem>
                          ))}
                        </Select>
                        {retired && (
                          <Typography variant="caption" color="error" component="p" sx={{ mt: 0.5, maxWidth: 320 }}>
                            OpenAI has retired {currentValue}. This runs on {runsOn} until you pick another model.
                          </Typography>
                        )}
                        {unavailable && !retired && (
                          <Typography variant="caption" color="error" component="p" sx={{ mt: 0.5, maxWidth: 320 }}>
                            On {formatDate(unavailable.at)}, OpenAI told a run that it no longer serves {unavailable.model}. Pick another model.
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" color="text.secondary">
                          {currentModel ? `$${currentModel.inputPer1M} in / $${currentModel.outputPer1M} out` : '-'}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        {info ? (
                          <Tooltip title={info.tooltip}>
                            <Box>
                              <Typography variant="body2" color="text.secondary">
                                {info.cost}
                              </Typography>
                              <Typography variant="caption" color="text.disabled">
                                {info.session}
                              </Typography>
                            </Box>
                          </Tooltip>
                        ) : (
                          <Typography variant="body2" color="text.secondary">-</Typography>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Card 1.5: CV Pipeline Implementation */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Typography variant="h6" gutterBottom>
            CV Pipeline Implementation
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Switch the entire CV color-match pipeline between JavaScript (OpenCV.js WASM) and Python (OpenCV + scikit-image).
          </Typography>
          <Select
            size="small"
            value={settingsData?.settings?.['cv_pipeline_implementation'] ?? 'javascript'}
            onChange={(e) => updateMutation.mutate({
              key: 'cv_pipeline_implementation',
              value: e.target.value,
            })}
            sx={{ minWidth: 280 }}
          >
            <MenuItem value="javascript">JavaScript (OpenCV.js WASM)</MenuItem>
            <MenuItem value="python">Python (OpenCV + scikit-image)</MenuItem>
          </Select>
        </CardContent>
      </Card>

      {/* What Jev reads with no card opened: component candidates (#3138) and near places (#3370) */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Typography id="jev-component-runs-label" variant="h6" gutterBottom>
            Jev reads component candidates and near places
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            After a World Heritage run or a new Wikidata copy, Jev reads the candidates for World Heritage components. The
            ones it is sure of are answered without a curator.
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            After every run it also reads the open pairs of near places. Where it is sure of two places, and the two stand
            apart on the ground, the pair is answered too. A curator answers the rest.
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Each reading asks at most 1,000 questions, about four cents. Off, Jev reads a pair or a candidate only when its
            card is opened or an admin searches. Runs then record only candidates of the same name at the point.
          </Typography>
          <Select
            size="small"
            labelId="jev-component-runs-label"
            value={settingsData?.settings?.[JEV_COMPONENT_RUNS_SETTING] ?? 'on'}
            onChange={(e) => updateMutation.mutate({ key: JEV_COMPONENT_RUNS_SETTING, value: e.target.value })}
            sx={{ minWidth: 280 }}
          >
            <MenuItem value="on">On</MenuItem>
            <MenuItem value="off">Off</MenuItem>
          </Select>
        </CardContent>
      </Card>

      <AISpendingLimitsCard />

      {/* Card 2: Usage Dashboard — aggregated by model+feature */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Typography variant="h6" gutterBottom>
            Usage Dashboard
          </Typography>

          {usageLoading && (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}>
              <CircularProgress size={24} />
            </Box>
          )}
          {!usageLoading && (usageError || !usageData) && (
            <Alert severity="error">
              Failed to load AI usage data{usageErrorObj instanceof Error ? `: ${usageErrorObj.message}` : ''}.
            </Alert>
          )}
          {!usageLoading && !usageError && usageData && (
            <>
              {/* Summary chips */}
              <Box sx={{ display: 'flex', gap: 2, mb: 3 }}>
                <Chip label={`Today: ${formatCost(usageData?.today ?? 0)}`} color="primary" variant="outlined" />
                <Chip label={`This Month: ${formatCost(usageData?.thisMonth ?? 0)}`} color="primary" variant="outlined" />
                <Chip label={`All Time: ${formatCost(usageData?.allTime ?? 0)}`} color="primary" />
              </Box>

              {/* Usage table — grouped by model+feature */}
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Feature</TableCell>
                      <TableCell>Model</TableCell>
                      <TableCell align="right">Total Calls</TableCell>
                      <TableCell align="right">Tokens (in/out)</TableCell>
                      <TableCell align="right">Total Cost</TableCell>
                      <TableCell align="right">Avg / Call</TableCell>
                      <TableCell>Last Used</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {(usageData?.byModelFeature ?? []).length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} align="center">
                          <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
                            No AI usage recorded yet
                          </Typography>
                        </TableCell>
                      </TableRow>
                    ) : (
                      usageData!.byModelFeature.map(row => (
                        <TableRow key={`${row.feature}-${row.model}`}>
                          <TableCell>{RAW_FEATURE_LABELS[row.feature] ?? row.feature}</TableCell>
                          <TableCell>{row.model}</TableCell>
                          <TableCell align="right">{row.totalCalls.toLocaleString()}</TableCell>
                          <TableCell align="right">
                            <Tooltip title={`${row.totalPromptTokens.toLocaleString()} in / ${row.totalCompletionTokens.toLocaleString()} out`}>
                              <span>{formatTokens(row.totalPromptTokens)} / {formatTokens(row.totalCompletionTokens)}</span>
                            </Tooltip>
                          </TableCell>
                          <TableCell align="right">{formatCost(row.totalCost)}</TableCell>
                          <TableCell align="right">{formatCost(row.avgCostPerCall)}</TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDate(row.lastUsed)}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </>
          )}
        </CardContent>
      </Card>

      <JevUsageCard />

      <Snackbar open={snackbar.open} autoHideDuration={3000} onClose={() => setSnackbar(s => ({ ...s, open: false }))}>
        <Alert severity={snackbar.severity} onClose={() => setSnackbar(s => ({ ...s, open: false }))}>
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}
