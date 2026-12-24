# ADR-0282: A sign-in while an account waits to be erased only cancels that or erases it now

**Date:** 2026-12-22
**Status:** Accepted — decisions 5 (the links and the answer to a sign-up) and 7 (an address never verified) narrowed by [ADR-0310](0310-an-account-exists-only-once-its-address-is-proven.md)
**Issue:** [#1176](https://github.com/uncovering-world/track-your-regions/issues/1176)

---

## Context

An account its owner asks to delete is hidden at once and erased 14 days later, and until then a
sign-in offers only to cancel that or to erase now. The maintainer decided so on 2026-11-17
([ADR-0225](0225-the-catalogue-has-one-model-of-records-sources-time-relations-works-regions-and-visits.md)
decision 47). The days are there because a request can be a mistake or a stolen session's.

What the decision leaves open is how a person who has no session proves who they are for either
choice, and what every other way into an account does while it waits. A session here is an access
token that is valid for 15 minutes whatever the database says, and a refresh token held in the
database ([ADR-0007](0007-jwt-with-httponly-refresh-tokens.md)). A sign-in or a refresh can be under
way at the moment of the request.

## Decision

1. **The owner shows again that they are the owner.** An account with a password asks for it, and a
   wrong one spends the same attempts a sign-in does. An account with none asks for a sign-in at most
   ten minutes old. The access token a sign-in issues says when it was (`auth_time`), and a refreshed
   one does not, so a refresh never makes a sign-in look fresh.
2. **A waiting account starts no session.** The one statement that starts a session holds the
   account's row and asks whether it waits, so a sign-in or a refresh beside the request either comes
   first and is revoked with the rest, or starts nothing. The access tokens issued before the request
   are refused by a cut: the account's number and the moment, kept for as long as they live. The server
   asks it from its memory. The database keeps it as well (`access_token_cuts`), written with the
   request and read when the server starts, with no key to the account, since it has to outlive one
   erased at once.
3. **A right sign-in during the days is answered with the date and a one-time token, and no session.**
   The token cancels the deletion, which also signs the person in, or erases the account now. It is
   32 random bytes held in the server's memory for ten minutes, is used up by either, and answers only
   the request it was given for. It is no JWT, so nothing that takes an access token takes it, and it
   travels in a body, never in an address. A wrong password learns nothing of the deletion.
4. **An OAuth callback's code stands for the sign-in, not for a session.** The exchange starts the
   session, so a code under way when the request is made is answered as in decision 3.
5. **Every other way in stays shut, and none cancels the deletion by itself:**
   - *Email verification*: the links sent before the request are deleted with it, and one made since
     signs nobody in.
   - *Registering the same address*: it is still taken, and the answer is the one every taken address
     gets. The address is free once the account is erased.
   - *A provider that proves the same address*: it signs in to that account, as it does on any other
     day, and is answered as in decision 3. It links nothing and makes no second account.
   - *Password reset*: the product has none yet (#640). One built later may change a waiting
     account's password, and must start no session and leave the deletion standing: the person signs
     in with the new password and chooses.
6. **An account that waits is, to everybody else, an account that is gone.** Its acts name "a deleted
   account" and carry no id, and no directory, search or filter finds it. Cancelling brings all of it back.
7. **The database refuses to lose its last admin**, whoever asks: the owner, another admin or a
   statement by hand. An admin who waits to be erased is not one who remains, and neither is one nobody
   can sign in as, such as the build's own account
   ([ADR-0257](0257-a-build-from-an-empty-database-drives-the-admin-api-stage-by-stage.md)) or one whose
   only way in is a password and whose address was never verified.
8. **The person gets a letter** with the date and how to keep the account, since the owner of a stolen
   session has no other way to learn of the request. It holds no link that acts, and a letter that
   fails changes nothing.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| A full session during the days, with a banner that offers to cancel | The account is hidden and its data is going. Ticks made in it would be lost, and a stolen session could go on living in it. |
| Signing in cancels the deletion by itself, as several services do | A person who signs in to look, or a thief who does, undoes a decision nobody took back. |
| A link in the letter that cancels | Whoever reads the mailbox decides, and the link sits in addresses and logs. Signing in asks for the account's own proof. |
| The one-time token as a JWT with an audience of its own | Used once, it needs a memory anyway, and a signature check that forgets the audience would take it for an access token. |
| The access token's state read from the database on every request | Every read of a signed-in person would pay for a case that lasts 15 minutes after a rare act. |
| Freshness kept through refreshes, as the time of the first sign-in | It needs a column on every refresh token, for the accounts with no password alone. |

## Consequences

**Positive:**
- Nothing works on the account from the moment of the request, on any device, and one statement holds that.
- The routes that cancel and erase take nothing a leaked access token could open.

**Negative / Trade-offs:**
- The one-time tokens and the OAuth codes live in one process's memory, as the list of signed-out
  tokens does, and a cut made by one process reaches another only when that one starts. A second
  server process would need them shared.
- A restart loses the one-time tokens: the person signs in again.
- An erased account's number and the moment of its request stay until the first hourly pass after its
  last access token expired, 15 minutes after the request. They name nobody once the row is gone.
- A person with no password who reloads the page after signing in has to sign in again to ask.
- An account may stand up to an hour past its date, until the next pass, and can still be cancelled in it.

## References

- Related ADRs: ADR-0007, ADR-0086, ADR-0225, ADR-0257
- Related docs: `docs/tech/authentication.md` § Deleting an account
- PR / issue: #1176, #640
