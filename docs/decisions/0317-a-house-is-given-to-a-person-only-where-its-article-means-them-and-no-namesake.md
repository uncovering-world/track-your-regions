# ADR-0317: A house is given to a person only where its article means them and no namesake

**Date:** 2026-12-24
**Status:** Accepted
**Narrows:** [ADR-0293](0293-a-famous-persons-place-is-found-by-their-life-or-by-the-house-that-keeps-it.md) decisions 2 and 3

---

## Context

*Famous people's places* finds a house by what its Wikipedia article says. A listed person is asked about
wherever their name stands in the article, with or without a link (ADR-0293 decision 3), and the question gives
the name alone. The first preview of all houses, on 2026-12-24, was read by hand:

- **Of 719 houses given to somebody on the world list, 66 belong to a namesake.** The musician Prince got 47,
  most of them palaces of princes. Davies Manor in Tennessee went to the emperor Augustus, since a Dr. Julius
  Augustus Davies lived there, and a London house to Nero, for a dog of that name.
- **A link would not tell them apart.** The article about the museum in Klushino, where Yuri Gagarin was born, does not
  link him.
- **Some statements name no house.** Wikidata puts seaside resorts, ports and railway stations among buildings, so
  Eastbourne, Saint-Tropez and the station of Torre del Lago Puccini came in as homes. Of the 506 "buildings" the
  listed people's own statements name, 12 are such.
- **The preview cost 0.98 US dollars at the full price,** for 17,682 calls, and nothing of the run's own would have
  stopped it. The AI spending limit is for every model together, and none is set by default.

Each person an article admits is asked about once more, for what they did in the house (ADR-0293 decision 3).

## Decision

1. **That second call says whom the text means.** It is told who the person was, in Wikidata's words, which
   mostly hold the years: "American musician (1958–2016)". One more closed question asks whether the text speaks of
   that person or of somebody else of the name. *Somebody else* at 0.6 or more takes the house from the person.
   The first question stays as it is, and no article is read again for this.
2. **The house then goes to whoever else it was read for,** by the rule of ADR-0293 decision 3: the listed people alone
   where any is left, else anybody at a house three or more Wikipedias write about. They are asked the same. Where
   nobody is left it is no place of this kind, and a held one leaves.
3. **Somebody whose own statement names the house is no namesake,** whatever the article is read as.
4. **An answer that did not come is not a no, nor a yes.** A held house stays as it is. A new one is given
   to the others it was read for, and waits for the next run where there are none. Where Wikidata has no words about the
   person there is nothing to ask by: the house is theirs, and the question is asked once there are words.
5. **A person's statement brings a building one can stand in front of.** A place whose only class of a building is a
   resort or a station is none, and by "station" Wikidata means airports and ports too. A resort's hotel and a
   sanatorium are buildings. So are a monastery, a palace, a hospital and a castle.
6. **A run spends at most 0.50 US dollars on Jev,** at the full price, both calls together. At the limit it asks no more,
   keeps what it was answered, and leaves the rest as decision 4 has it. Its closing line says how many calls it
   made and what they cost, also when it made none.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Tell the first question who each person was | All 15,715 texts would be asked again, for 0.80 US dollars, and up to fifteen descriptions would go into each call. |
| Ask only about a listed person the article links | It loses Gagarin's museum. An article often leaves out the link, and more so in small Wikipedias. |
| Ask nobody by a name of one word | It loses the musician's own Paisley Park and the House of Augustus, and keeps Frederick William IV's palaces for William IV. |
| Leave out every item Wikidata counts as a settlement | It counts monasteries and convents among settlements. The Red Cloister, where Hugo van der Goes died, would go. |
| Rely on the AI spending limit | It is one limit for every model and none by default. Set low enough for one run, it would stop the curators' cards too. |

## Consequences

**Positive:**
- Prince keeps Paisley Park and loses Kensington Palace, which stays Queen Victoria's and Princess Diana's.
- A mistake in a rule or a copy costs half a dollar at most.

**Negative / Trade-offs:**
- Every admitted person is asked about again, once: some 2,000 calls.
- A wrong *somebody else* loses a right house. The bar is the one the acts have (ADR-0279), and it was measured on 235 pairs of the
  preview on 2026-12-24, for 0.02 US dollars. It took the house from 83 of the 85 namesakes on the world list. Of the 150 others it
  took one, and rightly: the museum in Sosnowiec is of Mother Teresa Kierocińska, not of Mother Teresa of Calcutta. Any bar from 0.5
  to 0.9 gives nearly the same. The answer is kept with its confidence, so moving the bar asks nothing again.
- Two namesakes stayed: Lord Byron at Clayton Hall in Manchester and William IV at Charlottenhof in Potsdam.
- Whoever only the rest of the article names is not looked for once the opening's one person proves a namesake.
- A first reading of a whole new copy may take two runs or three.
- Twelve calls are under way at once, and those are paid for past the limit: about a tenth of a cent.
- Ninoy Aquino's airport, where he was shot, is no longer found by his statement. A curator can add such a place.

## References

- Related ADRs: ADR-0293, ADR-0299, ADR-0279, ADR-0303
- PR / issue: #3349, Epic #3332
