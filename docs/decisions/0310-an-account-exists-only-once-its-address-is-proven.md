# ADR-0310: An account exists only once its address is proven

**Date:** 2026-12-24
**Status:** Accepted
**Issue:** [#3408](https://github.com/uncovering-world/track-your-regions/issues/3408)

---

## Context

Signing up with an email address stored an account at once, with the name and the password typed into
the form, and sent a letter to the address. Opening the letter's link marked the address as proven.

So the password was chosen by whoever filled in the form, and the address was proven by whoever read
the letter, and nothing made them the same person. A stranger could sign up with somebody else's
address and a password of their own. The owner opened the letter, and from then on the stranger's
password opened the owner's account, with every visit recorded in it later. An account nobody confirmed
also held the address for good, with a name and a password hash of a person who may never have been here.

The product is about to have users who are strangers to each other, and an answer that must not say
whether an address has an account (ASVS V6.3.8) stands in any solution.

## Decision

1. **An account exists only once its address is proven.** A sign-up takes the address alone and sends it
   a link. Whoever opens the link chooses the name and the password, and the account is made then. The
   database refuses a password account whose address is not proven (`users_local_address_proven`).
   A sign-in with Google or Apple proves the address where the provider says it is verified, and finds
   or makes no account by an address it does not vouch for.
2. **Before that, two things are kept and nothing else**: the address and a hash of the link, for
   24 hours (`sign_up_links`).
3. **Opening the link does nothing by itself.** The page asks whose link it is, which uses nothing up,
   and the account is made by the form the person sends. Mail scanners open links.
4. **A link makes one account and ends every other link to its address.** Until one is used they all
   stand, so a stranger who asks again cannot end the link the owner holds.
5. **The form answers the same for every address, and the letter tells the difference.** An address
   with an account, one waiting to be erased included, gets a letter that says so and holds no link that
   acts. Each request costs one letter either way, and a letter that fails is answered as one that went.
   Only the holder of a link is told that an account took the address meanwhile, having proven it.
6. **A sign-up whose address got an account meanwhile is refused**, and that account stays as it is: no
   password is added to an account a provider's sign-in made.

This narrows [ADR-0282](0282-a-sign-in-while-an-account-waits-to-be-erased-only-cancels-that-or-erases-it-now.md)
in two places. In decision 5, no verification link belongs to an account any more, so a request to
delete one has none to end. A sign-up link for its address, if one is out, is refused as in decision 6
here. The answer to signing up with its address is still the one every taken address gets, and now a
letter goes to it. In decision 7, an admin whose address was never verified can no longer exist with
a password alone, so the rule for the last admin does not ask about it.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep the form, and ask for the password again when the link is opened | The owner does not know the stranger's password and would be stuck. If a new one may be set there, the first was asked for nothing. |
| Keep the unconfirmed account, and drop its password as the link is opened | Closes the hole, and still keeps a name and a password hash of somebody who proved nothing, and an address held for good. |
| A code of six digits typed into the tab that asked | It ties the letter to the tab, which is stronger, but a code is short enough to be guessed and needs its own limits per address. It also fails a person who opens the mail on another device. |
| Sign in by link alone, with no password | A different product decision: every sign-in would wait for a letter. |
| Let a new link end the earlier ones, as before | Whoever knows an address could keep ending the link its owner is about to open. |
| Send a taken address no letter | The answer would come faster for it than for a free one, and the person who forgot that they have an account would wait for a letter that never comes. |

## Consequences

**Positive:**
- The password of an account is chosen by whoever proved its address. No order of steps gives a
  stranger a way in.
- Less is kept of a person who never finishes: no name, no password hash, and the address for about a day.
- The sign-in, the last admin's rule and the deletion of an account lose a case each.

**Negative / Trade-offs:**
- A sign-up takes one more page after the letter, and the name and password are typed there.
- Anybody can make the server send a letter to an address, as before, and now to one with an account
  too. Five an hour from one IP address is the bound.
- An opened link goes on working until it is used, for 24 hours at most. Its token stands after the
  `#` of the address, so no server's log has it, and the page takes it out of the address bar. Whoever
  reads the mailbox or the browser's history in that time can still finish the sign-up.
- The expired links are deleted every six hours and at startup, so an address may stay for 30 hours.
- Where a provider's sign-in makes the account after a link was sent, the link's row stays until it
  expires. An account erased at once in that time leaves its address there for the rest of the day.
- Accounts nobody had confirmed are deleted by the migration. None ever had a session. A link still
  alive goes on working and leads to the new page.

## References

- Related ADRs: ADR-0007, ADR-0215 (how the password is hashed, unchanged), ADR-0282
- Related docs: `docs/tech/authentication.md` § Signing Up, `docs/tech/email-setup.md` § The letters
- PR / issue: #3408
