/**
 * The rules the extraction interview's AI proposed from the admin's answers,
 * each waiting for the admin to save or discard it.
 *
 * A proposed rule is the AI's wording of an answer about a page anyone can
 * edit, and once saved every later extraction follows it. So it is shown
 * before it is saved, in a field the admin can edit, and only the save button
 * writes it (#2926). The server holds it until then, past the end of its run,
 * so a reload shows it again; only a server restart drops it unsaved.
 */

import { useState } from 'react';
import { Alert, Box, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LEARNED_RULE_TEXT_MAX } from '@tyr/shared/learnedRules';
import { discardProposedRule, saveProposedRule } from '../../api/admin/wikivoyageExtract';
import type { ProposedRule } from '../../api/admin/wikivoyageExtract';
import { queryKeys } from '../../api/queryKeys';

function ProposedRuleCard({ proposal }: { proposal: ProposedRule }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState(proposal.text);
  const settle = useMutation({
    mutationFn: (save: boolean) => (save
      ? saveProposedRule(proposal.id, text.trim())
      : discardProposedRule(proposal.id)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.admin.wvExtractStatus }),
  });

  return (
    <Paper variant="outlined" sx={{ p: 1.5, borderColor: 'info.main' }}>
      <Typography variant="subtitle2">Save this rule for every later extraction?</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        The AI wrote it from your answer about {proposal.pageTitle}. Edit it first if it says more than you meant.
      </Typography>
      <TextField
        label="Rule"
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={settle.isPending}
        multiline
        fullWidth
        size="small"
        slotProps={{ htmlInput: { maxLength: LEARNED_RULE_TEXT_MAX } }}
      />
      {settle.isError && (
        <Alert severity="error" sx={{ mt: 1 }}>{settle.error.message}</Alert>
      )}
      <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
        <Button
          size="small"
          variant="contained"
          onClick={() => settle.mutate(true)}
          disabled={settle.isPending || !text.trim()}
        >
          Save this rule
        </Button>
        <Button size="small" color="inherit" onClick={() => settle.mutate(false)} disabled={settle.isPending}>
          Discard this rule
        </Button>
      </Box>
    </Paper>
  );
}

export function ProposedRulesList({ proposals }: { proposals: ProposedRule[] | undefined }) {
  if (!proposals || proposals.length === 0) return null;
  return (
    <Stack spacing={1.5} sx={{ mb: 3 }}>
      {proposals.map(proposal => <ProposedRuleCard key={proposal.id} proposal={proposal} />)}
    </Stack>
  );
}
