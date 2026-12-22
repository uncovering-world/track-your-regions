import type { ReactNode } from 'react';
import { Box, Container, Link, Typography } from '@mui/material';
import type { Link as RouterLink } from 'react-router';
import type { SiteDetails } from '../../api/client.generated';
import { THIRD_PARTIES } from '../../constants/thirdPartyHosts';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { useSiteDetails } from '../../hooks/useSiteDetails';
import { ReadFailedNote } from '../shared/ReadFailedNote';
import { EmailLink } from './EmailLink';
import { FactTable, type Fact } from './FactTable';
import {
  ACCOUNT_FACTS, BROWSER_COLUMNS, BROWSER_FACTS, DELETION_TERM, everybodyFacts, RECORD_COLUMNS, SENT_COLUMNS, SENT_FACTS, THIRD_PARTY_COLUMNS,
} from './privacyFacts';

const THIRD_PARTY_FACTS: readonly Fact[] = THIRD_PARTIES.map(({ name, hosts, what, when }) => ({
  name,
  detail: hosts.map((host) => (
    <Typography key={host} variant="caption" component="div" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{host}</Typography>
  )),
  cells: [what, when],
}));

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box component="section" sx={{ mt: 4 }}>
      <Typography variant="h6" component="h2" gutterBottom>{title}</Typography>
      {children}
    </Box>
  );
}

const Text = ({ children }: { children: ReactNode }) => <Typography sx={{ mb: 1, maxWidth: '70ch' }}>{children}</Typography>;

/** Who to write to, as far as this deployment says it. */
function Contact({ site, PageLink }: { site: SiteDetails; PageLink: typeof RouterLink }) {
  const { operatorName, operatorAddress, operatorEmail } = site;
  return (
    <>
      <Text>{operatorName ? <>This site is run by {operatorName}.</> : 'This site is run by its operator, who has given no name here.'}</Text>
      <Text>
        {operatorEmail
          ? <>To correct your name or email, or to ask about your data, write to <EmailLink address={operatorEmail} />.</>
          : 'To correct your name or email, or to ask about your data, write to the operator of this site.'}
        {operatorAddress && <> The <Link component={PageLink} to="/legal-notice">legal notice</Link> gives a postal address.</>}
      </Text>
    </>
  );
}

/**
 * What the product records about a person, why, for how long, who else sees it
 * and what they can do about it (#1177). It says what the code does, and claims
 * no law is met by it. The rows are in `privacyFacts.tsx`, the servers the
 * browser contacts in `constants/thirdPartyHosts.ts`.
 *
 * The router's link is the shell's to hand over: the page is a chunk of its
 * own, and a router import there moves the router between the shell's chunks
 * (`docs/tech/performance.md` § The shell's shared code in one chunk).
 */
export function PrivacyPage({ PageLink }: { PageLink: typeof RouterLink }) {
  useDocumentTitle('Privacy');
  const { data: site, isError, refetch } = useSiteDetails();
  return (
    <Container component="main" maxWidth="md" sx={{ py: 4 }}>
      <Typography variant="h5" component="h1" gutterBottom>Privacy</Typography>
      <Text>
        This page says what this site records about you, why, for how long, and who else sees it.
        You can use the map and Discover without an account, and the site then records only what is under <em>Recorded for everybody</em>.
      </Text>
      <Text>There are no ads here and no visitor statistics.</Text>
      {isError && (
        <ReadFailedNote sx={{ mt: 2 }} onRetry={() => void refetch()}>
          Who runs this site and how long its request log is kept did not load.
        </ReadFailedNote>
      )}

      <Section title="What you can do">
        <Text>
          <Link component={PageLink} to="/account#your-data">Download your data</Link> as a file, whenever you like.
        </Text>
        <Text>
          <Link component={PageLink} to="/account#delete-account">Delete your account</Link>.
          It is hidden at once and erased {DELETION_TERM} later. Sign in before then to keep it, or to erase it at once.
        </Text>
        {site && <Contact site={site} PageLink={PageLink} />}
      </Section>

      <Section title="Recorded for everybody">
        <FactTable label="Recorded for everybody" columns={RECORD_COLUMNS} facts={everybodyFacts(site?.hostLogDays)} />
      </Section>

      <Section title="Recorded with your account">
        <FactTable label="Recorded with your account" columns={RECORD_COLUMNS} facts={ACCOUNT_FACTS} />
        <Text>
          The site never asks your device where you are. A visit points at a place in the catalogue, not at your own position.
        </Text>
        <Text>
          When two records of one place are merged, the merge keeps a copy of the visits it moved, until your account is erased.
        </Text>
        <Text>
          An account whose email was never confirmed is kept too. To have it erased, confirm the email or write to the operator.
        </Text>
        <Text>
          The operator may keep backups of the database. Erased data stays in a backup until that backup is deleted.
        </Text>
      </Section>

      <Section title="If you are a curator">
        <Text>
          What you change in the catalogue is kept with your name, the time and your notes.
          Other curators and admins see it, so that each change can be checked.
        </Text>
        <Text>
          It stays after your account is erased, without your name. A few of these records keep the account&apos;s number, which then leads to nobody.
        </Text>
      </Section>

      <Section title="Who sees it on this site">
        <Text>Your visits, trips and notes are shown to you alone.</Text>
        <Text>An admin can look up the name, email and role of an account, and sees the picture of a curator.</Text>
        <Text>The operator runs the database and can read what is in it, but not your password.</Text>
      </Section>

      <Section title="What your browser keeps">
        <Text>
          One cookie keeps you signed in, and the site sets no other. It is strictly necessary: without it you would sign in again each time you open the site.
          It goes when you sign out, or after 7 days without a visit.
        </Text>
        <Text>The site also keeps these in your browser:</Text>
        <FactTable label="What your browser keeps" columns={BROWSER_COLUMNS} facts={BROWSER_FACTS} />
      </Section>

      <Section title="Who else your browser contacts">
        <Text>
          Maps and pictures come from other organisations. Each of them sees your IP address, your browser&apos;s name, the address of this site, and what was asked for.
        </Text>
        <FactTable label="Who else your browser contacts" columns={THIRD_PARTY_COLUMNS} facts={THIRD_PARTY_FACTS} />
        <Text>
          Wikimedia sets cookies of its own when it sends a picture.
          When a picture or a map&apos;s letters fail to load, your browser may report it to Wikimedia or to Cloudflare, because they ask it to.
          A link to another site contacts it only when you follow the link.
        </Text>
      </Section>

      <Section title="What this site passes on">
        <FactTable label="What this site passes on" columns={SENT_COLUMNS} facts={SENT_FACTS} />
      </Section>
    </Container>
  );
}
