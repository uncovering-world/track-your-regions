# Which sites may be read

One line per site a catalogue-coverage survey or a gold standard's annotation has looked at, with
whether it may be read and why. The verdicts are an AI agent's, reading pages during a survey or an
annotation, and not a program's: a program
of the catalogue that calls an endpoint its operator documents for scripts is judged on that
operator's documentation, the data's licence and the terms, and the `User-agent: *` group of
`robots.txt` does not decide it
([ADR-0148](../decisions/0148-a-documented-api-is-used-under-its-operators-rules-and-page-reading-under-robots-txt.md)).
A survey, or `/gold-annotate` writing a city's gold, looks a site up here before it opens a page of
it and takes the verdict it finds. A site the table does not hold is judged by the rules in
[`/coverage-survey`](../../.claude/skills/coverage-survey/SKILL.md) § Ground rules, and the
survey or the annotation adds its line, with the date it read the site, in the same change as its
list or its gold. A site
whose publisher has since opened or closed it is judged again and its line replaced.

A **refused** site counts for nothing: no page of it is read, and a search result on it is not a
reading of it. A site is refused for what it refuses the survey's agent, which reads a page because
a user asked and identifies as `Claude-User`:
- a `robots.txt` that closes the path to the group naming `Claude-User`, or to `*` where no group
  names it;
- a usage signal that refuses a model's input (`Content-Signal: ai-input=no`,
  `Content-Usage: ai-use=n`);
- terms that bar robots, automated access, scraping, mining, or use by or for AI;
- a reservation of text-and-data mining;
- no page reaching the fetch tool: a 403, a 401 or a challenge, a timeout or an answer with no
  body (a page drawn by script is not one), a tool that declines the host, or a redirect to a refused site or to a paid gate for AI agents.

A refusal of training refuses no reading. That covers a group naming only `ClaudeBot`, the retired
`anthropic-ai` or `Claude-Web` (which `ClaudeBot` honours), `Claude-SearchBot` or another company's
crawler; `Content-Signal: ai-train=no`; and terms that bar only training a model. The `robots.txt`
column records such a group, and the verdict does not rest on it (`/coverage-survey` § Ground
rules has the sources, #2012). An **allowed** site may carry a condition: *a few pages, one at a time* where the
terms limit the rate of requests or bar copying in bulk by script; *through the API, one request
at a time* for Wikivoyage, whose Action API the `lookup` command calls as a program under
Wikimedia's API rules (ADR-0148 decision 4), though `/w/` is closed to crawlers; *closed paths
not read* where `robots.txt` closes some paths to every agent, so a count that rests on such a page is not
taken. A `robots.txt` that is *none* (the address answers 404, or redirects to a page that holds
no rules, such as the home page) or *unavailable* (lost in a redirect loop) allows; one that is
*unreachable* (a timeout, a failed certificate, a server error) refuses (RFC 9309 § 2.3.1).
Terms *not read* means the terms page could not be fetched; a clause seen only in a search
result is not a reading, and the site is judged on its `robots.txt` alone.

Each country edition of a guide is its own publisher's site and has its own line. The terms
column links the page the verdict was read on. The records of the sources these sites belong to
are under [`sights/`](sights/), where a source the surveys counted has its terms quoted.

| Site | Publisher | `robots.txt` | Terms | Verdict | What decides it | Read |
|---|---|---|---|---|---|---|
| `www.101viajes.com` | RUBCLICK S.L. | some paths closed | [silent on automated reading](https://www.101viajes.com/Aviso-Legal) | allowed | closed paths not read | 2026-10-02 |
| `10best.usatoday.com` | USA Today 10Best (Gannett) | `anthropic-ai`, `Claude-Web`, `ClaudeBot` under `Disallow: /`, a refusal of training | not read | refused | the fetch tool declines the host, so no page of it can be read | 2026-10-25 |
| `www.14ymedio.com` | 14ymedio, newspaper (CLYS Comunicaciones) | some paths closed | [silent on automated reading](https://www.14ymedio.com/aviso-legal/); quoting with the source allowed | allowed | closed paths not read; facts only | 2026-12-24 |
| `15kop.ru` | Museum of Soviet Arcade Machines | some paths closed | silent on programs | allowed | — | 2026-12-23 |
| `www.1812panorama.ru` | Borodino Panorama | `Crawl-delay: 10` | silent on programs | allowed | ten seconds between pages | 2026-12-23 |
| `1881.com.pl` | Bottiglieria 1881 | only shop and admin paths closed | [shop rules](https://1881.com.pl/regulamin/) and [privacy page](https://1881.com.pl/polityka-prywatnosci/), silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.1937china.com` | Museum of the War of Resistance | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `1lurer.am` | Public Television of Armenia | open | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `www.1news.co.nz` | TVNZ | open to `*` | `/terms` answers 404, none linked | allowed | nothing refuses; one article read | 2026-12-23 |
| `www.1stdibs.com` | 1stDibs.com, Inc. | some paths closed; `ClaudeBot` group sets `Crawl-delay: 1` only | [bar copying](https://www.1stdibs.com/about/user-agreement/): "You may not download or save a copy of any of the Content or screens for any purpose except as otherwise provided by 1stdibs." Silent on robots, scraping and AI | allowed | a bar on copying is no bar on reading; names only recorded; one page at a time, at least 1 second apart (its `Crawl-delay`) | 2026-10-24 |
| `2000habesha.com` | no publisher named: a gambling site | open | not read | refused | the restaurant's lapsed domain; no source | 2026-12-23 |
| `www.24saatgazetesi.com` | 24 Saat, newspaper | answers a challenge | not read | refused | turns programs away | 2026-12-22 |
| `www.2merkato.com` | 2merkato | sorted lists closed, `Crawl-delay: 10` | silent on automated reading | allowed | facts only | 2026-12-23 |
| `2ser.com` | 2SER radio | refused (429) | not read | refused | the site refuses programs | 2026-12-22 |
| `360.aua.am` | American University of Armenia | some paths closed | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `www.63building.co.kr` | Hanwha Life, 63 Building | `/api`, `/_next` closed | none linked | allowed | closed paths not read | 2026-12-24 |
| `www.63skypicnic.com` | 63 SkyPicnic, observatory | read | bar copying without leave | allowed | facts only. Slip: its home page was opened before its terms | 2026-12-24 |
| `www.a-meiteahouse.com` | A-Mei Tea House, Jiufen (阿妹茶樓) | open; `Content-Signal: search=yes, ai-input=yes` | none linked on the home page | allowed | nothing refuses; facts only | 2027-01-02 |
| `www.aa.co.nz` | The New Zealand Automobile Association (Incorporated) | open | [silent on automated reading](https://www.aa.co.nz/site-info/terms-and-conditions/website/) | allowed | — | 2026-10-02 |
| `aa.com.tr` | Anadolu Agency | as `www.aa.com.tr` | as `www.aa.com.tr` | allowed | the same site as `www.aa.com.tr` | 2026-12-23 |
| `www.aa.com.tr` | Anadolu Agency | some paths closed | none linked, only a privacy and cookies page | allowed | closed paths not read | 2026-12-22 |
| `www.aaa.com` | AAA (Trip Canvas) | some paths closed | [not read](https://www.aaa.com/termstripcanvas) | allowed | the terms link redirects to a ZIP-code gate and could not be read; judged on `robots.txt`, which leaves `/tripcanvas/article/` open | 2026-10-24 |
| `ww2.aaa.com` | AAA (Trip Canvas) | the same file as `www.aaa.com`: some paths closed, `/tripcanvas/attraction/` open | not read (as `www.aaa.com`) | allowed | judged on `robots.txt`; its Higüey page lists third-party tours, a directory, and nothing of it is counted | 2026-12-18 |
| `www.aaf.co.nz` | Auckland Festival Trust | open | silent on automated reading | allowed | nothing refuses | 2026-12-24 |
| `aamantran.mod.gov.in` | Republic Day tickets, Ministry of Defence | open | not read | refused | a JavaScript page without text | 2026-12-23 |
| `www.aau.edu.et` | Addis Ababa University | none (404) | none linked | allowed | its front page shows its text only by script | 2026-12-23 |
| `aawsat.com` | Asharq Al-Awsat, newspaper | some paths closed | none linked, only a privacy page | allowed | one article read, on the Umm Kulthum Museum | 2026-12-22 |
| `www.abbaye-keur-moussa.com` | Abbaye de Keur Moussa | some paths closed | none found | allowed | nothing refuses | 2026-12-24 |
| `www.abirpothi.com` | Abir Pothi, art magazine | `/wp-json/` closed | [bar reproducing or using content without permission](https://www.abirpothi.com/terms-and-conditions/), silent on robots | allowed | one page, facts only; the terms were read after the page | 2026-12-23 |
| `abouelsid.com` | Abou El Sid | comments only | no terms page linked | allowed | drawn by scripts, nothing counted | 2026-12-22 |
| `www.aboushakra.com` | Abou Shakra | `ai-train=no`; reading open | no terms page linked | allowed | a menu only | 2026-12-22 |
| `abramtsevo.net` | Abramtsevo Museum-Reserve | some paths closed | rules of a visit and a ticket agreement only, silent on automated reading | allowed | closed paths not read; `http://www.` links not followed | 2026-12-23 |
| `www.abs.gov.au` | Australian Bureau of Statistics | some paths closed | not read | allowed | judged on `robots.txt` alone; nothing read | 2026-12-23 |
| `absolutearmenia.com` | Absolute Armenia | none | privacy page: silent on automated reading | allowed | facts only | 2026-12-24 |
| `abutarek.com` | Abou Tarek | none | no terms page linked | allowed | drawn by scripts, nothing counted | 2026-12-22 |
| `abwls.eforest.delhi.gov.in` | Asola Bhatti Wildlife Sanctuary, forest department of Delhi | everything open | no terms page found | allowed | nothing bars reading; facts only. Its parent sites delhi.gov.in and forest.delhi.gov.in refuse | 2026-12-23 |
| `accommodationmozambique.co.za` | Accommodation Mozambique | 404 on every address asked | none found | not read | no page of it was needed | 2026-12-24 |
| `www.accro-baobab.com` | Accro Baobab Adventure | some paths closed; delay of 1 second | none found | allowed | nothing refuses | 2026-12-24 |
| `acento.com.do` | Editora Acento | no rule for all | [terms](https://acento.com.do/terminos-de-uso.html): for consumers and end users only, any use the terms do not allow is forbidden | refused | no page of its content read | 2026-12-24 |
| `achiote.com.ec` | Achiote, restaurant in Quito | search paths closed | legal notice, "Política de enlaces" | refused | its legal notice bars deep links without leave, and bars the restaurant's name on a page that links to it | 2027-01-02 |
| `aciafrica.org` | ACI Africa | `*` open; training crawlers closed | bar reproduction, silent on automated reading | allowed | a refusal of training refuses no reading; facts only | 2026-12-23 |
| `www.acn.cu` | Agencia Cubana de Noticias | some paths closed | none linked from the home page | allowed | closed paths not read | 2026-12-24 |
| `actualdecluj.ro` | Actual de Cluj | some paths closed | [bar copying](https://actualdecluj.ro/termeni-si-conditii/): "Este strict interzisă copierea, reproducerea sau vânzarea"; silent on robots, mining and AI | allowed | a bar on copying is no bar on reading; closed paths not read | 2026-10-26 |
| `www.acuarioinbursa.com.mx` | Acuario Inbursa (Blau Life) | open | silent on automated reading | allowed | | 2026-12-23 |
| `www.adac.de` | Allgemeiner Deutscher Automobil-Club e.V. (ADAC) | open | [silent on automated reading](https://www.adac.de/impressum-ev/) | allowed | — | 2026-10-02 |
| `adalar.bel.tr` | Adalar Municipality | some paths closed | none linked | allowed | closed paths not read; read and cited nowhere | 2026-12-23 |
| `adalarmuzesi.org` | the Museum of the Princes' Islands | none (404) | none linked | allowed | the home page only, cited nowhere | 2026-12-23 |
| `addisfortune.net` | Addis Fortune | some paths closed | no terms page found | allowed | older addresses answer with the front page of today, not the article | 2026-12-23 |
| `addisfortune.news` | Addis Fortune | `ClaudeBot`, `GPTBot` and others under `Disallow: /`; `*` open; Content-Signal search=yes, ai-train=no, use=reference | no terms page found | allowed | a refusal of training refuses no reading; facts only | 2026-12-23 |
| `addisinsight.net` | Addis Insight | some paths closed | none linked, only a privacy policy | allowed | closed paths not read | 2026-12-23 |
| `addisstandard.com` | Addis Standard | answered with a challenge (403) | not read | refused | the site refuses programs | 2026-12-23 |
| `www.adn40.mx` | TV Azteca (adn Noticias) | closes /pf/api/ | the footer bars reproduction, silent on automated reading | allowed | facts only | 2026-12-23 |
| `adpm.pt` | ADPM, Associação de Defesa do Património de Mértola | an empty file | none found | allowed | nothing refuses; facts only | 2026-12-24 |
| `www.advantour.com` | Advantour | system directories closed; two other bots closed | booking terms only | allowed | a dozen pages read, on sights, food and day trips | 2026-12-22 |
| `www.adventure-life.com` | ALJ Inc. (Adventure Life), tour agency | search paths closed | no terms page linked (a [privacy policy](https://www.adventure-life.com/privacy) only) | allowed | closed paths not read | 2027-01-02 |
| `adventure.lotteworld.com` | Lotte | - | could not be read | refused | - | 2026-12-24 |
| `advised-traveler.com` | Advised Traveler | open | [not read](https://advised-traveler.com/mentions-legales-cgu/) | allowed | one page read and not used: it misstates distances and the villages | 2026-12-22 |
| `adwamuseum.com` | no publisher named; an unmade template | `/wp-admin/` closed | none linked | allowed | says nothing of the museum; no source | 2026-12-23 |
| `af.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; read through the project's tool | 2026-12-23 |
| `www.afar.com` | Afar LLC | some paths closed | [bar automated access, bar mining, bar AI use](https://www.afar.com/about/terms-of-service) | refused | terms bar use by or for AI | 2026-10-02 |
| `www.afd.fr` | Agence française de développement | some paths closed | [silent on automated reading](https://www.afd.fr/fr/mentions-legales) | allowed | one article read, on the Ciné Guimbi | 2026-12-22 |
| `www.afisha.ru` | ООО «Компания Афиша» | some paths closed | [silent on automated reading](https://www.afisha.ru/article/usage/) | allowed | closed paths not read | 2026-10-16 |
| `www.afisha.uz` | Afisha.uz | some paths closed | [bar copying and other use without written permission](https://www.afisha.uz/ru/terms); silent on robots, mining and AI | allowed | six articles read, on Eternal City, feasts and food | 2026-12-22 |
| `afktravel.com` | AFK Travel | open | [bar robots](https://afktravel.com/terms/): no access "by means of any robot, spider or other automatic device, process or means to access the Sites for any purpose, including monitoring, scraping or copying any Content" | refused | terms bar robots, automated access or scraping; nothing of it read | 2026-10-24 |
| `afrc.mnd.gov.tw` | Ministry of National Defense, Taiwan: Armed Forces Reserve Command, with the National Revolutionary Martyrs' Shrine | none (404) | its declaration of open data did not open (404) | allowed | nothing refuses | 2027-01-02 |
| `www.afribone.com` | Afribone Mali | only `/wp-admin/` closed | read, silent on automated reading | allowed | facts only | 2026-12-24 |
| `africa.com` | Africa.com | admin, search and uploads paths closed, `Crawl-delay: 10` | none found at the usual addresses | allowed | ten seconds between pages; facts only | 2027-01-02 |
| `www.africa.upenn.edu` | University of Pennsylvania | answers 403 | not read | refused | the site refuses programs | 2026-12-23 |
| `africa24tv.com` | Africa24 | some paths closed | [silent](https://africa24tv.com/mentions-legales/) | allowed | facts only | 2026-12-24 |
| `africageographic.com` | Africa Geographic | open | none found at the usual addresses | allowed | facts only | 2027-01-02 |
| `africahall.uneca.org` | UN Economic Commission for Africa | not read: the certificate fails | not read | refused | a certificate that fails is not worked around | 2026-12-23 |
| `www.africahousehotel.com` | formerly the Africa House Hotel | leads to a restaurant's site in Kuwait | not read | not read | a lapsed address | 2027-01-02 |
| `african.business` | African Business | as in `b2` | as in `b2` | allowed | closed paths not read | 2026-12-23 |
| `www.africanews.com` | Africanews (Euronews) | some paths closed | [silent on automated reading](https://www.euronews.com/terms-and-conditions) | allowed | one article read, on the mosque of Dioulassoba | 2026-12-22 |
| `africanfashioninternational.com` | African Fashion International | open | none found | allowed | drawn by script: only the title can be read | 2026-12-23 |
| `www.africanreadingcultures.org` | African Reading Cultures | other crawlers closed; delay of 30 seconds | none found | allowed | keep the delay | 2026-12-24 |
| `africanspicesafaris.com` | African Spice Safaris, a tour firm | open | not found at the usual addresses | not read | another page tells the same | 2027-01-02 |
| `africasacountry.com` | Africa Is a Country | only the text on content signals, no rule and no group | no terms page found | allowed | facts only | 2026-12-23 |
| `africastay.com` | Africa Stay, a travel agency | open | none shown at the usual addresses | allowed | facts only | 2026-12-24 |
| `africultures.com` | Africultures | answers 403 | not read | refused | refuses the program | 2026-12-24 |
| `www.afrik.com` | Mediafrika (Afrik.com), Louveciennes, France | answers 403 to an ordinary client, an unavailable file, which allows; through the fetch tool `User-agent: *` closes WordPress paths only, and `ClaudeBot` and `Claude-SearchBot` with other agents get `Crawl-delay: 30`; no usage signal | [silent on automated reading](https://www.afrik.com/contact-ours): the legal notice has no clause on robots, scraping, mining or AI; its one clause on collecting data sits under the privacy policy, about readers' contributions | allowed | a few pages, one at a time; its Mopti article named only "les marchés de Mopti", and nothing of it is counted there; the gold of Dakar reads its pages on dishes and wrestling | 2026-12-18 |
| `www.afrique-sur7.fr` | Afrique-sur-7 | some paths closed | not read | refused | the home page answers 403 to our name | 2026-12-24 |
| `afrique.le360.ma` | Le360 Afrique | some paths closed | [read](https://afrique.le360.ma/mentions-legales/) | allowed | no bar on programs; facts only | 2026-12-24 |
| `www.agfg.com.au` | Australian Good Food Guide | some paths closed; closed for `ClaudeBot` and `anthropic-ai` and `Claude-Web`, which gather for training; a content signal against training; a delay of 3 s | bar copying, silent on reading | allowed | our reading is no training | 2026-12-22 |
| `www.agi.it` | AGI Agenzia Italia | some paths closed (`/utility/`, `/partials/`, one article) | [bar copying and commercial use](https://www.agi.it/condizioni-e-termini-generali/); silent on robots, mining and AI | allowed | a bar on copying is no bar on reading; closed paths not read | 2026-10-26 |
| `agriculture.gov.tt` | Ministry of Agriculture and Fisheries | search and `/wp-admin/` closed | [viewing for personal, non-commercial use; silent on automated reading](https://agriculture.gov.tt/terms-of-use/) | allowed | facts only | 2027-01-02 |
| `www.ahinsasthal.org` | Ahinsa Sthal | no answer | not read | refused | did not answer on this day | 2026-12-23 |
| `aif.ru` | АО «Аргументы и Факты» (AiF) | some paths closed (a full disallow for Bingbot only) | no terms page linked (privacy policy only) | allowed | closed paths not read | 2026-10-24 |
| `aiia.gov.in` | All India Institute of Ayurveda | certificate error | not read | refused | the certificate fails | 2026-12-23 |
| `ailolaquito.com` | Ailola Quito Spanish School | open | no terms page linked (a [privacy notice](https://ailolaquito.com/en/privacy) only) | allowed | — | 2027-01-02 |
| `aimnews.org` | Agência de Informação de Moçambique, the state news agency | open for readers; some search and AI robots closed by name, none of Anthropic's | none found at the usual addresses | allowed | facts only | 2026-12-24 |
| `www.airial.travel` | Airial Travel | as `airial.travel` | as `airial.travel` | allowed | the same site | 2026-12-23 |
| `airial.travel` | Airial Travel (AI trip planner) | some agents under `Disallow: /`; no Anthropic agent named; `*` open | not read (the terms address answers with the app's home page) | allowed | judged on `robots.txt`; a page made by a program from other people's posts, used only for a small place's being open | 2026-12-21 |
| `www.akbank.com` | Akbank | some paths closed, the same ones to `Claude-User`, `ClaudeBot` and `anthropic-ai` by name | [silent on automated reading](https://www.akbank.com/dijital-bankacilik/gizlilik-politikalari/yasal-uyarilar) | allowed | closed paths not read | 2026-12-23 |
| `akhachaturianmuseum.am` | Aram Khachaturian House-Museum | some paths closed | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `akshardham.com` | Swaminarayan Akshardham, BAPS | open | the terms forbid any robot or automatic device | refused | its home page was fetched before its terms were judged; the copy is deleted | 2026-12-23 |
| `alabado.org` | Museo de Arte Precolombino Casa del Alabado, Quito | open (`Disallow:` empty) | no terms page linked | allowed | — | 2027-01-02 |
| `www.alamesacuba.com` | AlaMesa, a directory of restaurants in Cuba | search, booking and API closed | bar reproduction, silent on programs | allowed | facts only, closed paths not read | 2026-12-24 |
| `www.albawabhnews.com` | Al-Bawaba News | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | not read | allowed | judged on `robots.txt` alone; no page read | 2026-12-22 |
| `albionhotel.com.au` | Albion Hotel, Parramatta (Solotel) | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `alchemia.com.pl` | Klub Alchemia | only shop and admin paths closed | [shop rules](https://alchemia.com.pl/regulamin-sklepu/), silent on automated reading; all rights reserved | allowed | facts only | 2026-12-24 |
| `www.alenka.ru` | Alyonka shops of United Confectioners | answers 403 | not read | refused | 403 | 2026-12-23 |
| `www.alexandrowka.de` | Museum Alexandrowka | open to `*` | [silent on automated reading](https://alexandrowka.de/informationen-kontakt/impressum/) | allowed | nothing bars reading | 2026-12-22 |
| `www.aljazeera.com` | Al Jazeera | some paths closed | [bar automated access](https://www.aljazeera.com/terms-and-conditions) | refused | — | 2026-12-22 |
| `all.accor.com` | Accor (hotel group's "Limitless" magazine) | some paths closed (booking, profile) | not found | allowed | judged on `robots.txt` alone; a hotel group's own magazine, counted with that caveat | 2026-12-16 |
| `allafrica.com` | AllAfrica | some paths closed, `Crawl-delay: 1` | the terms addresses tried answer 404 | allowed | closed paths not read | 2026-12-23 |
| `www.alliance-francaise.co.nz` | Alliance Française | open | silent on programs | allowed | nothing refuses; not used | 2026-12-23 |
| `www.alliiertenmuseum.de` | AlliiertenMuseum | open to `*` | [silent on automated reading](https://www.alliiertenmuseum.de/impressum/) | allowed | nothing bars reading | 2026-12-22 |
| `almadense.sapo.pt` | Almadense, local newspaper | open | [terms](https://almadense.sapo.pt/termos-e-condicoes), silent on programs | allowed | facts only | 2026-12-24 |
| `www.almadeviajante.com` | Alma de Viajante (Portuguese travel blog) | some paths closed (`/wp-admin/`) | no terms page linked (about, contacts and newsletter only) | allowed | — (its UNESCO page names only the island, and nothing of it is counted apart) | 2026-12-18 |
| `almalnews.com` | Al-Mal, Egyptian business newspaper | open | no terms page linked | allowed | judged and not used | 2026-12-22 |
| `almanassa.com` | Al Manassa | open | no terms page linked | allowed | one page read | 2026-12-22 |
| `www.alpitour.it` | Alpitour | answers 403 (Access Denied) | not read | refused | `robots.txt` answers 403; nothing of it read | 2026-10-24 |
| `altezzatravel.com` | Altezza Travel, a tour firm | some paths closed | [silent on automated reading](https://altezzatravel.com/terms-and-conditions) | allowed | closed paths not read; facts only | 2027-01-02 |
| `alwar.rajasthan.gov.in` | Alwar district | no answer | not read | refused | no page could be opened in December 2026 | 2026-12-23 |
| `am.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms | 2026-12-23 |
| `amaliarodrigues.pt` | Fundação Amália Rodrigues | open | legal page, silent on programs | allowed | facts only | 2026-12-24 |
| `www.amamuseum.org.tw` | Ama Museum, of the Taipei Women's Rescue Foundation | open | none linked on the home page | allowed | nothing refuses; facts only | 2027-01-02 |
| `www.aman.com` | Aman hotels | open, `Crawl-delay: 1` | none that bars a reading | allowed | two pages read | 2026-12-22 |
| `www.amarujala.com` | Amar Ujala, Hindi newspaper | open | [bar robots and any automated collection](https://www.amarujala.com/terms-and-conditions) | refused | one page was read before the terms were; it is deleted and no file uses it | 2026-12-23 |
| `ambiente.gob.do` | Dominican ministry of the environment | answers 403 | not read | refused | unreachable to programs | 2026-12-24 |
| `www.ambiente.gob.ec` | Ministerio del Ambiente, Ecuador | fails its certificate (TLS: unrecognised name) | not read | refused | its robots file cannot be reached | 2027-01-02 |
| `www.ambienteyenergia.gob.ec` | Ministerio de Ambiente y Energía, Ecuador | answers 200 | not read | not read | not needed | 2027-01-02 |
| `ambomineralwater.com` | none | no such host | not read | refused | no answer | 2026-12-23 |
| `amensagem.pt` | A Mensagem de Lisboa | WordPress paths closed | [legal page](https://amensagem.pt/legal), silent on programs | allowed | no fact taken | 2026-12-24 |
| `www.amphawafloatingmarket.org` | Amphawa market guide | 403 | not read | refused | the site refuses programs | 2026-12-24 |
| `amr.hainan.gov.cn` | Hainan's market supervision office | none (404) | no terms page linked from the home page | allowed | facts only | 2027-01-02 |
| `www.amsm.pku.edu.cn` | Arthur M. Sackler Museum, Peking University | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `www.amstardmc.com` | Amstar | answers 403 | not read | refused | unreachable to programs | 2026-12-24 |
| `www.amusingplanet.com` | Amusing Planet (one writer, on Blogger) | none (empty file) | no terms page linked | allowed | — (a one-writer site: the parent decides whether it counts as an editorial selection) | 2026-10-24 |
| `anaisihmt.com` | the annals of Lisbon's Institute of Hygiene and Tropical Medicine | service paths closed | an open-access journal, no rule for readers found | allowed | nothing refuses; facts only | 2026-12-24 |
| `anba.com.br` | Câmara de Comércio Árabe-Brasileira (ANBA, Brazil-Arab News Agency) | some paths closed | no terms page linked | allowed | only `/wp-admin/` is closed; the article was read through the site's own open content address (`/en/wp-json/`) | 2026-12-21 |
| `www.ancient-origins.net` | Stella Novus (Ancient Origins) | open | [allow, with credit](https://www.ancient-origins.net/terms-publication): "You may copy up to 50% of our articles with a 'read more' link"; silent on robots, mining and AI | allowed | — (nothing of it counted) | 2026-10-25 |
| `www.ancientodysseys.com` | Ancient Odysseys (a seller of travel; no entity type named) | allows all (`Allow: /`); full disallow only for `PetalBot` | [silent on automated reading](https://www.ancientodysseys.com/termsandconditions) (booking terms; no clause on robots, scraping, mining, AI or copying) | allowed | — | 2026-10-24 |
| `www.andbeyond.com` | andBeyond, keeper of the lodge on Mnemba Island | some paths closed | none found at the usual addresses | allowed | closed paths not read; facts only | 2027-01-02 |
| `www.andeantrails.co.uk` | Andean Trails Ltd | open | [silent on automated reading](https://www.andeantrails.co.uk/book-a-trip/terms-and-conditions/) | allowed | — | 2027-01-02 |
| `www.andina.pe` | Editora Perú (Agencia Andina) | open | [silent on automated reading](https://andina.pe/agencia/legal/andinatyc.html) | allowed | — | 2026-10-02 |
| `andronikov-monastery.moscow` | Andronikov Monastery (parish) | `/wp-admin/` closed | not looked at | allowed | no page of it was needed, so none was read | 2026-12-23 |
| `anemoialuxurytravel.com` | Anemoia Luxury Travel, a travel agent's guides | opens the public guides to `Claude-User` by name; its last line points assistants to an `llms.txt`, which was not opened | none (404) | allowed | its `robots.txt` lets the reading agent in | 2026-12-24 |
| `www.angelfire.com` | not known | no answer | not read | refused | unreachable | 2026-12-23 |
| `anglicansistanbul.blogspot.com` | the Crimean Memorial Church | some paths closed | none linked | allowed | closed paths not read | 2026-12-23 |
| `anglicantt.com` | Anglican Diocese of Trinidad and Tobago | shop and service paths closed | none found | allowed | closed paths not read | 2027-01-02 |
| `www.anglo-ethiopian.org` | Anglo-Ethiopian Society | answers 500 | not read | refused | no answer | 2026-12-23 |
| `www.angostura.com` | Angostura Limited | shop and service paths closed | [personal, non-commercial use; silent on automated reading; links to its site "not permitted" without consent](https://www.angostura.com/terms-and-conditions/) | allowed | facts only; the gold prints no address of the site, since its terms forbid links | 2027-01-02 |
| `anhor.uz` | Anhor.uz, news | open to `*`; `ClaudeBot` under `Disallow: /`, a refusal of training | none linked; a footer lets its texts be used only with written consent | allowed | four articles read: two on food and feasts, used, and two on Shahrisabz of 2018 and 2019, not used | 2026-12-22 |
| `aninews.in` | ANI | 403 | not read | refused | answers 403 to programs | 2026-12-23 |
| `www.ankoberpalacelodge.com` | not known | the name does not resolve | not read | refused | no answer | 2026-12-23 |
| `anoeuropeu.patrimoniocultural.gov.pt` | Portugal's heritage directorate, an older site | the connection breaks off | not reached | refused | the site did not answer | 2026-12-24 |
| `www.antara.com.mx` | Antara | closes /api/ | none found | allowed | | 2026-12-23 |
| `www.antaranews.com` | ANTARA, the state news agency | some paths closed (`/ajax/`, `/ucnews/`) | the same footer, on every article | refused | the site forbids programs to take its content for AI | 2026-12-22 |
| `antipode-bolivia.com` | Antipode (travel agency, Bolivia and Peru) | some paths closed | no terms of use linked (terms of sale only) | allowed | only `/boAnti/` is closed | 2026-12-21 |
| `www.anzacmemorial.nsw.gov.au` | Anzac Memorial (New South Wales government) | `ClaudeBot`, `Claude-Web`, `anthropic-ai` closed, a refusal of training; `*` open but for some paths | no terms found | allowed | a refusal of training refuses no reading | 2026-12-22 |
| `anzacportal.dva.gov.au` | Australian Department of Veterans' Affairs | 403 | not read | refused | the server refuses programs | 2026-12-24 |
| `www.aol.com` | AOL (Yahoo) | `anthropic-ai`, `Claude-Web`, `ClaudeBot` under `Disallow: /`, a refusal of training | [bar automated access, bar mining](https://legal.aol.com/terms/index.html), § 2(d)(ix): "access or collect data … using any automated means, including but not limited to robots, spiders, scrapers, data mining tools … for any purpose without our express, prior permission" | refused | terms bar robots, scraping and mining, with no leave for an AI agent; nothing of it read | 2026-10-25 |
| `apanews.net` | African Press Agency | some paths closed | the page at `/terms/` read | allowed | closed paths not read | 2026-12-23 |
| `www.apexpredators.com` | Apex Shark Expeditions | 403 | not read | refused | it answers programs with 403 | 2026-12-23 |
| `api-prd.nswparks.cloud` | NSW National Parks and Wildlife Service (the alerts that its own park pages call) | none (404) | [those of `www.nationalparks.nsw.gov.au`, which allow use](https://www.nationalparks.nsw.gov.au/copyright-disclaimer) | allowed | one call for all alerts; the park's `/local-alerts` page is what a file cites | 2026-12-22 |
| `api.github.com` | GitHub | none (404) | not read | allowed | documented API; three repositories read | 2026-12-23 |
| `api.pdok.nl` | Kadaster (PDOK) | some paths closed (`/bzk/locatieserver/*`) | not read: `pdok.nl/voorwaarden` and `/disclaimer` answer 404; [over PDOK](https://www.pdok.nl/over-pdok) calls the services open data, freely available | allowed | closed paths not read; judged on `robots.txt` | 2026-12-13 |
| `apostolowie.pl` | All Saints parish (Saints Peter and Paul) | only `/wp-admin/` closed | [privacy page](https://apostolowie.pl/polityka-prywatnosci/), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `app.advcollective.com` | Adventure Collective | open | bar scraping and collecting | refused | the terms | 2026-12-24 |
| `applealmond.com` | Apple Almond (果仁), Taiwan | open but for searches and its API | privacy policy read: of readers' data, no clause against programs; no terms of use found | allowed | facts only | 2027-01-02 |
| `apps.environment.nsw.gov.au` | New South Wales government | 403 | not read | refused | `robots.txt` itself answers 403 or a challenge | 2026-12-22 |
| `aps.sn` | Agence de Presse Sénégalaise | `/wp-admin/` closed | [the theme maker's, not the agency's](https://aps.sn/terms-conditions/) | allowed | no terms of its own found; facts only | 2026-12-24 |
| `www.aquarium-berlin.de` | Zoologischer Garten Berlin AG | `/stiftung-rebrush/` closed | [silent on automated reading](https://www.aquarium-berlin.de/en/terms-and-conditions) | allowed | closed path not read | 2026-12-22 |
| `www.aquarium.co.za` | Two Oceans Aquarium | open | none linked | allowed | robots.txt | 2026-12-23 |
| `ar.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms | 2026-12-22 |
| `www.aramcoworld.com` | AramcoWorld | open | [image licensing only](https://www.aramcoworld.com/about-us/permissions-and-terms-of-use), silent on automated reading | allowed | the one page asked for, on Sharq Taronalari in 2026, answers 404 | 2026-12-22 |
| `arar.sci.am` | National Academy of Sciences of Armenia | `Crawl-delay: 2` | a check for robots stands before its pages | refused | the check is not worked around | 2026-12-24 |
| `araratbrandy.com` | Ararat brandy, by its name | answers a challenge (403) | not read | refused | turns programs away; no page of it read | 2026-12-24 |
| `araratian-tem.am` | Araratian Pontifical Diocese, by its name | no address; `www.araratian-tem.am` leads to `qahana.am` | not read | refused | moved: the address of today is `qahana.am`, judged by itself | 2026-12-24 |
| `aravot.am` | Aravot | some paths closed | privacy page: silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.arcch.gov.et` | Authority for Research and Conservation of Cultural Heritage (Ethiopia) | unreachable (the name does not resolve) | not read | refused | unreachable; to be read again | 2026-12-13 |
| `arce.org` | American Research Center in Egypt | open | no terms page linked (a privacy policy only) | allowed | — | 2026-12-22 |
| `www.archdaily.com` | ArchDaily (DAAily platforms) | other-language editions closed | [those of the owner bar reproduction, silent on automated reading](https://daaily.com/terms-conditions.html) | allowed | a fact is read, no text is copied | 2026-12-22 |
| `www.archidiocesededakar.org` |  | no answer | not read | refused | the host does not answer | 2026-12-24 |
| `www.archinform.net` | archINFORM | disallows `Claude-User` with the other Anthropic agents (`Disallow: /`) | not read | refused | `robots.txt` disallows `Claude-User`, the agent that reads (`Disallow: /`) | 2026-10-25 |
| `www.architecturaldigest.in` | Architectural Digest India | closes `Claude-User` | not read | refused | robots.txt | 2026-12-23 |
| `www.architecturalrecord.com` | Architectural Record | search and print paths closed, crawl-delay 10 | the terms address answers 404 | allowed | nothing found bars reading; facts only | 2026-12-23 |
| `www.architecture.com.au` | Australian Institute of Architects | some paths closed; a delay of 10 s | none on reading | allowed | closed paths not read | 2026-12-22 |
| `www.architectureanddesign.com.au` | Architecture and Design | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `architectureau.com` | Architecture Media | open to us | [bar spiders, robots, crawlers and data mining](https://architectureau.com/footer-aau/terms/) | refused | its terms; one page was read before them, nothing is cited | 2026-12-22 |
| `architizer.com` | Architizer | read; the home page answers 403 | not read | refused | | 2026-12-23 |
| `archnet.org` | Archnet | refused (429) | not read | refused | the site refuses programs | 2026-12-22 |
| `www.archnet.org` | Archnet | answered with a security checkpoint | not read | refused | — | 2026-12-22 |
| `archup.net` | ArchUp | some paths closed | [bar data collection](https://archup.net/terms-conditions/): "Attempt to collect data, reverse-engineer, or interfere with site security or operations." | refused | terms bar collecting data from the site, read as a bar on mining with no leave for an AI agent; its list (fetched before the terms were read) is not counted | 2026-10-24 |
| `arcolares.com` | Adega Regional de Colares | shop paths closed | bar copying beyond personal use, silent on reading | allowed | facts only; closed paths not read | 2026-12-24 |
| `www.ardernegardens.org.za` | Friends of the Arderne Gardens | open | none linked | allowed | robots.txt | 2026-12-23 |
| `areasprotegidas.ambiente.gob.ec` | Ministerio del Ambiente, Ecuador | resets the connection | not read | refused | its robots file cannot be reached | 2027-01-02 |
| `www.arena.berlin` | Arena Berlin | open to `*` | [silent on automated reading](https://www.arena.berlin/impressum/) | allowed | nothing bars reading | 2026-12-22 |
| `arena.meo.pt` | MEO Arena | open | privacy policy only | allowed | — | 2026-12-24 |
| `www.arenacdmx.com` | Arena Ciudad de México | open | on tickets, silent on automated reading | allowed | | 2026-12-23 |
| `arenamexico.com.mx` | Arena México | 403 | not read | refused | no page read | 2026-12-23 |
| `arenicave.am` | Areni-1 Cave | open | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `arhangelskoe.su` | Arkhangelskoye Museum-Reserve | open, `Crawl-delay: 3` | rules of a visit and of tickets only, silent on automated reading | allowed | — | 2026-12-23 |
| `arhv.sea.museum` | Australian National Maritime Museum | `ClaudeBot` closed | not read | refused | every page answers 403 | 2026-12-22 |
| `arka.am` | ARKA News Agency | `Crawl-delay: 15` | not read | not read | the terms | 2026-12-24 |
| `arkapana.pl` | Our Lady Queen of Poland parish, Bieńczyce (the Lord's Ark) | Joomla system paths closed | [privacy page](https://arkapana.pl/index.php/kontakt/polityka-prywatnosci-i-pliki-cookies.html), silent on automated reading; no terms of use found | allowed | closed paths not read | 2026-12-24 |
| `www.arkitera.com` | Arkitera | some paths closed | none linked | allowed | closed paths not read | 2026-12-23 |
| `www.armabali.com` | Agung Rai Museum of Art | some paths closed (the shop's and WordPress's own) | none linked | allowed | closed paths not read | 2026-12-22 |
| `www.armee.gouv.sn` |  | read | not read | not read | only robots.txt read; no page opened | 2026-12-24 |
| `armenia.travel` | Tourism Committee of the Ministry of Economy of the Republic of Armenia | some paths closed | [bar automated access, bar mining](https://armenia.travel/privacy-policy/) | refused | terms bar robots, automated access or mining, with no leave for an AI agent | 2026-10-02 |
| `armeniadiscovery.com` | Armenia Discovery | some paths closed | [bar robots](https://armeniadiscovery.com/en/terms-and-policy): no "automated tools, bots, or scrapers to collect data" | refused | the terms | 2026-12-24 |
| `armeniahiddengems.aua.am` | American University of Armenia | some paths closed | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `armenianchurch.org` | Mother See of Holy Etchmiadzin | open | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `armenianheritage.org` | not the heritage site: leads to `www.cheerybirdvintage.com` | not read: sent to another owner's site | not read | refused | a lapsed name; no source | 2026-12-24 |
| `armenianweekly.com` | The Armenian Weekly | open | [bar robots](https://armenianweekly.com/termsofservice/): no use "to spider, crawl, or scrape" | refused | the terms | 2026-12-24 |
| `armeniapedia.org` | Armeniapedia | `Crawl-delay: 120` | not read | not read | two minutes between requests | 2026-12-24 |
| `armenpress.am` | Armenpress | open | terms: no reproduction without consent, but for free use by law; silent on automated reading | allowed | facts only | 2026-12-24 |
| `armgeo.am` | Armenian Geographic | some paths closed | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `armradio.am` | Public Radio of Armenia, by its name | answers a challenge (403) | not read | refused | turns programs away; no page of it read | 2026-12-24 |
| `armstat.am` | Statistical Committee of Armenia, by its name | server error (500), with `www.` as without | not read | refused | the rules file is unreachable on this day | 2026-12-24 |
| `arquidiocesisdelahabana.org` | Archdiocese of San Cristóbal de La Habana | WordPress admin closed | none linked from the home page | allowed | — | 2026-12-24 |
| `www.arrivalguides.com` | ArrivalGuides (Smartvel) | some paths closed | [bar reproducing its texts, silent on automated reading](https://www.arrivalguides.com/en/Corporate/Disclaimer) | allowed | facts only; its entries bear no date, and some are old | 2026-12-23 |
| `artdaily.com` | ArtDaily | closes everything to `*` | not read | refused | no page read | 2026-12-23 |
| `www.artdex.com` | Artdex | some paths closed | [bar automated access](https://www.artdex.com/terms-of-use/): "You may not access any of the Services through any automated means including but not limited to the use of scripts or bots." | refused | terms bar automated access; nothing of it read | 2026-10-24 |
| `www.arte-coa.pt` | Fundação Côa Parque | none (404) | [bar copying of the shop's contents](https://www.arte-coa.pt/termos-e-condicoes/); silent on robots, mining and AI | allowed | — | 2026-10-26 |
| `artedakar.com` | Galerie Arte | some paths closed | none found | allowed | nothing refuses | 2026-12-24 |
| `www.artefacts.co.za` | Artefacts.co.za | closes five crawlers, none of ours | none found | allowed | robots.txt | 2026-12-23 |
| `arteporexcelencias.com` | Arte por Excelencias, magazine | `/core`, `/admin`, `/search` and the like closed | a privacy page only | allowed | closed paths not read | 2026-12-24 |
| `artessere.com` | Artessere, a gallery | — | not read | refused | 401 | 2026-12-22 |
| `www.artgallery.nsw.gov.au` | Art Gallery of New South Wales | `ClaudeBot`, `anthropic-ai` closed, a refusal of training; `*` open but for some paths | [silent on automated reading](https://www.artgallery.nsw.gov.au/about-us/about-website/copyright-policy/) | allowed | a refusal of training refuses no reading | 2026-12-22 |
| `www.artheritagegallery.com` | Art Heritage, gallery | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `artincontext.org` | Faessler Media GmbH (Art in Context) | open (`User-agent: *` / `Disallow:`) | [bar copying](https://artincontext.org/legal-notice/): "Reproduction, editing, distribution as well as the use of any kind outside the scope of the copyright law require a written permission of the author"; silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; names only recorded | 2026-10-25 |
| `www.artistvillage.org` | Taipei Artist Village and Treasure Hill Artist Village, Taipei Culture Foundation | none (404) | none found at the usual addresses | allowed | nothing refuses | 2027-01-02 |
| `www.artnews.com` | Penske Media (ARTnews) | `anthropic-ai`, `Claude-Web`, `ClaudeBot` under `Disallow: /`, a refusal of training | not read | refused | the home page redirects the fetch tool to tollbit.artnews.com, a paid gate for AI agents; nothing of it read | 2026-10-25 |
| `artplay.ru` | ArtPlay | `?p` queries closed | silent on programs | allowed | no query read | 2026-12-23 |
| `artsandculture.google.com` | Google Arts & Culture | open (`/api/`, `/incognito/`, `/journey/create/` closed) | [bar automated access only against robots.txt](https://policies.google.com/terms?hl=en-US): "using automated means to access content from any of our services in violation of the machine-readable instructions on our web pages" | allowed | one page read; facts only | 2026-12-24 |
| `www.artscape.co.za` | Artscape | open | none linked | allowed | robots.txt | 2026-12-23 |
| `www.artshousetrust.co.nz` | The Arts House Trust | some paths closed | bar reproducing images | allowed | no image taken | 2026-12-23 |
| `www.artshub.com.au` | ArtsHub | some paths closed | not read | refused | the site refuses programs (403) | 2026-12-22 |
| `artspace.com` | Artspace (Phaidon) | `ClaudeBot`, `anthropic-ai`, `Claude-Web` under `Disallow: /`; `Content-Signal: search=yes,ai-train=no`; `*` open | not read: the site redirects to www.phaidon.com/artspace, which answered 429 | refused | every page redirects to www.phaidon.com, which the table does not hold; the file itself refuses only training (#2012) | 2026-10-25 |
| `www.arukikata.co.jp` | Chikyu-no-Arukikata (地球の歩き方) | open (`User-agent: *` closes only `/wp-admin/`) | [silent on automated reading](https://www.arukikata.co.jp/terms/) | allowed | Art. 12 bars using, reprinting or altering others' text "without permission" (無断で使用、転載、改変する行為) — a bar on copying content, not on reading names; nothing on robots or AI | 2026-10-24 |
| `www.arup.com` | Arup | a few folders closed | legal page read | not used | no page read | 2026-12-24 |
| `asawright.org` | Asa Wright Nature Centre | open, `Crawl-delay: 10` | none found (404) | allowed | nothing bars reading; facts only | 2027-01-02 |
| `asbarez.com` | Asbarez, newspaper | answers 403 | not read | refused | turns programs away; no page of it read | 2026-12-24 |
| `asgam.com` | Inside Asian Gaming | open, uploads closed to `anthropic-ai`; `ai-train=no` | none at the usual addresses (404) | allowed | the closed use is training; one article read | 2026-12-23 |
| `ashtarak.am` | Town of Ashtarak, by its name | answers 403 | not read | refused | turns programs away; no page of it read | 2026-12-24 |
| `asi.nic.in` | Archaeological Survey of India | open | [silent on automated reading](https://asi.nic.in/pages/Copyright-Policy/) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.asiaculturaltravel.co.uk` | TanSuo Cultural Travel Solution Ltd. (China & Asia Cultural Travel) | open (closes only `/wp-admin/`) | [silent on automated reading](https://www.asiaculturaltravel.co.uk/terms-and-conditions/) (sales terms) | allowed | — | 2026-10-26 |
| `www.asiae.co.kr` | Asia Business Daily | open but for search | terms bar bots, crawlers and any automated means without leave in writing | refused | no page read; `view.asiae.co.kr` too | 2026-12-24 |
| `www.asianews.it` | AsiaNews | answers 403 | not read | refused | answers 403 | 2026-12-22 |
| `asiaplus.news` | Asia-Plus | `Content-Signal: ai-input=yes, ai-train=no`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | none linked; reproduction by permission | allowed | one article read, on the Sarazm crossing | 2026-12-22 |
| `www.asiatiquethailand.com` | Asiatique (Asset World Corporation) | none (404) | [the same terms](https://www.asiatiquethailand.com/terms-service) | allowed | facts only | 2026-12-24 |
| `www.aspect-studios.com` | ASPECT Studios, landscape architects | four paths closed | none found, a privacy page only | allowed | — | 2026-12-22 |
| `www.assegaai-submarine.co.za` | Submarine museum SAS Assegaai | none (404) | none found | allowed | no terms found | 2026-12-23 |
| `www.assembly.go.kr` | National Assembly | - | - | refused | refuse programs | 2026-12-24 |
| `www.assetworldcorp-th.com` | Asset World Corporation | `/intro-page` closed | [bar commercial reproduction](https://www.assetworldcorp-th.com/en/terms-of-service), silent on programs | allowed | facts only | 2026-12-24 |
| `www.assumption-cathedral.com` | Assumption Cathedral, Bangkok | WordPress admin closed | none found | allowed | facts only | 2026-12-24 |
| `at.govt.nz` | Auckland Transport | some paths closed | copyright statement: personal, non-commercial use; reproduction free if accurate and acknowledged | allowed | closed paths not read; facts only | 2026-12-23 |
| `www.atamanmuseum.com` | Ural Ataman Museum | some paths closed | none linked | allowed | closed paths not read | 2026-12-23 |
| `ataturkarboretumu.ogm.gov.tr` | Atatürk Arboretum (General Directorate of Forestry) | unreachable (timeout) | not read | refused | unreachable; to be read again | 2026-12-23 |
| `www.atayal.ntpc.gov.tw` | Wulai Atayal Museum, New Taipei City | every request answered by "Request Rejected" | not read | refused | the site turns programs away | 2027-01-02 |
| `athleticsillustrated.com` | Athletics Illustrated | answers 403 | not read | refused | the site refuses programs | 2026-12-23 |
| `www.atlantissanya.com` | Atlantis Sanya | none (404) | not read | refused | the home page is a script that checks for a browser | 2027-01-02 |
| `www.atlas.cdmx.gob.mx` | Ciudad de México | none: the address answers with the app's own page | not read | not read | not used | 2026-12-23 |
| `www.atlasobscura.com` | Atlas Obscura | answers 403 (through the fetch tool and to an ordinary client alike) | [not read](https://www.atlasobscura.com/terms) | refused | every page tried answers 403 to the fetch tool (the home page, a place page and an article); judged again since its line of 2026-10-02 read it as open, and nothing of it is counted | 2026-12-17 |
| `atta.travel` | Africa Travel and Tourism Association | only the text on content signals, no rule | none found at the usual addresses | allowed | facts only | 2027-01-02 |
| `www.au-senegal.com` | Imédia & Calao Production (au-senegal.com) | open | [allow](https://www.au-senegal.com/auteurs-et-mentions-legales,1101.html) | allowed | — | 2026-10-02 |
| `au.int` | African Union | `ClaudeBot` and others closed; `*` open; Content-Signal ai-train=no, use=reference | legal notice silent on automated reading | allowed | a refusal of training refuses no reading; facts only | 2026-12-23 |
| `www.aucklandartgallery.com` | Tātaki Auckland Unlimited | open | silent on robots | allowed | nothing refuses | 2026-12-23 |
| `www.aucklandbotanicgardens.co.nz` | Auckland Botanic Gardens | none (404) | no terms page found | allowed | nothing refuses | 2026-12-24 |
| `www.aucklandbuskersfestival.co.nz` | Auckland International Buskers Festival | open | no terms page found | allowed | nothing refuses | 2026-12-24 |
| `www.aucklandcouncil.govt.nz` | Auckland Council | not read: 406 | not read | refused | answers 406 to a program | 2026-12-23 |
| `aucklandleisure.co.nz` | Auckland Council, pools and leisure centres | none (404) | its terms cover the use of the pools only | allowed | the council's main site refuses programs, this one answers them; ask again if that changes | 2026-12-23 |
| `www.aucklandlive.co.nz` | Tātaki Auckland Unlimited | `/search/events`, `/style-guide`, `/error-500` closed | silent on robots | allowed | nothing refuses | 2026-12-23 |
| `www.aucklandmuseum.com` | Auckland War Memorial Museum | open to `*`, some paths closed; `ClaudeBot` and `anthropic-ai` closed | bar reproduction only | allowed | the closed names are of training | 2026-12-23 |
| `www.aucklandnightmarkets.co.nz` | Auckland Night Markets | open; `ai-input=yes` | no terms page | allowed | it says yes to use as input | 2026-12-23 |
| `www.aucklandnz.com` | Tātaki Auckland Unlimited (Auckland Council) | open | [allow](https://aucklandunlimited.com/terms-conditions) | allowed | — | 2026-10-02 |
| `aucklandpride.org.nz` | Auckland Pride | not the reason | bar scraping, crawling and automated queries | refused | the terms | 2026-12-24 |
| `www.aucklandseakayaks.co.nz` | Auckland Sea Kayaks | the admin path only is closed | booking terms, silent on automated reading | allowed | closed path not read | 2026-12-23 |
| `www.aucklandstadiums.co.nz` | Auckland Stadiums | open | silent on automated reading | allowed | no page of it was read | 2026-12-24 |
| `www.aucklandzoo.co.nz` | Auckland Zoo | open | bar robots, scraping and "any other automated means of any kind" | refused | the terms | 2026-12-23 |
| `audiala.com` | Audiala, audio guides | open | no terms page found | allowed | nothing bars reading; facts only; used where no better page dates the fact | 2026-12-23 |
| `www.auditorio.com.mx` | Auditorio Nacional | closes /manager/ | copyright, silent on automated reading | allowed | source named | 2026-12-23 |
| `audleydancehall.com.au` | Audley Dance Hall and Cafe | open | [silent on automated reading](https://audleydancehall.com.au/terms-and-condition/) | allowed | a fact is read, no text is copied | 2026-12-22 |
| `www.audubon.org` | National Audubon Society | some paths closed | [bar "robot", "spider" or other automatic device](https://www.audubon.org/terms-use) | refused | terms bar automated access | 2027-01-02 |
| `www.auschwitz.org` | Auschwitz-Birkenau State Museum | `/gfx/` and `/pdf/` closed, save documents | [copyright](https://www.auschwitz.org/copyright/): non-commercial, strictly educational use, "www.auschwitz.org" named; other use by written consent; silent on automated reading | allowed | facts only, source named | 2026-12-24 |
| `www.ausleisure.com.au` | Australasian Leisure Management | open; content signals `search=yes,ai-train=no,use=reference` | not read | refused | the site refuses programs (403) | 2026-12-22 |
| `www.austadiums.com` | Austadiums | open | for human users only | refused | the terms | 2026-12-22 |
| `www.australia.com` | Tourism Australia | some paths closed | [silent on automated reading](https://www.australia.com/en/terms-and-conditions.html) | allowed | closed paths not read | 2026-10-02 |
| `www.australiaday.org.au` | Australia Day Council | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `australian.museum` | Australian Museum | a `Claude-User` group leaves all but `/search` open | [silent on automated reading](https://australian.museum/copyright/) | allowed | the search is not used | 2026-12-22 |
| `australianballet.com.au` | The Australian Ballet | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `australianbartender.com.au` | Australian Bartender (Yaffa) | open | [personal, non-commercial use](https://australianbartender.com.au/terms-conditions/) | allowed | — | 2026-12-22 |
| `www.australiantraveller.com` | Australian Traveller Media Pty Ltd | some paths closed | [bar automated access](https://www.australiantraveller.com/terms-of-use/) | refused | terms bar robots, automated access or mining, with no leave for an AI agent | 2026-10-02 |
| `www.australianturfclub.com.au` | Australian Turf Club | some paths closed | not read | refused | answers 429 | 2026-12-22 |
| `austria-forum.org` | Austria-Forum | some paths closed | not found | allowed | closed paths not read | 2026-12-23 |
| `avesta.tj` | Avesta, news agency of Tajikistan | system paths closed | none linked | allowed | one article read, on Ishratkhana | 2026-12-22 |
| `www.aviasales.ru` | Go Travel Un Limited, Hong Kong (Авиасейлс) | some paths closed | [bar automated access](https://www.aviasales.ru/terms-of-use) | refused | terms bar robots, automated access or mining, with no leave for an AI agent | 2026-10-02 |
| `www.avidaportuguesa.com` | A Vida Portuguesa | none (the address answers a page) | delivery, privacy and vouchers | allowed | one page read | 2026-12-24 |
| `www.avondalesundaymarkets.co.nz` | Avondale Sunday Markets | none (404) | none (404) | allowed | the page is of 2012 | 2026-12-23 |
| `www.avygeo.com` | AvyGeo, a guide made by a program | `/*/out/` closed | none found at the usual addresses | not read | a guide made by a program adds no word of its own | 2027-01-02 |
| `www.awamaki.org` | Awamaki (non-profit; a Shopify shop) | open for public pages; it also carries a text addressed to AI agents | [bar crawling and scraping](https://www.awamaki.org/policies/terms-of-service) | refused | read before its terms were; nothing of it is used | 2026-12-21 |
| `www.awanakancha.com` | Awana Kancha | `ClaudeBot`, `anthropic-ai`, `Claude-Web` under `Disallow: /`; `Content-Signal: search=yes,ai-train=no,use=reference` | linked and gone (404) | allowed | a refusal of training refuses no reading (#2012); the site is a restored copy of one of 2019 | 2026-12-21 |
| `www.awaygowe.com` | AwayGoWe Travel + Adventure Blog | some paths closed (`/wp-admin/`); the same file through the fetch tool | no terms page linked (a [privacy policy](https://www.awaygowe.com/privacy-policy/) only) | allowed | — | 2026-12-18 |
| `awoladventures.co.nz` | AWOL Canyoning Adventures | open | booking terms, silent on automated reading | allowed | nothing refuses | 2026-12-23 |
| `www.ayana.com` | Ayana hotels | booking paths closed, to Claude's agents by name as to all | none seen | allowed | two pages read | 2026-12-22 |
| `www.aydinlik.com.tr` | Aydınlık, newspaper | some paths closed | [bar copying](https://www.aydinlik.com.tr/kunye-sayfasi) | allowed | a bar on copying is no bar on reading; facts only; closed paths not read | 2026-12-23 |
| `www.ayutthaya-history.com` | Ayutthaya Historical Research | open | disclaimer: no republishing, personal and non-commercial use | allowed | silent on programs; facts only, no text copied | 2026-12-24 |
| `azammarine.com` | Azam Marine, ferries | names a sitemap alone | only a [privacy page](https://azammarine.com/privacy-policy), silent on automated reading | allowed | facts only | 2027-01-02 |
| `azatutyun.am` | RFE/RL, the Armenian service | some paths closed | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `azharpark.com` | Al-Azhar Park | none | no terms page linked | allowed | a "Coming soon" page only | 2026-12-22 |
| `www.baan-khanitha.com` | - | - | not read | refused | they answer programs with 403 or with a check against robots | 2026-12-24 |
| `babmsr.com` | Bab Masr (Welad El Balad Media) | some paths closed | no terms page linked; the footer bars commercial reproduction | allowed | facts, not text | 2026-12-22 |
| `www.bacc.or.th` | - | - | not read | refused | they answer programs with 403 or with a check against robots | 2026-12-24 |
| `backoftheferry.com` | a private blog on Sydney's pubs | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.badachu.com.cn` | Badachu Park | no answer | not read | refused | times out | 2026-12-24 |
| `www.badaling.cn` | Badaling | none over http, no answer over https | not readable | allowed | drawn by a script, no text to read | 2026-12-24 |
| `baddemanorscafe.com.au` | the business of that name | no answer | not read | not read | the address does not answer | 2026-12-22 |
| `bafujiinfos.com` | Bafujiinfos.com, a news site of Burkina Faso | `/wp-admin/` closed | no terms page linked (footer "All rights reserved") | allowed | — | 2026-12-22 |
| `www.bagelmama.com` | Bagelmama | certificate for another name | *not read* | refused | failing certificate, with `www.` as without | 2026-12-24 |
| `bahai.in` | Bahá'ís of India | no answer but 403 | not read | refused | answers 403 to a program | 2026-12-23 |
| `bahaihouseofworship.in` | Lotus Temple | no answer but 403 | not read | refused | answers 403 to a program | 2026-12-23 |
| `bahia.ws` | Bahia.ws | open | [silent on automated reading](https://bahia.ws/termos-e-condicoes-de-uso/) | allowed | — | 2026-10-02 |
| `www.bahndampf.de` | Bahndampf, a private site | service paths closed | not read | refused | no page opened | 2026-12-24 |
| `baijiahao.baidu.com` | Baidu (百家号) | disallows every agent (`User-agent: *` / `disallow: /`) | not read | refused | `robots.txt` disallows every agent | 2026-10-24 |
| `baike.baidu.com` | Baidu | disallows every agent | not read | refused | `robots.txt` disallows every agent; nothing of it read | 2026-10-25 |
| `baiyokesky.baiyokehotel.com` | Baiyoke Sky Hotel | open | none found | allowed | facts only | 2026-12-24 |
| `www.bali-zoo.com` | Bali Zoo | open | none seen | allowed | a page read | 2026-12-22 |
| `bali.antaranews.com` | ANTARA, the state news agency's Bali office | none (404) | the footer of every article forbids "mengambil konten, melakukan crawling atau pengindeksan otomatis untuk AI" without ANTARA's written leave | refused | the site forbids programs to take its content for AI | 2026-12-22 |
| `bali.com` | Bali.com, a travel guide | open but for `/wp-admin/` | bar scraping and crawling "for any commercial purpose" | allowed | the project is not commercial; a few pages, one at a time | 2026-12-22 |
| `bali.idntimes.com` | PT Media Putra Nusantara (IDN Times, its Bali edition) | query strings and search closed | as `www.idntimes.com` | allowed | as `www.idntimes.com` | 2026-12-22 |
| `balibeachsanur.com` | Bali Beach Hotel | open | none seen but a privacy page | allowed | one page read | 2026-12-22 |
| `www.balibirdpark.com` | Bali Bird Park | open | none seen | allowed | a page read | 2026-12-22 |
| `balibutterflypark.com` | Bali Butterfly Park | unreachable (no answer) | not read | refused | unreachable; to be read again | 2026-12-22 |
| `www.balikcisabahattin.com` | Balıkçı Sabahattin, restaurant | some paths closed; `ai-input=yes` | [bar copying](https://www.balikcisabahattin.com/blank-2) | allowed | a bar on copying is no bar on reading; facts only | 2026-12-23 |
| `www.balipost.com` | Bali Post, a daily | an empty file | [free for reference and non-commercial use](https://www.balipost.com/copyright), with the source named | allowed | facts, not text | 2026-12-22 |
| `www.balisafarimarinepark.com` | Taman Safari Bali | no rule: only the text that explains content signals, none set | none seen | allowed | one page read | 2026-12-22 |
| `balisatudata.baliprov.go.id` | Province of Bali, open data | open | no licence on the datasets seen | allowed | no boundaries found | 2026-12-23 |
| `www.balitouristic.com` | Bali Touristic | open | not read | refused | its page answers 403 | 2026-12-22 |
| `balletfolkloricodemexico.com.mx` | Ballet Folklórico de México | closes everything to `*` | not read | refused | no page read | 2026-12-23 |
| `bamada.net` | Bamada.net, a Malian news site that republishes the national press | `*` open (`Allow: /`, WordPress and query paths closed) with `Content-Signal: search=yes,ai-train=no,use=reference`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` with other AI crawlers under `Disallow: /`, a refusal of training; no group names `Claude-User` | not read | allowed | judged on `robots.txt`; two articles on the river traffic read for Mopti's gold | 2026-12-24 |
| `ban.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open; a few pages, one at a time; closed paths not read | 2026-12-22 |
| `www.bangkok.com` | Hotels.com | leads to hotels.com | not read | not read | no longer a guide | 2026-12-24 |
| `www.bangkokbiznews.com` | Krungthep Turakij (Nation Group) | `/search`, `/*.php`, `/*.htm*` closed | the terms' address leads to the home page | refused | as above; no page used | 2026-12-24 |
| `bangkokdolls.com` | no longer the doll museum | - | - | refused | the name now holds a blog on online casinos | 2026-12-24 |
| `www.bangkokpost.com` | Bangkok Post | `/faq/`, `/member/`, `/share/` and others closed | [bar copying and republishing](https://www.bangkokpost.com/terms), silent on programs; a subscriber may view for study | allowed | facts only; closed paths not read. An article for subscribers prints its body with the letters reversed: that text is not read back and is no source | 2026-12-24 |
| `www.bangkokriver.com` | Bangkok River Partners | closes `ClaudeBot`, `anthropic-ai`, `Claude-Web`; its content signal bars training and allows reference | none found | allowed | it refuses training, not reading; not cited | 2026-12-24 |
| `www.bangkoktourist.com` | Bangkok Travel Guide (bangkoktourist.com), a Thai-language guide by a team of Bangkok residents; no legal entity named | some paths closed (`User-agent: *` closes `/go/`; `ia_archiver` under `Disallow: /`); the file the fetch tool gets is the same | no terms page linked; the [privacy policy](https://www.bangkoktourist.com/privacy/) is silent on automated reading, and `/.well-known/tdmrep.json` answers 404 | allowed | — | 2026-11-01 |
| `banjarhotspring.co.id` | the hot springs of Banjar | open | none seen | allowed | a page read | 2026-12-22 |
| `bankhotel.com.au` | Bank Hotel, Newtown | open | none linked from the pages read | allowed | — | 2026-12-22 |
| `banks.am` | Banks.am, news, by its name | answers a challenge (403) | not read | refused | turns programs away; no page of it read | 2026-12-24 |
| `www.banyantree.com` | - | - | not read | refused | they answer programs with 403 or with a check against robots | 2026-12-24 |
| `bao.am` | Byurakan Astrophysical Observatory | none | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `www.baoan.org.tw` | Dalongdong Baoan Temple, Taipei (大龍峒保安宮) | open but `/photo/`, `/admin/` and some forms | [copyright statement](https://www.baoan.org.tw/index.php?action=copyright&lang=en): fair use; silent on programs | allowed | facts only | 2027-01-02 |
| `www.bar83.com.au` | the business of that name | no answer | not read | not read | the address does not answer | 2026-12-22 |
| `www.barandbench.com` | Bar and Bench, law news | open | bind the reader, silent on robots | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.barangaroo.com` | Place Management NSW (New South Wales government) | three paths closed | [CC BY 4.0 unless a page says otherwise](https://www.barangaroo.com/copyright) | allowed | closed paths not read | 2026-12-22 |
| `barbadosnationaltrust.org` | Barbados National Trust | unreachable (522) | not read | refused | unreachable; to be read again | 2026-12-13 |
| `www.barcelo.com` | Barceló Hotel Group (Barceló Experiences travel guide) | answers 403 to an ordinary client, an unavailable file, which allows (RFC 9309 § 2.3.1.3); the fetch tool gets a `*` group that leaves `/guia-turismo/` open; no Anthropic agent named | not read | allowed | judged on `robots.txt` alone; the guide page tried for Higüey answered 404, and nothing of it is counted | 2026-12-18 |
| `barevarmenia.com` | Barev Armenia | some paths closed | privacy page: silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.barfloridita.com` | El Floridita, the bar's own site | open; `Content-Signal` admits AI input | none linked | allowed | — | 2026-12-24 |
| `barismanco.kadikoy.bel.tr` | Kadıköy Municipality | open | none linked | allowed | nothing bars reading | 2026-12-23 |
| `www.barrierair.co.nz` | Barrier Air | some paths closed; `ai-train=no`, `ClaudeBot` and `anthropic-ai` under `Disallow: /`, a refusal of training | conditions of carriage | allowed | one page read, not cited | 2026-12-23 |
| `www.bartsboekje.com` | Barts Booklet | some paths closed | [silent on automated reading](https://www.bartsboekje.com/en/algemene-voorwaarden/) | allowed | — | 2026-10-24 |
| `batafiche.trentu.ca` | Trent University | none (404) | none linked | allowed | no robots.txt | 2026-12-23 |
| `www.batchwinery.com` | Batch Winery | some paths closed | none linked but booking terms | allowed | closed paths not read | 2026-12-23 |
| `www.bauhaus.de` | Bauhaus-Archiv / Museum für Gestaltung | `/wp-admin/` closed | [silent on automated reading](https://www.bauhaus.de/impressum/) | allowed | closed path not read | 2026-12-22 |
| `baxter.uct.ac.za` | University of Cape Town | open | read: no ban on programs | allowed | terms | 2026-12-23 |
| `www.bayharbour.co.za` | Bay Harbour Market | open | none found | allowed | no terms found | 2026-12-23 |
| `www.bayside.nsw.gov.au` | Bayside Council | some paths closed | [silent on automated reading](https://www.bayside.nsw.gov.au/website-disclaimer) | allowed | closed paths not read | 2026-12-22 |
| `www.baytalfann.com` | Bayt Al Fann | some paths closed | no terms page linked | allowed | — | 2026-10-24 |
| `www.bbc.com` | BBC | `anthropic-ai`, `Claude-Web`, `ClaudeBot` under `Disallow: /`, a refusal of training | not read | refused | the fetch tool declines the host, so no page of it can be read | 2026-10-25 |
| `www.bbtnews.com.cn` | Beijing Business Today | 403 | not read | refused | 403 to programs, the robots file too | 2026-12-24 |
| `bdot10k.geoportal.gov.pl` | a guessed name | connection reset | *not read* | refused | not reachable; BDOT10k is on `mapy.geoportal.gov.pl` | 2026-12-24 |
| `beachsafe.org.au` | Surf Life Saving Australia | open; `Content-Signal: search=yes, ai-input=yes` | no terms found, a privacy page only | allowed | — | 2026-12-22 |
| `bebekbengil.co.id` | Bebek Bengil | open | none seen | allowed | two pages read | 2026-12-22 |
| `www.beijing.gov.cn` | City of Beijing, Chinese | `/sd` closed | none linked | allowed | the closed path is not read | 2026-12-24 |
| `www.beijinghikers.com` | Beijing Hikers | a site map only | silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.beijinghuguang.com` | Huguang Guild Hall | no answer | not read | refused | its robots file could not be read | 2026-12-24 |
| `www.beijingzoo.com` | Beijing Zoo | not read | not read | refused | its certificate is of another name | 2026-12-24 |
| `beinsports.com.tr` | beIN Sports | open | [silent on automated reading](https://beinsports.com.tr/beinsports/site-sozlesmesi) | allowed | nothing bars reading | 2026-12-23 |
| `www.belcanto.pt` | Belcanto (Grupo José Avillez) | WordPress admin closed | privacy policy only | allowed | closed paths not read | 2026-12-24 |
| `www.belganewsagency.eu` | Belga, Belgium's news agency | `Claude-User` in a group of AI fetchers | not read | refused | its `robots.txt` names the reading agent | 2026-12-24 |
| `www.bella.tw` | Bella, a magazine, Taiwan | open but `/admin/` and `/search?` | `/privacypolicy` read: no clause against programs | allowed | facts only | 2027-01-02 |
| `www.bellasartes.co.cu` | Museo Nacional de Bellas Artes | open, asks 10 s between requests | not read | not read | its page answers with an error | 2026-12-24 |
| `bellavistacloudforest.com` | Bellavista Cloud Forest, lodge and private reserve | some paths closed (`/wp-admin/`) | no terms page linked | allowed | closed paths not read | 2027-01-02 |
| `belliesenroute.com` | Bellies En-Route | configuration, search and account paths closed | no terms page linked | allowed | the food tour's own site | 2026-12-22 |
| `www.belmond.com` | Belmond | closes only `archive.org_bot` | [Terms](https://www.belmond.com/en/legal/terms-and-conditions) | allowed | terms read: no ban on programs | 2026-12-23 |
| `beltur.istanbul` | Beltur, the city's catering company | some paths closed | none linked, only privacy and cookie pages | allowed | closed paths not read | 2026-12-23 |
| `belvoir.com.au` | Belvoir | open | none on reading | allowed | nothing bars a reader | 2026-12-22 |
| `beninwebtv.bj` | Bénin Web TV | closes `ClaudeBot` and `anthropic-ai`; says answer robots stay under `*` | [bar reproduction](https://beninwebtv.bj/mentions-legales/) | allowed | the training group only; facts only | 2026-12-24 |
| `www.bennelong.com.au` | Bennelong | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.berghain.berlin` | Berghain | open to `*` | [silent on automated reading](https://www.berghain.berlin/en/imprint/) | allowed | nothing bars reading | 2026-12-22 |
| `berlin-nikolaiviertel.com` | Nikolaiviertel e. V. | one plugin file closed | [silent on automated reading](https://berlin-nikolaiviertel.com/impressum/) | allowed | closed path not read; used in no file | 2026-12-22 |
| `www.berlin.de` | Land Berlin | some paths closed; its comments allow automated programs that name themselves | [silent on mining and copying of facts](https://www.berlin.de/wir-ueber-uns/impressum/) | allowed | looked at and used in no file | 2026-12-22 |
| `www.berlinale.de` | Berlinale | `/api/` and test pages closed | [silent on automated reading](https://www.berlinale.de/en/legal-notice.html) | allowed | closed paths not read | 2026-12-22 |
| `www.berliner-philharmoniker.de` | Berliner Philharmoniker | system paths closed | not read | refused | 403 to our client; linked as a website only | 2026-12-22 |
| `www.berliner-unterwelten.de` | Berliner Unterwelten e. V. | none (404) | [silent on automated reading](https://www.berliner-unterwelten.de/footer-menue/spalte-1/impressum.html) | allowed | nothing bars reading | 2026-12-22 |
| `www.berlinerbaeder.de` | Berliner Bäder-Betriebe | addresses with `id=` closed | [silent on automated reading](https://www.berlinerbaeder.de/impressum/) | allowed | closed addresses not read | 2026-12-22 |
| `www.berlinerdom.de` | Berliner Dom | system paths closed | [silent on automated reading](https://www.berlinerdom.de/en/legal-notice/) | allowed | closed paths not read | 2026-12-22 |
| `berlinischegalerie.de` | Berlinische Galerie | system paths and `/uploads/` closed | [silent on automated reading](https://berlinischegalerie.de/impressum/); downloads "für den persönlichen Gebrauch" | allowed | closed paths not read; facts are taken, no text or picture | 2026-12-22 |
| `www.bernama.com` | Malaysian National News Agency | closes AI crawlers of training by name | not read | refused | terms not read; nothing read | 2026-12-24 |
| `www.bertrand.pt` | Livraria Bertrand | refuses the request (403) | not read | refused | the server | 2026-12-24 |
| `www.bethellsbeach.com` | Bethells Beach Cottages | open | booking terms, silent on automated reading | allowed | nothing of it is cited | 2026-12-23 |
| `www.betterread.com.au` | Better Read Than Dead | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `www.beykoz.bel.tr` | Beykoz Municipality | some paths closed, `/tarihi-mekanlar` among them | none linked | allowed | closed paths not read: they are its pages on historic places | 2026-12-22 |
| `www.beytalsalaam.com` | Beyt al Salaam, a hotel | named downloaders closed | none found at the usual addresses | allowed | facts only | 2027-01-02 |
| `www.bfm.ru` | Business FM | some paths closed | `/page/rules`, silent on programs | allowed | read, not cited | 2026-12-23 |
| `bg.am` | Lovers' Park, Yerevan (Boghossian Gardens) | open | rules of the garden only | allowed | facts only | 2026-12-24 |
| `www.bgiethiopia.com` | BGI Ethiopia | 404 | none found | allowed | the home page has no text without scripts | 2026-12-23 |
| `www.bhaktibharat.com` | Bhakti Bharat, temple guide | one path closed | none found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `bharatmandapam.com` | Bharat Mandapam | no answer | not read | refused | did not answer on this day | 2026-12-23 |
| `bianet.org` | bianet | some paths closed | none linked, only privacy pages | allowed | closed paths not read | 2026-12-23 |
| `www.bianyifang.com` | Bianyifang | `/cyproductlist_1/`, `/verify*` closed | none linked | allowed | the closed paths are not read | 2026-12-24 |
| `biblio.co.nz` | Biblio | some paths closed; a delay of 10 s | not read | refused | the site refuses programs (403) | 2026-12-22 |
| `bienal.iksv.org` | İKSV | open | none linked | allowed | nothing bars reading | 2026-12-23 |
| `biennaledakar.org` | Dak'Art | some paths closed | [bar reproduction](https://biennaledakar.org/mentions-legales/) | allowed | no bar on programs; facts only | 2026-12-24 |
| `www.biennaleofsydney.art` | Biennale of Sydney | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `biesmiellah.co.za` | Biesmiellah restaurant | answers a placeholder page | none found | allowed | only a logo to read | 2026-12-23 |
| `bigenc.ru` | Great Russian Encyclopaedia | redirects to another site | not read | refused | moved to `bre.ruwiki.ru`, not judged | 2026-12-24 |
| `bijutsutecho.com` | Bijutsu Techo (美術手帖) | some paths closed (`/mypage/`, `/search/`) | [bar copying](https://bijutsutecho.com/terms): "当社のコンテンツの無断複製、無断転載その他の無断二次利用行為等…"; silent on robots, scraping and AI | allowed | a bar on copying is no bar on reading; names only recorded | 2026-10-24 |
| `www.bikeauckland.org.nz` | Bike Auckland | not read: 403 | not read | refused | answers 403 to a program | 2026-12-23 |
| `www.bikeparks.co.nz` | Bike Parks Ltd | open | terms of riding, silent on automated reading | allowed | nothing refuses | 2026-12-23 |
| `www.bikiniberlin.de` | BHG Berlin Immobilien GmbH & Co. KG | system paths closed; bots that train models closed by name | [silent on automated reading](https://www.bikiniberlin.de/en/terms-u-conditions/) | allowed | the named groups refuse training; closed paths not read | 2026-12-22 |
| `bikubali.com` | Biku | open but for `/wp-admin/`, `/wp-includes/` | none seen | allowed | the home page read | 2026-12-22 |
| `bildhauerei-in-berlin.de` | HTW Berlin, museum studies (Bildhauerei in Berlin) | some paths closed (`/wp-admin/` only) | [silent on automated reading](https://bildhauerei-in-berlin.de/impressum/) (a legal notice with no clause on robots, scraping, mining or AI; no licence for the texts) | allowed | — | 2026-10-25 |
| `www.binbirdirek.com.tr` | the operator of the Binbirdirek Cistern | some paths closed | none linked | allowed | closed paths not read | 2026-12-23 |
| `bioone.org` | BioOne | answers with a web page | not read | refused | no usable answer | 2026-12-23 |
| `www.birgun.net` | BirGün, newspaper | some paths closed | [bar copying](https://www.birgun.net/page/gizlilik-kullanim-sartlari-428194) | allowed | a bar on copying is no bar on reading; closed paths not read | 2026-12-23 |
| `bishoftu.gov.et` | not known | the name does not resolve | not read | refused | no answer | 2026-12-23 |
| `www.bizcommunity.com` | Bizcommunity | some paths closed | none found | allowed | the articles are open | 2026-12-23 |
| `bjk.com.tr` | Beşiktaş JK | answers a challenge | not read | refused | turns programs away | 2026-12-22 |
| `www.bkmagazine.com` (and `bk.asia-city.com`, which redirects there) | Coconuts Media Limited (BK Magazine; the terms name Asia City Media Group) | open (`User-agent: *` closes `/wp-admin/` only); the file the fetch tool gets is the same | [bar copying](https://www.bkmagazine.com/terms-of-service/): content is for "personal use only", with "no copying, redistribution, retransmission, publication or commercial exploitation" without permission; nothing on robots, mining or AI | allowed | a bar on copying is no bar on reading names: a few pages, one at a time | 2026-11-01 |
| `binamarga.pu.go.id` | Direktorat Jenderal Bina Marga, the ministry's roads directorate | some paths closed (`/assets/`, `/invt/`, `/v3/`) | none linked | allowed | closed paths not read | 2026-12-22 |
| `www.binglanggu.com` | Binglanggu | none (404) | no terms page linked from the home page | allowed | facts only; http; pages of 2015–2018 in GB encoding | 2027-01-02 |
| `www.biocentroguembe.com` | Biocentro Güembé | service paths closed | none found | allowed | nothing refuses | 2026-12-24 |
| `www.bip.krakow.pl` | City of Kraków, public information bulletin | `/captcha` closed; `PetalBot`, `AhrefsBot` closed | [re-use rules](https://www.bip.krakow.pl/?dok_id=48482): any purpose, with source, dates and changes named; silent on automated reading | allowed | source named | 2026-12-24 |
| `www.birdingecotours.com` | Birding Ecotours, a firm of bird tours | open; one advertising agent closed | read: the conditions of a tour, nothing on programs | allowed | nothing refuses | 2026-12-27 |
| `www.birdsbolivia.com` | Birds Bolivia | the name does not resolve | not reached | refused | no address answers | 2026-12-24 |
| `birdsofbolivia.org` | Birds of Bolivia, the site of the country's field guide | service paths closed | none found: no answer at `/terms/` or `/privacy-policy/`, and the page answered links none | allowed | nothing refuses | 2026-12-27 |
| `www.bishushanzhuang.com.cn` | Chengde Mountain Resort | none (404) | not readable | allowed | drawn by a script, no text to read | 2026-12-24 |
| `www.bj-sea.com` | Beijing Aquarium | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `bj.bendibao.com` | Bendibao | 202 with a challenge page | not read | refused | a challenge to programs | 2026-12-24 |
| `bj.happyvalley.cn` | Happy Valley Beijing | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `bj.news.cn` | Xinhua, Beijing | no answer | not read | refused | its robots file could not be read | 2026-12-24 |
| `www.bjchp.gov.cn` | Changping District | connection reset | not read | refused | its robots file could not be read | 2026-12-24 |
| `www.bjchy.gov.cn` | Chaoyang District government | none (answers with a page) | none linked | allowed | facts only; one chapter of the district's chronicle was read | 2026-12-24 |
| `www.bjconcerthall.cn` | Beijing Concert Hall | none (404) | bar reprinting without leave, silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.bjdch.gov.cn` | Dongcheng District | none (404) | none linked | allowed | no page read | 2026-12-24 |
| `www.bjdgy.com` | once the Grand View Garden | open | none linked | allowed | now an unrelated site on games and software; nothing taken | 2026-12-24 |
| `www.bjfsh.gov.cn` | Fangshan District | closes everything | not read | refused | the robots file | 2026-12-24 |
| `www.bjft.gov.cn` | Fengtai District | none | legal notice `/ftq/wzsm/201811/1629e4a72ac34024bd1e995f62009976.shtml`: fair use with the source named; silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.bjghzl.com.cn` | Beijing Planning Exhibition Hall | none (404) | none linked | allowed | a script page with no text to read | 2026-12-24 |
| `www.bjgjg.com` | Beijing Ancient Architecture Museum | not read | not read | refused | its certificate is of another host | 2026-12-24 |
| `www.bjhd.gov.cn` | Haidian District | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `www.bjhr.gov.cn` | Huairou District | none (404) | none linked | allowed | no page used | 2026-12-24 |
| `www.bjmtg.gov.cn` | Mentougou District | none | legal notice `/bjmtg/c100913/common_cover_detail.shtml`: fair use with the source named; silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.bjmy.gov.cn` | Miyun District | none (404) | none linked | allowed | no page used | 2026-12-24 |
| `www.bjnews.com.cn` | The Beijing News | open, Crawl-delay 5 | [bar reprinting and commercial use, silent on automated reading](https://www.bjnews.com.cn/site/copyright) | allowed | facts only, five seconds between requests | 2026-12-24 |
| `www.bjp.org.cn` | Beijing Planetarium | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `www.bjry.com` | Beijing People's Art Theatre | open | none linked | allowed | a script page with no text to read | 2026-12-24 |
| `www.bjsjs.gov.cn` | Shijingshan District | none | legal notice `/sjssy/flsm/`: fair use with the source named; silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.bjstoneartmuseum.org.cn` | Beijing Art Museum of Stone Carvings | none (404) | legal notice `/falvshengming/` of 26 January 2015: for browsing; no reprint, excerpt or copy without written leave; quotation for no gain names author and source; silent on automated reading | allowed | facts only; the site moves to `wwj.beijing.gov.cn` on 1 January 2027 | 2026-12-24 |
| `www.bjtzh.gov.cn` | Tongzhou District government | closes the whole site to all but Baidu | not read | refused | robots | 2026-12-24 |
| `www.bjwhg.com.cn` | Beijing's cultural centre | no answer | not read | refused | its robots file could not be read | 2026-12-24 |
| `www.bjxch.gov.cn` | Xicheng District | none (404) | [allow fair use for public information with the source named, bar mirrors](https://www.bjxch.gov.cn/flsm.html) | allowed | facts only; its list of old shops is a script page with no text | 2026-12-24 |
| `blackwattlebay.insw.com` | Blackwattle Bay, Infrastructure NSW | open | none linked from the pages read | allowed | nothing bars a reader | 2026-12-22 |
| `www.blakmarkets.com.au` | Blak Markets | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `blendergallery.com` | Blender Gallery | some paths closed (a Shopify shop) | no terms found | allowed | closed paths not read | 2026-12-22 |
| `www.blick.ch` | Ringier Medien Schweiz (Ringier AG), Blick | names `ClaudeBot` with a crawl delay only (no disallow) | [silent on automated reading](https://www.blick.ch/services/impressum-blick-gruppe-id5697115.html) (no terms page linked; the AI page describes Blick's own use) | allowed | — | 2026-10-24 |
| `blog.artsper.com` | MUMART SAS (Artsper Magazine) | some paths closed (`/wp-admin/`, share links) | [bar copying](https://media.artsper.com/public/pdf/legal/terms_of_use_de.pdf): texts and works "are strictly reserved under copyright", "only a private use … is permitted"; silent on robots, scraping and AI | allowed | a bar on copying is no bar on reading; names only recorded | 2026-10-24 |
| `blog.delhifoodwalks.com` | Delhi Food Walks, a guide's blog | admin pages closed | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `blog.sa-venues.com` | SA-Venues | open | none found | allowed | no terms found | 2026-12-23 |
| `blog.tanzaniaodyssey.com` | Tanzania Odyssey, a tour firm | open | none found at the usual addresses | allowed | facts only | 2027-01-02 |
| `blog.tuimusement.com` (and `blog.musement.com`, which redirects there) | TUI Musement | some paths closed (`/wp-admin/`, `/?s=`, `/search/`); `Crawl-delay: 5` | [silent on automated reading](https://www.musement.com/us/terms-conditions-p/) (terms of sale only) | allowed | one page at a time, at least 5 seconds apart (its `Crawl-delay`) | 2026-10-24 |
| `blog.turkishairlines.com` | Turkish Airlines (blog) | answers 403 | not read | refused | answers 403 to robots.txt and to the article page | 2026-10-24 |
| `blog.yatradham.org` | YatraDham, travel agency | answers a page in place of the file | not read | refused | the page asked for answered 403 | 2026-12-23 |
| `blogs.timesofisrael.com` | The Times of Israel, blogs | open | silent on automated reading | allowed | nothing bars reading; cited nowhere | 2026-12-22 |
| `www.bluemountainsgazette.com.au`, `www.canberratimes.com.au` | Australian Community Media | names Claude-User | not read | refused | its `robots.txt` | 2026-12-22 |
| `www.bluemts.com.au` | Stralia Web | open | [silent on automated reading](https://www.bluemts.com.au/disclaimer/) | allowed | — | 2026-10-02 |
| `www.bmcc.nsw.gov.au` | Blue Mountains City Council | 403 | not read | refused | `robots.txt` itself answers 403 or a challenge | 2026-12-22 |
| `www.bmkg.go.id` | the meteorological agency of Indonesia | some paths closed (`/api`), a list of robots refused, ours not among them | "Dilarang menggunakan program, skrip, agen pengumpul data, atau 'robot'" for taking data from the site's pages; programs may use the open-data page only | refused | the terms forbid programs outside the open-data page | 2026-12-24 |
| `www.bo.berlin` | Botanischer Garten Berlin, Freie Universität Berlin | system paths closed | [silent on automated reading](https://www.bgbm.org/en/imprint) | allowed | closed paths not read; `www.bgbm.org` is the same publisher with the same rules | 2026-12-22 |
| `www.boatcompany.co.za` | Simon's Town Boat Company | open | read: no ban on programs | allowed | terms | 2026-12-23 |
| `www.boell.de` | Heinrich-Böll-Stiftung | service paths closed | none found (404) | allowed | closed paths not read | 2027-01-02 |
| `bogazici-api.olimpiyat.org.tr` | Turkish Olympic Committee | open | none linked | allowed | nothing bars reading | 2026-12-23 |
| `bogazici.olimpiyat.org.tr` | Turkish Olympic Committee | open | none linked | allowed | nothing bars reading | 2026-12-23 |
| `bohemia.cu` | Bohemia, magazine | none (the address opens the home page) | none linked from the home page | allowed | — | 2026-12-24 |
| `bolshoi.ru` | Bolshoi Theatre | no answer | not read | refused | unreachable: timed out | 2026-12-23 |
| `bondimarkets.com.au` | Bondi Markets | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.bonditomanly.com` | Bondi to Manly Walk Supporters | closed to `ClaudeBot` and `anthropic-ai`, open to others | [bars reproduction, silent on automated reading](https://www.bonditomanly.com/disclaimer) | allowed | the robots refused are those of training | 2026-12-22 |
| `bonzabiketours.com` | Bonza Bike Tours | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `booking.com` | Booking.com | read | not read | not read | no page of it was needed | 2026-12-24 |
| `www.bopac.gov.cn` | Beijing Olympic Park administration | no answer | not read | refused | its robots file could not be read | 2026-12-24 |
| `www.bopiliao.taipei` | Bopiliao Historic Block, Department of Cultural Affairs, Taipei City Government | none (404) | none linked on the home page | allowed | nothing refuses; facts only | 2027-01-02 |
| `www.bordaloii.com` | Bordalo II | open | [terms](https://www.bordaloii.com/terms-and-conditions), silent on programs | allowed | facts only | 2026-12-24 |
| `borkena.com` | Borkena | `/wp-admin/` closed | not read | not read | terms still owed; no page read | 2026-12-23 |
| `www.borodino.ru` | Borodino museum-reserve | answers every request with a script that sets a cookie | not reachable | refused | a wall for programs, not passed | 2026-12-23 |
| `boschendal.com` | Boschendal | open | read: silent on programs | allowed | terms | 2026-12-23 |
| `boschendalwines.com` | Boschendal Wines | open | read: silent on programs | allowed | terms | 2026-12-23 |
| `www.bosshunting.com.au` | Boss Hunting | read | bar automated reading | refused | its terms | 2026-12-22 |
| `www.bot.or.th` | Bank of Thailand | some paths closed | none found | allowed | facts only | 2026-12-24 |
| `www.botanicgardens.org.au` | Botanic Gardens of Sydney (New South Wales government) | the system's own paths closed | [CC BY 4.0 unless a page says otherwise](https://www.botanicgardens.org.au/copyright-and-disclaimer) | allowed | closed paths not read | 2026-12-22 |
| `botanicpark.seoul.go.kr` | Seoul Botanic Park | closes Google's bots only | KOGL type 4 on its notices | allowed | - | 2026-12-24 |
| `botany.am` | Institute of Botany, Yerevan | some paths closed | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `boundlessethiopia.com` | Boundless Ethiopia Tours | search paths closed; the rest open | silent on automated reading | allowed | — | 2026-12-23 |
| `bozecialo.net` | Corpus Christi parish | only `/wp-admin/` closed | [privacy page](https://bozecialo.net/polityka-prywatnosci/), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `www.bp.com` | bp | refused (403) | refused (403) | refused | no page read | 2027-01-02 |
| `www.bradtguides.com` | Bradt Travel Guides | open | [bar automated access, bar mining](https://www.bradtguides.com/terms-conditions/) | refused | terms bar robots, automated access or mining, with no leave for an AI agent | 2026-10-02 |
| `www.brandbuffet.in.th` | Brand Buffet | empty | a privacy policy, silent on programs | allowed | facts only | 2026-12-24 |
| `brandy.am` | Yerevan Ararat Brandy-Wine-Vodka Factory (Noy) | none | terms: silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.brassbell.co.za` | Brass Bell | open | none found | allowed | no terms found | 2026-12-23 |
| `www.brassmonkey.com.au` | The Brass Monkey | some paths closed; content signals `search=yes, ai-input=yes, ai-train=yes` | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.breakingtravelnews.com` | Breaking Travel News | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`; agents that gather for training closed | none found at the usual addresses | allowed | a refusal of training refuses no reading; facts only | 2027-01-02 |
| `www.breweryhistory.com` | Brewery History Society | only `/wiki/` closed | none linked; the journal is under copyright | allowed | facts only | 2026-12-23 |
| `www.bridgeclimb.com` | BridgeClimb Sydney | open | not read | refused | the site answers 403 | 2026-12-22 |
| `www.bridgemuseum.com.au` | BridgeClimb Sydney | open | [terms of tickets and visits, silent on automated reading](https://www.bridgemuseum.com.au/terms-conditions) | allowed | — | 2026-12-22 |
| `www.bridgeweb.com` | Bridge Design & Engineering | some paths closed | silent on automated reading | allowed | facts only | 2026-12-23 |
| `www.brilliant-ethiopia.com` | Brilliant Ethiopia | some paths closed | silent on automated reading; extracts for personal use | allowed | facts only | 2026-12-23 |
| `www.britannica.com` | Encyclopædia Britannica, Inc. | some paths closed | [not read](https://www.britannica.com/legal) | allowed | the terms page answered 403 and could not be read; judged on `robots.txt`, which closes only `/search` and `/cdn-cgi/` | 2026-10-25 |
| `www.britishmuseum.org` | The British Museum | `ClaudeBot`, `anthropic-ai`, `Claude-Web` under `Disallow: /`; `Content-Signal: search=yes,ai-train=no`; `Crawl-delay: 20` for `*` | not read | refused | the home page answers 403 to the fetch tool; the file refuses only training (#2012) | 2026-10-25 |
| `britomart.org` | Cooper and Company | open | terms and privacy silent on programs | allowed | nothing refuses | 2026-12-23 |
| `www.britzergarten.de` | Grün Berlin GmbH | open to `*` | [silent on automated reading](https://www.britzergarten.de/impressum/) | allowed | nothing bars reading | 2026-12-22 |
| `www.broadsheet.com.au` | Broadsheet Media Pty Ltd | `anthropic-ai`, `Claude-Web`, `ClaudeBot` under `Disallow: /`, a refusal of training | [bar automated access, bar mining, bar AI use](https://www.broadsheet.com.au/national/info/terms-of-use) | refused | terms bar automated access, mining and use by AI | 2026-10-25 |
| `www.broadwayworld.com` | BroadwayWorld | open to search engines and AI by its own words, some paths closed | none at the usual addresses; the privacy page is silent | allowed | facts only; one page read | 2026-12-24 |
| `www.broehan-museum.de` | Bröhan-Museum | `/wp-admin/` closed | [silent on automated reading](https://www.broehan-museum.de/impressum/); copies for private use only | allowed | closed path not read; facts are taken, no text or picture | 2026-12-22 |
| `brownsugarbangkok.com` | Brown Sugar | 522 | not read | not read | the server is down | 2026-12-24 |
| `www.bruecke-museum.de` | Brücke-Museum | open to `*` | [silent on automated reading](https://www.bruecke-museum.de/de/20/impressum) | allowed | nothing bars reading | 2026-12-22 |
| `www.bta.bg` | Bulgarian News Agency | answers 403 | not read | refused | answers 403 | 2026-12-22 |
| `btdo.gov.taipei` | Beitou District Office, Taipei City | none (404) | the city's open data declaration, as `www.gov.taipei` | allowed | nothing refuses | 2027-01-02 |
| `www.buala.org` | BUALA, a magazine on African cultures | service paths closed; ten seconds between requests | none found | allowed | wait ten seconds between requests | 2026-12-24 |
| `buffalodiningclub.com.au` | the business of that name | no answer | not read | not read | the address does not answer | 2026-12-22 |
| `buitenverwachting.com` | Buitenverwachting | open | none linked | allowed | robots.txt | 2026-12-23 |
| `www.bulgakovmuseum.ru` | Mikhail Bulgakov Museum | open | silent on programs | allowed | — | 2026-12-23 |
| `www.bundesregierung.de` | Press and Information Office of the Federal Government | open to `*` | [silent on automated reading](https://www.bundesregierung.de/breg-en/legal-notice) | allowed | nothing bars reading; used in no file | 2026-12-22 |
| `www.bundestag.de` | Deutscher Bundestag | system paths closed | [silent on automated reading](https://www.bundestag.de/services/impressum) | allowed | closed paths not read | 2026-12-22 |
| `www.bungy.co.nz` | AJ Hackett Bungy New Zealand | open to `*`, some paths closed | the legal page is silent on programs | allowed | nothing refuses | 2026-12-23 |
| `bunker42.com` | Bunker-42 | some paths closed | silent on programs | allowed | — | 2026-12-23 |
| `www.bunpaku.or.jp` | The Museum of Kyoto (Kyoto Culture Foundation) | some paths closed (`/wp-admin/`) | no terms page linked from the home page | allowed | closed paths not read; only the home page read | 2026-12-21 |
| `burganov.ru` | Burganov House | some paths closed | silent on programs | allowed | — | 2026-12-23 |
| `burkina24.com` | Burkina 24, a news site of Burkina Faso | some paths closed | [bar reproduction](https://www.burkina24.com/mentions-legales/): "La reproduction de tout ou partie de ce site sur un support quel qu'il soit, est formellement interdite"; silent on automated reading | allowed | a bar on copying is no bar on reading | 2026-12-22 |
| `burkinafaso2007.canalblog.com` | a traveller's blog of 2007 on Canalblog | search and contact paths closed | [silent on automated reading](https://www.canalblog.com/terms-of-use) | allowed | — | 2026-12-22 |
| `www.burkinatourism.com` | Office national du tourisme burkinabè (ONTB) | some paths closed; `Crawl-delay: 1` | no terms page linked | allowed | a page a second at the most (its `Crawl-delay`) | 2026-12-22 |
| `buro-os.com` | Buro Ole Scheeren | open | privacy policy only | allowed | nothing read beyond it | 2026-12-24 |
| `www.burwood.nsw.gov.au` | Burwood Council | some paths closed | [silent on automated reading](https://www.burwood.nsw.gov.au/Disclaimer-Copyright) | allowed | closed paths not read | 2026-12-22 |
| `busaramusic.org` | Busara Promotions, which holds Sauti za Busara | a few technical paths closed | none found at the usual addresses | allowed | closed paths not read; facts only | 2027-01-02 |
| `bushandbeach.co.nz` | Bush and Beach | open | booking terms, silent on automated reading | allowed | nothing refuses | 2026-12-23 |
| `bushop.com` | Bolivia Hop and Peru Hop, a bus firm | its text addresses programs with instructions | none found | refused | the site plants instructions for assistants | 2026-12-24 |
| `bushwalk.com` | Bushwalk.com | forum paths closed; `Content-signal: search=yes,ai-train=no` | no terms linked | allowed | only training is barred | 2026-12-22 |
| `www.business-standard.com` | Business Standard, newspaper | answers 403 | not read | refused | turns programs away | 2026-12-23 |
| `www.businessdailyafrica.com` | Business Daily (Nation Media Group), which also carries the Swahili pages of Mwananchi | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`; training agents closed | none found at the usual addresses | allowed | a refusal of training refuses no reading; facts only | 2027-01-02 |
| `www.businessinsider.com` | Business Insider | `anthropic-ai`, `ClaudeBot` under `Disallow: /`, a refusal of training | not read | refused | the fetch tool declines the host, so no page of it can be read | 2026-10-25 |
| `businesstech.co.za` | BusinessTech | 403 | none found | refused | robots.txt itself answers 403 | 2026-12-23 |
| `www.businesstoday.in` | Business Today | open | bar "any automated systems or means to access, acquire, copy or monitor any part of the Service" | refused | the terms | 2026-12-23 |
| `www.businesstraveller.com` | Business Traveller | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `busquedas.elperuano.pe` | Editora Perú (El Peruano, the official gazette) | open | no terms page linked | allowed | — | 2026-12-21 |
| `www.butterflycreek.co.nz` | Butterfly Creek | open | no terms page (404); terms of promotions are silent | allowed | nothing refuses | 2026-12-24 |
| `www.buzzfeed.com` | BuzzFeed | `anthropic-ai`, `ClaudeBot`, `Claude-Web` under `Disallow: /`; `*` closes some paths | [not read](https://www.buzzfeed.com/about/useragreement): the link redirects to buzzfeed.de's privacy page | allowed | a refusal of training refuses no reading (#2012); judged on `robots.txt`; closed paths not read | 2026-10-25 |
| `www.bvg.de` | Berliner Verkehrsbetriebe | query paths and the account closed | [silent on automated reading](https://www.bvg.de/en/imprint) | allowed | closed paths not read | 2026-12-22 |
| `www.bvn.com.au` | BVN, architects | none (404) | [policies, silent on automated reading](https://www.bvn.com.au/policies) | allowed | — | 2026-12-22 |
| `www.byodoin.or.jp` | Byōdō-in | none (`/robots.txt` 404) | not read | allowed | robots only; no page read | 2026-12-21 |
| `ca.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open; a few pages, one at a time; closed paths not read | 2026-10-26 |
| `cabistanbul.com` | Cabistanbul, guided tours | open | none linked, only a privacy page | allowed | nothing bars reading | 2026-12-23 |
| `cablebay.nz` | Cable Bay Vineyards | shop paths closed | silent on automated reading | allowed | closed paths not read | 2026-12-23 |
| `www.cablecar.co.kr` | Namsan Cable Car | not read | not read | refused | its certificate fails | 2026-12-24 |
| `cabriere.co.za` | Haute Cabrière | signals search=yes, ai-train=no, use=reference; closes training crawlers | only shop terms and a privacy page | allowed | robots.txt; facts only | 2026-12-23 |
| `www.cac.gov.cn` | Office of the Central Cyberspace Affairs Commission (PRC) | some paths closed | no terms page linked (footer copyright line only) | allowed | closed paths not read | 2026-10-26 |
| `cadenaser.com` | Cadena SER | closes Claude's readers | not read | refused | `robots.txt` | 2026-12-24 |
| `cafe-pushkin.ru` | Café Pushkin, Moscow | `/en/`, `/fr/`, `/pdf/`, `/product-category/` closed | a privacy policy only | allowed | closed paths not read | 2026-12-23 |
| `www.cafeamneuensee.de` | Café am Neuen See | system paths closed; named AI bots listed, ClaudeBot among them | [silent on automated reading](https://www.cafeamneuensee.de/impressum) | allowed | our client is none of the named bots; closed paths not read | 2026-12-22 |
| `www.cafebatujimbar.com` | Café Batu Jimbar | names a sitemap, no rule | none seen | allowed | the home page read | 2026-12-22 |
| `www.cafesmorgas.com` | Café Smörgås | unreachable (no answer) | not read | refused | unreachable; to be read again | 2026-12-22 |
| `cafesydney.com` | Cafe Sydney | open | [silent on automated reading; copying needs leave](https://cafesydney.com/terms-conditions/) | allowed | — | 2026-12-22 |
| `cagalogluhamami.com.tr` | Cağaloğlu Hamam | some paths closed; names `Claude-User`, open to it but for those | none linked, only a privacy page | allowed | closed paths not read | 2026-12-23 |
| `caijing.chinadaily.com.cn` | China Daily, business | none (404) | those of `www.chinadaily.com.cn`: bar reprinting, silent on automated reading | allowed | facts only | 2027-01-02 |
| `cairo.gov.eg` | Cairo Governorate | not answered | not read | refused | the host could not be reached | 2026-12-22 |
| `www.cairo24.com` | Cairo 24, Egyptian newspaper | answers 403 | not read | refused | no page read | 2026-12-22 |
| `www.cairo360.com` | Cairo 360 (Media Republic) | open | [bar automation faster than a person's reading](https://www.cairo360.com/terms-of-services/) | allowed | paced, a few pages | 2026-12-22 |
| `cairojazzclub.com` | Cairo Jazz Club | none | no terms page linked | allowed | drawn by scripts, almost no text | 2026-12-22 |
| `www.cairoopera.org` | Cairo Opera House | only `PetalBot` closed | no terms page linked | allowed | home page only | 2026-12-22 |
| `cairoscene.com` | Cairo Scene, magazine | answers with a betting page that is not the magazine's | not read | refused | the site looks hijacked; no page read | 2026-12-22 |
| `www.cairotower.net` | a parked address | — | — | refused | no longer the Cairo Tower's | 2026-12-22 |
| `www.calmsleyhill.com.au` | Calmsley Hill City Farm | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `calypsocabaret.com` | Calypso Cabaret | WordPress admin closed | none found | allowed | facts only | 2026-12-24 |
| `camd.org.au` | Council of Australasian Museum Directors | open | none (404) | allowed | nothing refuses; it reprints the press | 2026-12-23 |
| `www.camdenhistory.org.au` | Camden Historical Society | none (404) | [personal, non-commercial use, silent on automated reading](https://www.camdenhistory.org.au/chcopyright.html) | allowed | — | 2026-12-22 |
| `www.camdenmuseum.org.au` | Camden Historical Society | not reached | not read | refused | no answer; `www.camdenhistory.org.au` is the society's own site | 2026-12-22 |
| `www.caminandoelmundoblog.com` | Caminando el Mundo, a travel blog | query addresses closed | read: no commercial copying | allowed | nothing refuses | 2026-12-24 |
| `www.campbelltownartscentre.com.au` | Campbelltown City Council | some paths closed | no terms found | allowed | `c-a-c.com.au` leads here | 2026-12-22 |
| `www.canada.ca` | Government of Canada | some paths closed | [non-commercial reproduction allowed with the source named](https://www.canada.ca/en/transparency/terms.html) | allowed | read for the terms alone | 2026-12-24 |
| `canalrivertrust.org.uk` | Canal & River Trust | some paths closed | [bar automated access](https://canalrivertrust.org.uk/terms-and-conditions) | refused | terms bar robots, automated access or mining, with no leave for an AI agent: clause 5.1.12 forbids using "any manual or automatic device in any way to gather the Site content", with leave only for public search engines | 2026-10-24 |
| `canari.org` | Caribbean Natural Resources Institute | open, `Crawl-delay: 20` | none found (404) | allowed | nothing bars reading; facts only | 2027-01-02 |
| `canyonz.co.nz` | CanyoNZ | some paths closed | booking terms, silent on automated reading | allowed | nothing of it is cited | 2026-12-23 |
| `capeargus.co.za` | Cape Argus | Disallow: / for all | none found | refused | robots.txt; the same articles stand on iol.co.za | 2026-12-23 |
| `www.capenature.co.za` | CapeNature | open | privacy and legal page read: no ban on programs | allowed | terms | 2026-12-23 |
| `capepoint.co.za` | Cape Point | open | none found | allowed | robots.txt | 2026-12-23 |
| `capetocuba.com` | Cape to Cuba | open | none found | allowed | no terms found; no hours on the page | 2026-12-23 |
| `www.capetown.gov.za` | City of Cape Town | open | [Terms](https://www.capetown.gov.za/general/terms-of-use/) | allowed | terms read: no ban on programs | 2026-12-23 |
| `www.capetown.travel` | Cape Town Tourism | `*` closes `/wp-admin/`, `/search/` and `*/?_rt*`; `Content-Signal: search=yes, ai-train=no, ai-input=yes`; no Anthropic agent named; the same file to an ordinary client | not read: every page answers 403 | refused | every page answers 403 or a challenge to the fetch tool (`cf-mitigated: challenge` on the home page), so no page of it can be read; the file itself refuses only training and signals `ai-input=yes` (#2012) | 2026-11-01 |
| `www.capetowncycletour.com`, `capetowncycletour.com` | Cape Town Cycle Tour Trust | empty | [race terms](https://www.capetowncycletour.com/) as a PDF in the footer | allowed | read: no ban on programs | 2026-12-23 |
| `capetowner.co.za` | CapeTowner | Claude-User allowed | none found | allowed | robots.txt | 2026-12-23 |
| `www.capetownetc.com` | Highbury Media Proprietary Limited (Cape Town Etc) | some paths closed (WordPress admin, cache, comments, trackbacks) | [bar copying](https://www.capetownetc.com/terms-conditions/): § 9.2.5 "You may not reproduce, publish, perform, broadcast, make an adaptation of or sell any copy of any content … without our consent"; § 9.2.4 allows retrieving and citing for non-commercial purposes; silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading | 2026-11-03 |
| `www.capetowngreenmap.co.za` | Cape Town Green Map | none (the home page answers for it) | [Terms](https://www.capetowngreenmap.co.za/terms-conditions) | allowed | terms read: no ban on programs; its icons are not free to reuse | 2026-12-23 |
| `capetownjazzfest.com` | espAfrika | closes search, /*?page, /api, /media, /test | [Terms](https://capetownjazzfest.com/terms-and-conditions) | allowed | terms read: no ban on programs | 2026-12-23 |
| `www.capetownmagazine.com` | Cape Town Magazine | open | none found | allowed | robots.txt | 2026-12-23 |
| `www.capetownwithkids.com` | Cape Town with Kids | open | [bar attempts to scrape](https://www.capetownwithkids.com/terms-and-conditions/) | refused | terms, read after one page; nothing of it is used | 2026-12-23 |
| `www.capewestcoast.org` | Cape West Coast tourism | closes `ClaudeBot`, `anthropic-ai` and `Claude-Web`; signals search yes, ai-train no | none linked | allowed | the fetcher for a person is not closed; home page only, nothing used | 2026-12-23 |
| `capewinelands.gov.za` | Cape Winelands District Municipality | open | none linked | allowed | robots.txt | 2026-12-23 |
| `capewinelandsmuseums.co.za` | Cape Winelands museums | open | none linked | allowed | robots.txt | 2026-12-23 |
| `www.capitalethiopia.com` | Capital | `/wp-admin/` closed | no terms page linked | allowed | the same site as `capitalethiopia.com` | 2026-12-23 |
| `capitalethiopia.com` | Capital | `/wp-admin/` closed | no terms page linked | allowed | — | 2026-12-23 |
| `capitalmuseum.org.cn` | Capital Museum | none (404) | [bar reproducing and commercial use, silent on automated reading](https://capitalmuseum.org.cn/article/3740540a63354fd38a53d677ea1da2d7) | allowed | facts only | 2026-12-24 |
| `www.capitoltheatre.com.au` | Capitol Theatre, Foundation Theatres | open | bar public and commercial reuse, not reading | allowed | nothing bars a reader | 2026-12-22 |
| `www.captaincook.com.au` | Captain Cook Cruises | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `caravanistan.com` | Alma Media BV, Belgium (Caravanistan) | unavailable | [allow](https://caravanistan.com/terms-conditions/) | allowed | `robots.txt` redirects in a loop, which is an unavailable file (RFC 9309 § 2.3.1.2) and allows; terms allow, content CC BY-SA | 2026-10-02 |
| `www.caribbean-beat.com` | MEP Publishers | `*` open but for pictures; `anthropic-ai` and `Claude-Web` closed, a refusal of training | [bar copying and use for AI training](https://www.caribbean-beat.com/terms) | allowed | a refusal of training refuses no reading; facts only | 2027-01-02 |
| `caribbeanhistoryarchives.blogspot.com` | Gerard A. Besson, Caribbean History Archives | `/search` closed | none linked | allowed | closed paths not read | 2027-01-02 |
| `www.caribbeannationalweekly.com` | Caribbean National Weekly | system paths closed | none found (404) | allowed | facts only | 2027-01-02 |
| `www.caribbeanpot.com` | Caribbean Pot, a cook's own site | system paths closed, `Crawl-delay: 10` | none found (404); privacy policy silent on automated reading | allowed | facts only | 2027-01-02 |
| `caribbrewery.com` | Carib Brewery Limited | `/wp-admin/` closed | none found (404); privacy policy silent on automated reading | allowed | facts only | 2027-01-02 |
| `carolsinthedomain.com` | Carols in the Domain | see the reason | bar automated means | refused | its terms | 2026-12-22 |
| `carriageworks.com.au` | Carriageworks | open; content signals `search=yes,ai-train=no,use=reference` | none on reading | allowed | our reading is no training | 2026-12-22 |
| `www.carris.pt` | Carris, the city's transport company | none (404) | [bar copying](https://www.carris.pt/a-carris/termos-e-condicoes/), silent on reading | allowed | facts only | 2026-12-24 |
| `carta.menu` | Carta.menu (restaurant menus) | some paths closed | [silent on automated reading](https://carta.menu/info/743909/terminos-y-condiciones) | allowed | closed paths (search, profiles, dishes and others) not read | 2026-12-21 |
| `cartamz.com` | Carta de Moçambique, a newspaper | nothing closed | all rights reserved and no terms | allowed | nothing refuses | 2026-12-24 |
| `cartes.gouv.fr` | IGN (`geoservices.ign.fr` redirects here) | some paths closed | not read | allowed | judged on `robots.txt` alone; nothing read | 2026-12-23 |
| `casadashistoriaspaularego.com` | Casa das Histórias Paula Rego | timed out | not read | not used | no answer | 2026-12-24 |
| `casadecampoliving.com` | Casa de Campo Living | open | none found | allowed | facts only | 2026-12-24 |
| `casadelacultura.gob.ec` | Casa de la Cultura Ecuatoriana | the same Cloudflare file | no terms page found | allowed | moved to `web.casadelacultura.gob.ec`, which serves the same file | 2027-01-02 |
| `casadelcamba.com` | La Casa del Camba, a restaurant | answers 429, "Site Unavailable" | not read | not read | the site could not be reached | 2026-12-27 |
| `casadoalentejo.pt` | Casa do Alentejo | WordPress admin closed | none found; the statutes only | allowed | closed paths not read | 2026-12-24 |
| `www.casagangotena.com` | Casa Gangotena, hotel in Quito | feeds, searches and some word patterns closed | [of booking only](https://www.casagangotena.com/terms-conditions/) | allowed | closed paths not read | 2027-01-02 |
| `www.casaluisbarragan.org` | Fundación de Arquitectura Tapatía Luis Barragán | none (404) | none found | allowed | | 2026-12-23 |
| `casamacario.com` | Casa Macário | refuses the request (403) | not read | refused | the server | 2026-12-24 |
| `www.cascais-portugal.com` | Philip Giddings, one guide on four sites | `/ix/` and `/ebook/` closed | disclaimer and privacy only; the author complains of AI that repeats him without naming him | allowed | facts only, the page named each time | 2026-12-24 |
| `www.cascais.pt` | Câmara Municipal de Cascais | none (404) | [terms](https://www.cascais.pt/termos-e-condicoes) forbid automatic extraction | refused | the terms | 2026-12-24 |
| `casino-estoril.pt` | Casino Estoril (Estoril Sol III) | open | privacy only | allowed | open to agents | 2026-12-24 |
| `www.casino-lisboa.pt` | Casino Lisboa (Estoril Sol) | open | [access conditions](https://www.casino-lisboa.pt/pt/condicoes-de-acesso), silent on programs | allowed | facts only | 2026-12-24 |
| `castelodesaojorge.pt` | Castelo de São Jorge (EGEAC) | two WordPress paths closed | none of its own; EGEAC's privacy policy | allowed | closed paths not read | 2026-12-24 |
| `castleofgoodhope.co.za` | Castle Control Board | open | none linked | allowed | robots.txt | 2026-12-23 |
| `www.catalinabay.co.nz` | Catalina Bay | some paths closed (Squarespace list, the same to all agents) | no terms page read | allowed | closed paths not read | 2026-12-23 |
| `catedraldequito.org` | nobody: the registration has lapsed | none (404) | none | refused | in January 2027 the address shows the registrar's notice that the domain has expired; visitquito.ec still names it | 2027-01-02 |
| `www.cathaypacific.com` | Cathay Pacific | no answer | not read | refused | no answer | 2026-12-23 |
| `cathedralofredemption.org` | Cathedral Church of the Redemption | no answer | not read | refused | the name does not resolve | 2026-12-23 |
| `caz.iksv.org` | İKSV | open | none linked | allowed | nothing bars reading | 2026-12-23 |
| `www.ccb.pt` | Centro Cultural de Belém | `/tag`, `/categoria_espaco`, `/temas`, `/idades`, `/tipos`, `/visitavirtual/` closed | [privacy policy](https://www.ccb.pt/politica-de-privacidade) only | allowed | closed paths not read | 2026-12-24 |
| `www.ccbagroup.com` | Coca-Cola Beverages Africa | open | personal, non-commercial use only | refused | the terms | 2026-12-23 |
| `www.ccdr-lvt.pt` | CCDR Lisboa e Vale do Tejo | one WordPress path closed | [privacy policy](https://www.ccdr-lvt.pt/politica-de-privacidade) only | allowed | one decree read | 2026-12-24 |
| `cck-ship.ru` | once the Capital Shipping Company | another's site now | not read | not used | the address has passed to a stranger | 2026-12-23 |
| `www.cdf.gov.eg` | Cultural Development Fund, Egypt's Ministry of Culture | asset and admin paths closed; `Crawl-delay: 10` | no terms page linked | allowed | the state's cultural centres; pages undated, some of them old | 2026-12-22 |
| `www.cdfg.com.cn` | China Duty Free Group | answers 401 in its body | its legal notice opens by a script only | refused | robots.txt not served to us | 2027-01-02 |
| `cdm-moscow.ru` | Central Children's Store on Lubyanka | none (404), which allows | `/rules/` read: rules of the house, none on programs | allowed | — | 2026-12-23 |
| `cdmxsecreta.com`, `feverup.com` | Fever | not the ground | bar robots and scrapers | refused | no page used | 2026-12-23 |
| `cdn.com.do` | CDN, Santo Domingo | system paths and search closed | none found | allowed | facts only | 2026-12-24 |
| `www.cea.or.th` | Creative Economy Agency | none (404) | privacy policy only | allowed | facts only; the two pages asked for answered 404 | 2026-12-24 |
| `www.cemberlitashamami.com` | Çemberlitaş Hamam | open, and names `Claude-User` as allowed | none linked, only a privacy page | allowed | nothing bars reading | 2026-12-23 |
| `www.central.co.th` | Central Department Store | - | bar copying | refused | terms | 2026-12-24 |
| `www.centralcoast.nsw.gov.au` | Central Coast Council | a web page, no rules | not read | refused | the site refuses programs (403) | 2026-12-22 |
| `www.centralembassy.com` | Central Embassy | WordPress admin closed | privacy only | allowed | facts only | 2026-12-24 |
| `www.centralworld.co.th` | Central Pattana | open | [Central Pattana's](https://www.centralpattana.co.th/): extracts for non-commercial use, silent on programs | allowed | facts only | 2026-12-24 |
| `www.centrepompidou-hanwha.kr` | Centre Pompidou Hanwha | read | bar copying without leave | allowed | facts only. Slip: its home page was opened before its terms | 2026-12-24 |
| `www.centrepompidou.fr` | Centre Pompidou | read | read | allowed | one page used | 2026-12-24 |
| `centroculturalq.quito.gob.ec` | Centros culturales, Municipio de Quito | times out | not read | refused | its robots file cannot be reached | 2027-01-02 |
| `centrosantafe.com.mx` | Centro Santa Fe | open | none found | allowed | answered 429 to a second page: the home page only | 2026-12-23 |
| `centrumjudaicum.de` | Stiftung Neue Synagoge Berlin – Centrum Judaicum | open to `*` | [silent on automated reading](https://centrumjudaicum.de/en/impressum/) | allowed | nothing bars reading | 2026-12-22 |
| `www.ceramics.ntpc.gov.tw` | New Taipei City Yingge Ceramics Museum | open | none linked on the home page; `/privacy` did not answer | allowed | nothing refuses; facts only | 2027-01-02 |
| `ceritakawan.goodnewsfromindonesia.id` | Good News From Indonesia (its readers' column, "Cerita Kawan") | `anthropic-ai` and `ClaudeBot` under `Disallow: /` with other AI crawlers, a refusal of training; `*` keeps articles open with `Content-Signal: ai-train=no, search=yes, ai-input=yes`; the same file through the fetch tool | [bar commercial use and republishing](https://www.goodnewsfromindonesia.id/page/terms): "Situs ini dan seluruh isi di dalamnya hanya boleh digunakan untuk keperluan pribadi, bukan untuk keperluan komersil", republishing needs written leave; silent on robots, scraping, mining and AI | allowed | a refusal of training refuses no reading, and the signal allows a model's input; a bar on republishing is no bar on reading; names only recorded; it and `www.goodnewsfromindonesia.id` are one publisher and count once | 2026-12-17 |
| `www.cervejariaramiro.com` | Cervejaria Ramiro | open; `Content-Signal: search=yes, ai-input=yes, ai-train=yes` | [bookings only](https://www.cervejariaramiro.com/termos-condicoes-reservas) | allowed | it says yes to use as input | 2026-12-24 |
| `www.cervejariatrindade.pt` | Cervejaria Trindade (Portugália Restauração) | open | privacy policy only | allowed | — | 2026-12-24 |
| `www.cgtn.com` | CGTN | read | bar robots | refused | its terms | 2026-12-24 |
| `chaguaramas.com` | Chaguaramas Development Authority | closes `/404` only | [bar copying, silent on automated reading](https://chaguaramas.com/terms-and-conditions) | allowed | facts only | 2027-01-02 |
| `chalbanjare.com` | Chal Banjare, travel agency | some paths closed, `/blog` open | [silent on automated reading; about bookings only](https://chalbanjare.com/terms) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `chamaeleonberlin.com` | Chamäleon Berlin | `/wp-admin/` and one other path closed | [silent on automated reading](https://chamaeleonberlin.com/en/imprint/) | allowed | closed paths not read | 2026-12-22 |
| `chanceht.org` | Chance Heritage Trust | search closed | none found | allowed | no terms found | 2026-12-23 |
| `chandkitarikh.in` | Chand ki Tarikh, Islamic dates of India | open; a comment welcomes all crawlers | [bar copying and publishing](https://chandkitarikh.in/terms-and-conditions/), silent on robots | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.changandaxiyuan.com` | Chang'an Grand Theatre | no such host | not read | refused | the name does not resolve | 2026-12-24 |
| `www.chaophrayaexpressboat.com` | Chao Phraya Express Boat Co. | open; its content signal allows search, AI input and training | none linked | allowed | facts only | 2026-12-24 |
| `chaophrayatouristboat.com` | Chao Phraya Tourist Boat Co. | only a comment on content signals | none found | allowed | the page holds almost no text; not cited | 2026-12-24 |
| `www.chapmanspeakdrive.co.za` | Entilini Concession | open | [Terms](https://www.chapmanspeakdrive.co.za/disclaimer.html) | allowed | terms read: no ban on programs; the state of the road is shown to programs as a hidden, false "Closed", so it is not read | 2026-12-23 |
| `www.chapultepec.org.mx` | Fideicomiso Pro Bosque de Chapultepec | open | silent on automated reading | allowed | | 2026-12-23 |
| `charlies-travels.com` | Charlie's Travels, a tour firm | feeds closed | privacy page read; silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.chatthai.com.au` | Chat Thai | empty or absent | none linked from the pages read | allowed | — | 2026-12-22 |
| `chatthai.com.au` | Chat Thai | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.chatuchakmarket.org` | Chatuchak Market guide | open | a privacy policy, silent on programs | allowed | facts only | 2026-12-24 |
| `chekhov-melikhovo.com` | an older address of the Melikhovo museum | open | none | refused | its home page answers with no body | 2026-12-23 |
| `chekhovmuseum.com` | Melikhovo Chekhov Museum-Reserve | some paths closed | rules of a visit and personal data only, silent on automated reading | allowed | closed paths not read; the page of opening hours is drawn by script and gives no hours | 2026-12-23 |
| `www.chelsea.co.nz` | New Zealand Sugar Company | open | terms forbid "any automated scripting tools or software" | refused | terms; nothing else asked | 2026-12-24 |
| `www.chhattarpurmandir.org` | trust of the Chhatarpur Temple | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `chicha.com.pe` | Chicha por Gastón Acurio | some paths closed | no terms page linked | allowed | only `/wp-admin/` is closed | 2026-12-21 |
| `www.chih-nan-temple.org` | Zhinan Temple, Taipei (指南宮) | closed to every agent it does not name | not read | refused | its robots.txt | 2027-01-02 |
| `www.chilango.com` | Capital Digital, S.A.P.I. de C.V. (Chilango) | open | [bar automated access, bar mining, bar AI use](https://www.chilango.com/terminos-condiciones-uso-del-sitio-web-www-chilango-com/) | refused | terms bar use by or for AI | 2026-10-02 |
| `childrensbooktrust.com` | Children's Book Trust, the dolls museum | none (404) | not read | not read | only named as a website | 2026-12-23 |
| `chimera.com.pl` | Chimera restaurant | admin and technical paths closed | [privacy page](https://chimera.com.pl/polityka-prywatnosci), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `www.china-rail.org.cn` | China Railway Museum | no answer | not read | refused | its robots file could not be read | 2026-12-24 |
| `www.china.org.cn` | China Internet Information Center | not read | not read | refused | its certificate is of another host | 2026-12-24 |
| `www.chinabeijingprivatetour.com` | a travel agency | `/webmaster/` closed | silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.chinadaily.com.cn` | China Daily | none (404) | [bar reprinting, silent on automated reading](https://www.chinadaily.com.cn/e/static_e/about) | allowed | facts only | 2026-12-24 |
| `www.chinadiscovery.com` | China Discovery | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | none at the usual addresses (404) | allowed | a refusal of training refuses no reading; facts only | 2027-01-02 |
| `chinadoll.com.au` | China Doll | open | none linked from the pages read | allowed | — | 2026-12-22 |
| `www.chinahighlights.com` | Highlights Travel Co., Ltd. | some paths closed | [silent on automated reading](https://www.chinahighlights.com/aboutus/terms.htm) | allowed | closed paths not read | 2026-10-02 |
| `www.chinanews.com.cn` | China News Service (中新网) | open (`Allow: /`, some paths closed) | bar copying (page footer): "未经授权禁止转载、摘编、复制及建立镜像"; silent on robots, mining and AI | allowed | a bar on reprinting is no bar on reading; closed paths not read | 2026-10-26 |
| `chinasurvivalkit.com` | China Survival Kit | open, some paths closed (`/guide`) | not read | not read | no page read | 2026-12-24 |
| `www.chinaxiantour.com` | Xian Joy Travel Service Co. Ltd. (China Xian Tour) | some paths closed | no terms page linked (cancellation policy only) | allowed | — | 2026-10-24 |
| `chinmaye.com` | a traveller's blog | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.chittaranjanpark.com` | portal of Chittaranjan Park | open, AI agents named and allowed | bar scraping for commercial purposes without permission | allowed | few pages read, facts only; dates of the puja differ between its own pages | 2026-12-23 |
| `www.chnbg.cn` | China National Botanical Garden | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `www.chncpa.org` | National Centre for the Performing Arts | none (404) | [bar reprinting, silent on automated reading](https://www.chncpa.org/dbdh/zscqsm/201607/t20160711_30562.shtml) | allowed | facts only | 2026-12-24 |
| `www.chnmuseum.cn` | National Museum of China | none (404) | [bar commercial use and altering, silent on automated reading](https://www.chnmuseum.cn/shxg/bqsm/201901/t20190102_37015.shtml) | allowed | facts only; the hidden link under `/ics/` is a trap for programs and is not followed | 2026-12-24 |
| `www.choosechicago.com` | Choose Chicago (the city's tourism board) | some paths closed | [terms](https://www.choosechicago.com/terms-of-use/): no clause found | allowed | closed paths not read | 2026-12-16 |
| `www.christiancentury.org` | The Christian Century | some paths closed | only a [privacy page](https://www.christiancentury.org/privacy-policy), silent on automated reading | allowed | closed paths not read; facts only | 2027-01-02 |
| `www.chronicdobro.org` | Fundacja Chronić Dobro, Tyniec Abbey (`kultura.benedyktyni.com` and the bare host redirect here) | only `/wp-admin/` closed | privacy policy read: silent on automated reading; no terms of use | allowed | facts only | 2026-12-24 |
| `www.chuguji.jp` | Chūgū-ji | some paths closed (`/wp-admin/`) | no terms page linked | allowed | one page fetched, not used | 2026-12-21 |
| `chumbeisland.com` | Chumbe Island Coral Park | empty | [on payment, cancelling and privacy](https://chumbeisland.com/terms), silent on automated reading | allowed | facts only | 2027-01-02 |
| `ciaud-upt.upt.pt` | CIAUD, a research centre of Universidade Portucalense | none (404) | a copyright line and no terms | allowed | nothing refuses | 2026-12-24 |
| `www.cibercuba.com` | CiberCuba, news site (Malecón Media Group) | some paths closed | [bar reproduction and extraction](https://www.cibercuba.com/politica-de-privacidad), silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.cicciolinacuzco.com` | Cicciolina (restaurant) | none (404) | no terms page linked | allowed | — | 2026-12-21 |
| `www.ciff.org.eg` | Cairo International Film Festival | `/admin` closed | no terms page linked | allowed | the festival's own site | 2026-12-22 |
| `www.cigaraficionado.com` | Cigar Aficionado, magazine | `ClaudeBot`, `GPTBot`, `CCBot` closed | bar scraping | refused | robots.txt and terms | 2026-12-24 |
| `www.cigarjournal.com` | Cigar Journal, magazine | open but `/api/`, `/account`, previews | § 4 admits AI assistants as robots.txt allows, with an honest name and no bulk; text and data mining reserved | allowed | single pages only; home page read, nothing used | 2026-12-24 |
| `cigars-connect.com` | L'Amateur de Cigare | open | the legal notice says nothing of automated reading | allowed | — | 2026-12-24 |
| `www.cimbusinessevents.com.au` | CIM Business Events | does not bar `Claude-User` from what was read | none linked | allowed | — | 2026-12-22 |
| `www.cineguimbi.org` | Ciné Guimbi, the association that rebuilds the cinema | open | no terms page linked, only a privacy page | allowed | — | 2026-12-22 |
| `cinematreasures.org` | Cinema Treasures | some paths closed | bar automated reading | refused | the terms | 2026-12-22 |
| `www.cinetecanacional.net` | Cineteca Nacional | none (sends to the home page) | content is its property; silent on automated reading | allowed | facts only | 2026-12-23 |
| `circusnikulin.ru` | Nikulin Circus, Moscow | an empty file, which allows | not read | allowed | the robots file only; its facts are from a guide | 2026-12-23 |
| `www.citizen.co.za` | The Citizen | 403 | none found | refused | robots.txt itself answers 403 | 2026-12-23 |
| `citizenmatters.in` | Citizen Matters | no rules served | bar "any robot, spider" | refused | terms | 2026-12-23 |
| `citizensforconservationtt.org` | Citizens for Conservation, Trinidad and Tobago | open, `Crawl-delay: 20` | none found (`/terms` and `/home/privacy-policy/` answer 404) | allowed | nothing bars reading; facts only | 2027-01-02 |
| `cits.net` | CITS, tours | open | not read | not read | not needed | 2027-01-02 |
| `city-sightseeing.ru` | City Sightseeing in Russia | open | [silent on programs](https://city-sightseeing.ru/soglashenie) | allowed | — | 2026-12-23 |
| `www.city.sakai.lg.jp` | Sakai City | none (the address answers a not-found page) | [bar copying](https://www.city.sakai.lg.jp/aboutweb/linkchosakuken.html): no reproduction "無断で複製・転用することはできません"; silent on robots, mining and AI | allowed | a bar on copying is no bar on reading | 2026-10-26 |
| `www.city.uji.kyoto.jp` | Uji City (The Tale of Genji Museum's pages) | none (404) | not read | allowed | judged on `robots.txt` | 2026-12-21 |
| `city2surf.com.au` | City2Surf | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `cityaddisababa.gov.et` | not known | does not resolve | not read | refused | no answer | 2026-12-23 |
| `cityhub.com.au` | City Hub | read | refused (403) | refused | terms closed to us | 2026-12-22 |
| `citymoscow.ru` | Moscow City | redirects to a 404 page | not read | not read | terms still owed; no page read | 2026-12-23 |
| `www.cityofparramatta.nsw.gov.au` | City of Parramatta Council | some paths closed | [silent on automated reading](https://www.cityofparramatta.nsw.gov.au/information/terms-and-conditions) | allowed | closed paths not read | 2026-12-22 |
| `www.cityofsydney.nsw.gov.au` | The Council of the City of Sydney | open | [bar automated access](https://www.cityofsydney.nsw.gov.au/terms-conditions) | refused | terms bar robots, automated access or mining, with no leave for an AI agent | 2026-10-02 |
| `cityofsydneyleisure.com.au` | Belgravia Leisure for the City of Sydney | open | [terms of membership and programmes, silent on automated reading](https://cityofsydneyleisure.com.au/terms-and-conditions) | allowed | — | 2026-12-22 |
| `citysightseeing.co.za` | City Sightseeing South Africa | open | none linked, only a privacy page | allowed | robots.txt | 2026-12-23 |
| `cityvoyagerhub.com` | City Voyager Hub | open; ClaudeBot allowed | none found | allowed | a guide, used for hours and prices | 2026-12-23 |
| `www.cityzeum.com` | Cityzeum | open for most | [bar saving any part, personal viewing only](https://www.cityzeum.com/ar/mentions-legales) | refused | terms; only the home page and the terms were opened | 2026-12-24 |
| `civilnet.am` | CivilNet | open | terms and privacy page: silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.civitatis.com` | Civitatis Tours S.L. | some paths closed | [bar copying and republishing](https://www.civitatis.com/en/general-conditions/); silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; one page read, on the cooking class | 2026-12-22 |
| `www.ciya.com.tr` | Çiya, restaurant | unreachable (503) | not read | refused | unreachable; to be read again | 2026-12-23 |
| `cjanpawel2.pl` | John Paul II Centre "Have No Fear!", Kraków | only `/wp-admin/` closed | rules and privacy page read: nothing on automated reading | allowed | facts only | 2026-12-24 |
| `www.cksmh.gov.tw` | National Chiang Kai-shek Memorial Hall Management Office, Taiwan | none (404) | [open data declaration](https://www.cksmh.gov.tw/cp.aspx?n=6263): what it publishes may be used free with the source named | allowed | its declaration | 2027-01-02 |
| `claerchensball.haus` | Clärchens Ballhaus | system paths closed | [silent on automated reading](https://claerchensball.haus/impressum/) | allowed | closed paths not read | 2026-12-22 |
| `www.clausporto.com` | Claus Porto (Ach. Brito) | Shopify's shop paths closed | [bar copying](https://www.clausporto.com/policies/terms-of-service), silent on reading | allowed | facts only; closed paths not read | 2026-12-24 |
| `clevedonfarmersmarket.co.nz` | Clevedon Village Farmers' Market | error 500 | not reached | not read | ask again | 2026-12-24 |
| `clubdervisionaere.com` | Club der Visionaere | open to `*` | [silent on automated reading](https://clubdervisionaere.com/impressum/) | allowed | nothing bars reading | 2026-12-22 |
| `www.clubedefado.pt` | Clube de Fado | open | [bookings; bar commercial copying](https://www.clubedefado.pt/termos) | allowed | facts only | 2026-12-24 |
| `clubofmozambique.com` | Club of Mozambique | `ClaudeBot`, `anthropic-ai`, `Claude-Web` under `Disallow: /`, a refusal of training; `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`, a second `*` group closing `/wp-admin/` and search | not read | allowed | judged on `robots.txt` alone; a refusal of training refuses no reading (#2012); nothing of it read | 2026-12-18 |
| `www.cm-almada.pt` | Almada town council | service paths closed | [privacy policy](https://www.cm-almada.pt/politica-de-privacidade) only | allowed | — | 2026-12-24 |
| `www.cm-loures.pt` | Câmara Municipal de Loures | timed out | not read | not used | no answer | 2026-12-24 |
| `www.cm-mafra.pt` | Municipality of Mafra | not read | not read | refused | timed out | 2026-12-24 |
| `www.cm-nazare.pt` | Municipality of Nazaré | open | the page "Avisos Legais" answers 404 | allowed | read as facts | 2026-12-24 |
| `www.cm-sesimbra.pt` | Municipality of Sesimbra | not read | not read | refused | timed out | 2026-12-24 |
| `www.cm-sintra.pt` | Câmara Municipal de Sintra | 403 | not read | not used | refuses the request | 2026-12-24 |
| `www.cmaf.ru` | Central Armed Forces Museum | not reached: bad certificate | not read | refused | — | 2026-12-23 |
| `cmf.am` | Cafesjian Center for the Arts | open | terms: use within a personal, non-commercial context; silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.cmjornal.pt` | Sábado, Correio da Manhã | the connection breaks | not read | refused | the server | 2026-12-24 |
| `cmll.com` | Consejo Mundial de Lucha Libre | closes /admin, /api, /dev, /propuesta | silent on automated reading | allowed | closed paths not read | 2026-12-23 |
| `cms.sff.org.au` | Sydney Film Festival, its files | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | a delay of 10 s | 2026-12-22 |
| `cmvvs.ru` | Central Air Force Museum, Monino | open, `Crawl-delay: 3` | not reached | refused | its server answered 500 twice on 23 December 2026; worth another try | 2026-12-23 |
| `cn.chinadaily.com.cn` | 中报国际文化传媒（北京）有限公司 (China Daily website) | none (404) | bar copying (page footer): "未经中国日报网事先协议授权，禁止转载使用" (no reprinting without China Daily's prior licence) | allowed | a bar on reprinting is no bar on reading; names only recorded | 2026-10-25 |
| `www.cna.com.tw` | Central News Agency (中央通訊社), Taiwan | open, some paths closed; `Content-signal: search=yes, ai-input=yes, ai-train=no`; `ClaudeBot` under `Disallow: /`, a refusal of training | [privacy page](https://www.cna.com.tw/about/privacy.aspx), silent on programs; no terms linked | allowed | its usage signal allows a model's input; closed paths not read; facts only | 2027-01-02 |
| `www.cnbce.com` | CNBC-e, broadcaster | answers a challenge | not read | refused | turns programs away | 2026-12-23 |
| `www.cnc3.co.tt` | CNC3, Guardian Media Limited | open but for PetalBot, `Crawl-delay: 10` | privacy policy only | allowed | facts only | 2027-01-02 |
| `www.cncircus.com` | China National Acrobatic Troupe | closes some pages of its shop and form | none linked | allowed | facts only | 2026-12-24 |
| `www.cnn.com` | CNN | disallows `Claude-User` with the other Anthropic agents (`Disallow: /`) | not read | refused | `robots.txt` disallows `Claude-User`, the agent that reads (`Disallow: /`) | 2026-10-25 |
| `www.cnnindonesia.com` | CNN Indonesia, a news site | open | a disclaimer; nothing on programs | allowed | nothing refuses | 2026-12-24 |
| `cnnportugal.iol.pt` | CNN Portugal | open to this reader | [privacy policy](https://cnnportugal.iol.pt/politica-de-privacidade) only | allowed | no fact taken | 2026-12-24 |
| `www.cnnturk.com` | CNN Türk | open to `*`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | [bar overloading the servers with automatic programs, and use beyond personal purposes](https://www.cnnturk.com/kullanim-ve-gizlilik-sartlari/); silent on automated reading | allowed | a limit on load is no bar on reading; a few pages, one at a time; facts only | 2026-12-23 |
| `www.cnpc.cult.cu` | Consejo Nacional de Patrimonio Cultural (Cuba) | answers 403 | not read | refused | `robots.txt` answers 403; nothing of it read | 2026-12-13 |
| `www.cntraveler.com` | Condé Nast | disallows `Claude-User` with the other Anthropic agents (`Disallow: /`) | [not read](https://www.condenast.com/user-agreement/) | refused | `robots.txt` disallows `Claude-User`, the agent that reads (`Disallow: /`) | 2026-10-25 |
| `www.cntraveller.in` | Condé Nast Traveller India | closes `Claude-User` | not read | refused | robots.txt | 2026-12-23 |
| `co-berlin.org` | C/O Berlin Foundation | system paths closed | [silent on automated reading](https://co-berlin.org/de/impressum) | allowed | closed paths not read | 2026-12-22 |
| `www.coca-cola.com` | Coca-Cola | not the reason | bar any robot | refused | `christmasinthepark.co.nz` leads there | 2026-12-24 |
| `www.cockatooisland.gov.au` | Sydney Harbour Federation Trust | two PDF files closed | [those of `www.harbourtrust.gov.au`](https://www.harbourtrust.gov.au/disclaimer) | allowed | closed files not read | 2026-12-22 |
| `www.cocklebaywharf.com` | Cockle Bay Wharf | not reached | not read | not read | no answer in December 2026 | 2026-12-22 |
| `coconuts.co` | Coconuts Media | served as a page, not a file | bar text and data mining | refused | the terms bar it; no page read | 2026-12-22 |
| `cod.unocha.org` | UN OCHA | its address redirects to a Confluence page | not read | not read | not used | 2026-12-23 |
| `www.codart.nl` | CODART | closes AhrefsBot and SemrushBot | none linked, only a privacy statement | allowed | robots.txt | 2026-12-23 |
| `coe.int` | Council of Europe | coe.int answers robots.txt with a challenge (403); rm.coe.int has none | behind the same challenge | not read | the terms cannot be read; the 2026 report on the Khosrov reserve was not opened | 24 December 2026 |
| `coliseulisboa.com` | Coliseu dos Recreios | content signals: search yes, AI training no, use as reference | privacy policy only | allowed | facts only | 2026-12-24 |
| `collection.motat.nz` | Museum of Transport and Technology | open, `Crawl-delay: 5` | not read | refused | its pages answer 403 | 2026-12-23 |
| `collection.powerhouse.com.au` | Powerhouse Museum, collection | closed for `*` | not read | refused | `robots.txt` | 2026-12-22 |
| `www.colombo.pt` | Centro Colombo | some WordPress paths closed; a delay of 5 s | parking terms only | allowed | one request in 5 s | 2026-12-24 |
| `www.comerciocomhistoria.gov.pt` | Direção-Geral das Atividades Económicas | open | [bar copying](https://www.comerciocomhistoria.gov.pt/termos-e-condicoes), silent on reading | allowed | facts only | 2026-12-24 |
| `cometrip.sn` |  | allows | not read | not read | only robots.txt read | 2026-12-24 |
| `www.commercialbay.co.nz` | Commercial Bay | open | pages come empty to a program | refused | terms that cannot be read | 2026-12-23 |
| `www.commercialrealestate.com.au` | Commercial Real Estate (Domain) | refused (403) | not read | refused | the site refuses programs | 2026-12-22 |
| `commons.wikimedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`; file and category pages open, a few pages, one at a time; `/w/` closed to crawlers, so a program reads it through the Action API, one request at a time, under Wikimedia's API rules (ADR-0148) | 2026-10-26 |
| `www.commonwealthheritage.org` | Commonwealth Heritage Forum | open | no terms found; its privacy policy speaks of personal data only | allowed | facts only | 2027-01-02 |
| `www.comohotels.com` | - | - | not read | refused | they answer programs with 403 or with a check against robots | 2026-12-24 |
| `www.computerspielemuseum.de` | Computerspielemuseum | `/redaktion` closed | [silent on automated reading](https://www.computerspielemuseum.de/23-Impressum.htm) | allowed | closed paths not read | 2026-12-22 |
| `www.comune.roma.it` | Roma Capitale | 500 "Security block", twice | not read | refused | an automated-reader check | 2026-12-23 |
| `www.conabio.gob.mx` | CONABIO | not reached: the TLS connection fails | not reached | not read | one try | 2026-12-23 |
| `concreteplayground.com` | Concrete Playground | open | no terms page linked | allowed | — | 2026-10-02 |
| `www.conexaolusofona.org` | Conexão Lusófona, a magazine | `Content-Signal: search=yes,ai-train=no,use=reference` over `Allow: /` | none found | allowed | the signals keep training out, not reading; facts only | 2026-12-24 |
| `www.confeitarianacional.com` | Confeitaria Nacional | /gestao and /api closed | the shop's terms, silent on reading | allowed | closed paths not read | 2026-12-24 |
| `conferences.sta.uwi.edu` | University of the West Indies, St Augustine, conferences | service paths closed, `Crawl-delay: 10` | none found (404) | allowed | closed paths not read | 2027-01-02 |
| `conocebolivia.produccion.gob.bo` | Bolivian government, ministry under `produccion.gob.bo` (Conoce Bolivia portal) | unreachable (timeout, through the fetch tool and as an ordinary client) | not read | refused | unreachable; to be read again | 2026-12-17 |
| `conservation.forest.gov.tw` | Forestry and Nature Conservation Agency, Taiwan: conservation | not reached: the certificate does not check | not read | refused | the certificate fails | 2027-01-02 |
| `conserveiradelisboa.pt` | Conserveira de Lisboa | unreachable (the connection fails at TLS) | not read | refused | not worked around | 2026-12-24 |
| `constantiawineroute.com` | Constantia Wine Route | open | none linked | allowed | robots.txt | 2026-12-23 |
| `consultasenlinea.mincetur.gob.pe` | Ministerio de Comercio Exterior y Turismo del Perú (inventory of tourist resources) | none (404) | no terms page linked | allowed | one record at a time, by its number | 2026-12-21 |
| `contactosocial.com.do` | Contacto Social | only `/wp-admin/` closed | none found | allowed | facts only | 2026-12-24 |
| `contemporaryand.com` | Contemporary And, art magazine | search and `/api/` closed; `ClaudeBot` and `anthropic-ai` closed, a refusal of training | not read | allowed | judged on `robots.txt` alone; no page read | 2026-12-22 |
| `contents.kyobobook.co.kr` | Kyobo Book Centre | open to Claude-User, closed to ClaudeBot | [terms of 9 February 2026 forbid the collecting of the service's data by agents, robots, crawlers or scrapers without written leave](https://contents.kyobobook.co.kr/pmtn/policy/html/provision_v2026_02_09.html) | refused | only the terms were read | 2026-12-24 |
| `www.contiki.com` | Contiki (Six Two magazine) | some paths closed (`/admin`, `/searches/*`, …); no Anthropic agent named | [silent on automated reading](https://www.contiki.com/en-au/resources/legalstuff) (the footer links only a privacy and cookie policy and booking conditions; no website terms of use) | allowed | — | 2026-10-24 |
| `continentaldelicatessen.com.au` | the business of that name | no answer | not read | not read | the address does not answer | 2026-12-22 |
| `contramar.com.mx` | Contramar | closes /admin/, /tmp/, /private/, /login/, /menucontramar.html | none found | allowed | closed paths not read | 2026-12-23 |
| `convention.krakow.pl` | City of Kraków | only `AhrefsBot` closed | those of `www.krakow.pl` | allowed | as `www.krakow.pl` | 2026-12-24 |
| `www.conventocristo.gov.pt` | Convent of Christ | none | CC BY-NC notice | allowed | the page says "Em breve"; cited nowhere | 2026-12-24 |
| `coogeebayhotel.com.au` | Coogee Bay Hotel | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `core.ac.uk` | CORE, open research papers | some paths closed | [bar scraping](https://core.ac.uk/terms) | refused | its terms | 2026-12-22 |
| `www.cornishmining.org.uk` | Cornwall Council (Cornish Mining World Heritage Site) | open (only `/admin` closed) | [personal non-commercial use](https://www.cornishmining.org.uk/terms-and-conditions): viewing "for your own personal, non-commercial use"; silent on robots, scraping, mining and AI | allowed | — | 2026-10-26 |
| `www.cornucopia.net` | Cornucopia, magazine | some paths closed | none linked, only a privacy page | allowed | closed paths not read | 2026-12-23 |
| `cornwallpark.co.nz` | Cornwall Park Trust Board | open | silent on robots | allowed | nothing refuses | 2026-12-23 |
| `cosituc.gob.pe` | COSITUC (Boleto Turístico del Cusco) | open | not read | allowed | — | 2026-10-02 |
| `www.cosmopolis.media` | NEWCOSMOPOLISMEDIA S.R.L.S. | open | no terms page linked | allowed | — | 2026-10-26 |
| `www.cotacachi.gob.ec` | GAD Municipal de Cotacachi | some paths closed (`/wp-admin/`) | no terms page linked | allowed | closed paths not read | 2027-01-02 |
| `www.cottageemporium.in` | Central Cottage Industries Emporium | closes everything | not read | refused | robots.txt | 2026-12-23 |
| `couldreyhouse.org.nz` | Friends of Couldrey House | open | none on the site | allowed | nothing refuses | 2026-12-24 |
| `cova-do-urso.blogspot.com` | a blog of memories of Mozambique | `/search` closed | none | allowed | closed paths not read | 2026-12-24 |
| `covid-19.chinadaily.com.cn` | China Daily | none (404) | those of `www.chinadaily.com.cn` | allowed | an empty shell, nothing used | 2026-12-24 |
| `craftencyclopedia.com` | Encyclopedia of crafts, Asia-Pacific | open | one copy for personal, non-commercial viewing | allowed | silent on programs; the page wanted is gone, nothing used | 2026-12-24 |
| `creatrip.com` | Creatrip | open | [bar crawling and scraping, by hand or machine](https://creatrip.com/en/terms) (rule g) | refused | no page read | 2026-12-24 |
| `www.cricinfo.com` | ESPNcricinfo | answers 403 | not read | refused | `robots.txt` answers 403 | 2027-01-02 |
| `www.cricket.com.au` | Cricket Australia | see the reason | bar copying and systematic retrieval | refused | its terms; nothing is cited | 2026-12-22 |
| `cricoteka.pl` | Cricoteka, Tadeusz Kantor's documentation centre | only shop and admin paths closed | [shop rules](https://cricoteka.pl/pl/regulamin-sklepu/) and [privacy page](https://cricoteka.pl/pl/polityka-prywatnosci/), silent on automated reading | allowed | facts only | 2026-12-24 |
| `crisis24.garda.com` | Crisis24 | closes `/product/`, `/alerts/` | not read | not read | the pages wanted are closed | 2026-12-23 |
| `cristorei.pt` | Sanctuary of Cristo Rei | WordPress paths closed | [privacy policy](https://cristorei.pt/politica-de-privacidade) only | allowed | — | 2026-12-24 |
| `www.croisieurope.co.uk` | CroisiEurope | some paths closed | [silent on automated reading](https://www.croisieurope.co.uk/information/general-terms-conditions) | allowed | closed paths not read | 2026-10-24 |
| `www.cronica.com.mx` | La Crónica de Hoy | open | none linked | allowed | source named | 2026-12-23 |
| `www.crownland.nsw.gov.au` | NSW Crown Lands | system paths closed | [CC BY 4.0](https://www.crownland.nsw.gov.au/copyright-and-disclaimer) | allowed | — | 2026-12-22 |
| `www.crownsydney.com.au` | Crown Resorts | only `/rewards` closed | [non-commercial use, silent on automated reading](https://www.crownsydney.com.au/general/rules-policies/terms-of-use) | allowed | — | 2026-12-22 |
| `www.cruisealert.com` | CruiseAlert, a cruise price tracker with port guides | open | its acceptable use policy bars "bots, crawlers, scrapers, spiders, or any automated tool to access or extract data" | refused | the terms bar automated reading | 2026-12-24 |
| `cs.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open; a few pages, one at a time; closed paths not read | 2026-10-26 |
| `www.csair.com` | 中国南方航空股份有限公司 (China Southern Airlines; footer: "Copyright(C)1997- 中国南方航空股份有限公司 版权所有") | some paths closed (`User-agent: *` closes `/about/` only); the same file through the fetch tool and to an ordinary client | not read: the footer links no terms page, only a privacy notice drawn by script | allowed | judged on `robots.txt` alone; closed paths not read | 2026-12-18 |
| `csd-berlin.de` | Berliner CSD e. V. | named training bots closed, `claude-user` allowed, open to `*` | [silent on automated reading](https://csd-berlin.de/impressum) | allowed | our client is none of the named bots | 2026-12-22 |
| `www.csmonitor.com` | The Christian Science Monitor | agents that gather for training closed, `ClaudeBot`, `anthropic-ai` and `Claude-Web` among them | [silent on automated reading](https://www.csmonitor.com/terms) | allowed | a refusal of training refuses no reading; facts only | 2027-01-02 |
| `cstm.cdstm.cn` | China Science and Technology Museum | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `www.ct.org.tw` | Christian Tribune, Taiwan (基督教論壇報) | no rule | its page of terms did not answer | not read | no subject of this city's list | 2027-01-02 |
| `ctholocaust.co.za` | Cape Town Holocaust & Genocide Centre | open | none linked, only a privacy page | allowed | robots.txt | 2026-12-23 |
| `www.ctsc.org.za` | Cape Town Science Centre | open | none linked, only a privacy page | allowed | robots.txt | 2026-12-23 |
| `www.ctvt.com.cn` | Central TV Tower | not read | not read | refused | its certificate is of another domain | 2026-12-24 |
| `cuba-explore.com` | Cuba Explore, a tour firm | a `Content-Signal` preamble with no rule | a privacy page only | allowed | nothing bars reading | 2026-12-24 |
| `cuba-junky.com` | Cuba Junky, travel pages | unreachable: the certificate does not verify | not read | refused | not worked around | 2026-12-24 |
| `www.cuba.travel` | Ministerio de Turismo de Cuba (portal Cuba Travel) | open | no terms page linked | allowed | — | 2026-10-02 |
| `www.cubadebate.cu` | Cubadebate | unreachable: the connection is reset | not read | refused | — | 2026-12-24 |
| `cubadecentel.com` | Cuba de Central, a private guide | none (404) | only an About page | allowed | nothing bars reading | 2026-12-24 |
| `www.cubaheadlines.com` | Cuba Headlines, news site | `/articles` open | none linked from the home page | allowed | facts only; one article was opened before the home page was looked at for terms | 2026-12-24 |
| `www.cubahora.cu` | Cubahora, magazine | comment paths closed | none linked from the home page | allowed | — | 2026-12-24 |
| `www.cubanet.org` | CubaNet | `ClaudeBot` and `anthropic-ai` under `Disallow: /`, a refusal of training | not read | refused | the home page answers 403 | 2026-12-24 |
| `www.cubaplusmagazine.com` | CubaPLUS Magazine | open | a privacy page only | allowed | — | 2026-12-24 |
| `cubasi.cu` | CubaSí, portal | some paths closed | none linked from the home page | allowed | closed paths not read | 2026-12-24 |
| `www.cuisinenoir.com` | Cuisine Noir, a magazine | closes ten named agents, none of them ours; `*` open but for `/wp-admin/` | none found at the usual addresses | allowed | facts only | 2027-01-02 |
| `culinarybackstreets.com` | Culinary Backstreets | open | silent on automated reading | allowed | read and cited nowhere | 2026-12-23 |
| `cultura.gob.do` | Dominican ministry of culture | open | [terms](https://cultura.gob.do/terminos-de-uso), silent on automated reading | allowed | facts only | 2026-12-24 |
| `cultura.gov.it` | Ministero della Cultura (Italy) | open | [note legali](https://cultura.gov.it/note-legali) not read | allowed | judged on `robots.txt` | 2026-10-26 |
| `cultura.marinha.pt` | Portuguese Navy, culture (museum, planetarium) | open | [allow copies for private use and information](https://cultura.marinha.pt/pt/infolegal) | allowed | facts only | 2026-12-24 |
| `www.culturacusco.gob.pe` | Ministerio de Cultura del Perú (Dirección Desconcentrada de Cultura de Cusco) | some paths closed | no terms page linked | allowed | only `/wp-admin/` is closed | 2026-12-21 |
| `culturayturismo.gmsantacruz.gob.bo` | the city's office of culture and tourism | not read: the certificate does not verify | not read | not read | a certificate that fails is not worked around | 2026-12-27 |
| `www.culture.gouv.sn` | Ministère de la Culture du Sénégal | unreachable (an expired certificate) | not read | refused | unreachable; to be read again | 2026-12-13 |
| `www.culture.gov.taipei` | Department of Cultural Affairs, Taipei City | its certificate cannot be verified | not read | refused | unreachable | 2027-01-02 |
| `culture.pl` | Adam Mickiewicz Institute | API and other technical paths closed | [terms](https://culture.pl/pl/regulamin): use within the copyright exceptions; silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.culture.ru` | Культура.РФ (Ministry of Culture of the Russian Federation) | unreachable | not read | refused | `robots.txt` unreachable (connection timed out), read as a complete disallow (RFC 9309 § 2.3.1.4) | 2026-10-16 |
| `www.culturewheel.com` | El Sawy Culture Wheel | none | [the venue's rules only](https://www.culturewheel.com/en/policy) | allowed | home page only | 2026-12-22 |
| `www.culturgest.pt` | Culturgest | filters and schedules closed | none found | allowed | read and cited nowhere | 2026-12-24 |
| `www.cumberland.nsw.gov.au` | Cumberland City Council | system paths closed | none linked | allowed | — | 2026-12-22 |
| `curlytales.com` | Curly Tales | open | [bar copying](https://curlytales.com/terms-of-use/): "under this license you may not: modify or copy the materials; use the materials for any commercial purpose …" Silent on robots, scraping and AI | allowed | a bar on copying is no bar on reading; names only recorded | 2026-10-24 |
| `www.cuscoperu.com` | Cuscoperu.com E-Commerce E.I.R.L | allows Anthropic agents by name | [silent on automated reading](https://www.cuscoperu.com/es/terminos-y-condiciones/) | allowed | — | 2026-10-02 |
| `cvc.cervantes.es` | Centro Virtual Cervantes, Instituto Cervantes | none (its address answers a page "not found") | [the Institute's legal notice, silent on automated reading](https://cervantes.org/es/aviso-legal) | allowed | — | 2027-01-02 |
| `www.cwgc.org` | Commonwealth War Graves Commission | some paths closed | not read | refused | pages answer 403 | 2026-12-23 |
| `cyberleninka.ru` | CyberLeninka | some paths closed | [bar robots](https://cyberleninka.ru/terms.html): scripts, bots and crawlers are forbidden | refused | the terms | 2026-12-24 |
| `www.cyca.com.au` | Cruising Yacht Club of Australia | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `cyranodebergerac.com.pl` | Cyrano de Bergerac restaurant | certificate for another name | *not read* | refused | failing certificate; `cyranodebergerac.pl` the same | 2026-12-24 |
| `www.da.org.za` | Democratic Alliance | open | privacy page only | allowed | no ban found; a party's statement, so its words are named as such | 2026-12-23 |
| `dachgarten-restaurant.feinkost-kaefer.de` | Käfer | addresses with queries, account, checkout and widgets closed | [silent on automated reading](https://dachgarten-restaurant.feinkost-kaefer.de/Informationen/Impressum/) | allowed | closed paths not read | 2026-12-22 |
| `dados.gov.br` | Portal Brasileiro de Dados Abertos | answers 401 | not read | refused | no page reaches the fetch tool (401) | 2026-12-13 |
| `dagworld.com` | DAG, art gallery | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `www.daikakuji.or.jp` | Daikaku-ji | some paths closed (WordPress paths) | a privacy page only; silent on reading | allowed | closed paths not read | 2026-12-21 |
| `daily.afisha.ru` | ООО «Компания Афиша» (Afisha Daily) | disallows every agent | not read | refused | `robots.txt` disallows every agent (`User-agent: *` / `Disallow: /`) | 2026-10-16 |
| `www.dailyexcelsior.com` | Daily Excelsior | open | [silent on automated reading](https://www.dailyexcelsior.com/terms) | allowed | nothing bars reading | 2026-12-23 |
| `www.dailymaverick.co.za` | Daily Maverick | names Claude-User as allowed | [Terms](https://www.dailymaverick.co.za/terms-and-conditions/) | allowed | terms read | 2026-12-23 |
| `www.dailynews.co.th` | Daily News | 403 | not read | refused | answers programs with 403 | 2026-12-24 |
| `dailynews.co.tz` | Daily News, Tanzania | answers 500, a database error, twice in one day | not read | refused | its robots file could not be read; to be tried again | 2027-01-02 |
| `dailynewsegypt.com` | Daily News Egypt | `/wp-admin/` closed | [silent on automated reading](https://dailynewsegypt.com/terms-of-service/); personal, non-commercial use, and no copying of its content | allowed | facts, not text | 2026-12-22 |
| `dailypassport.com` | Daily Passport | some paths closed | not read | refused | the article page answered a challenge page ("Just a moment...") | 2026-10-24 |
| `dailypioneer.com` | The Pioneer, newspaper | everything open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.dailysabah.com` | Daily Sabah | answers 403 | not read | refused | turns programs away | 2026-12-22 |
| `www.dakar.com` |  | read | not read | not read | only robots.txt read; no page opened | 2026-12-24 |
| `www.dakaractu.com` | Dakaractu | print and admin paths closed | none linked | allowed | facts only | 2026-12-24 |
| `www.dakarfashionweek.com` | Dakar Fashion Week | shop and admin paths closed | none found | allowed | named as the website only | 2026-12-24 |
| `dakargoree.sn` | Port autonome de Dakar, ferry tickets | reading open; `Content-Signal: ai-train=no` | not read | not read | its home page was asked for once before the terms, a slip; it answered 522 and gave nothing | 2026-12-24 |
| `dakarmidi.net` |  | read | not read | not read | only robots.txt read; no page opened | 2026-12-24 |
| `dakarsurf.com` | Dakar Surf | no answer | not read | refused | its robots file could not be read | 2026-12-24 |
| `www.dandc.eu` | D+C Development and Cooperation | `*` open but for page lists and search | none at the usual addresses | allowed | facts only, no photographs | 2027-01-02 |
| `dane.gov.pl` | Poland's open data portal | no answer | *not read* | refused | its robots file could not be read, tried twice | 2026-12-24 |
| `danilovskymarket.ru` | Danilovsky Market, Moscow | open | none linked | allowed | the pages are under `/ru/` | 2026-12-23 |
| `www.danmurphys.com.au` | Dan Murphy's | refused (403) | not read | refused | the site refuses programs | 2026-12-22 |
| `www.daoxiangcun.com` | Beijing Daoxiangcun | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `dark-tourism.com` | Peter Hohenhaus, travel guide | administration paths closed | [allow quoting with the source named](https://dark-tourism.com/index.php/disclaimer-privacy-policy), larger reuse only when asked; silent on robots | allowed | facts only, no text taken; the site says of itself that it is made without AI and does not bar reading | 2026-12-23 |
| `darksky.org` | DarkSky International | the admin path only is closed | terms of use read to the end; no bar on reading by a program | allowed | one page read | 2026-12-23 |
| `www.darlingharbour.com` | Place Management NSW (New South Wales government) | three paths closed | [reproduction and storing barred, silent on automated reading](https://www.darlingharbour.com/disclaimer) | allowed | a fact is read, no text is copied; closed paths not read | 2026-12-22 |
| `www.darlingquarter.com`, `www.lendlease.com` | Lendlease | open, a delay of 3 seconds | [bar any robot, spider or automatic device](https://www.lendlease.com/au/terms-of-use/) | refused | its terms; read before them, nothing is cited | 2026-12-22 |
| `www.darwinmuseum.ru` | Darwin Museum | some paths closed | non-commercial use | allowed | facts only | 2026-12-23 |
| `daryo.uz` | Daryo, news | `/api/` and `/ads/embed/` closed; `ClaudeBot` and `anthropic-ai` under `Disallow: /`, a refusal of training | [bar reprinting, copying and other use without written permission](https://daryo.uz/page/foydalanish-shartlari/); silent on robots, mining and AI | allowed | a bar on copying is no bar on reading; one article read, on Sharq Taronalari, and not counted | 2026-12-22 |
| `data.bangkok.go.th` | Bangkok Metropolitan Administration, open-data portal | no answer | not read | refused | the connection is reset | 2026-12-24 |
| `data.boch.gov.tw` | Bureau of Cultural Heritage, Ministry of Culture, Taiwan: open data | none (404) | its datasets stand on `data.gov.tw` under the Open Government Data License | allowed | open data | 2027-01-02 |
| `data.city.kyoto.lg.jp` | City of Kyoto open data | some paths closed | a licence per dataset, mostly CC BY | allowed | closed paths not read; no landscape or planning polygons in it | 2026-12-23 |
| `data.cityofnewyork.us` | City of New York, open data | some search paths closed; `Crawl-delay: 1` | not read | allowed | closed paths not read; the documented API, one dataset | 2026-12-23 |
| `data.cityofsydney.nsw.gov.au` | The Council of the City of Sydney (data hub, on ArcGIS Hub) | some paths closed (`Crawl-delay: 60`) | not read (the hub's pages are drawn by script; the council's own terms on www.cityofsydney.nsw.gov.au bar automated access) | refused | a page drawn by script reached the fetch tool with no body, and the publisher's terms bar automated access | 2026-10-25 |
| `data.europa.eu` | Publications Office of the EU | `/api/hub/search/` and other paths closed | not read | not read | four calls went to the closed search API by mistake before the file was read to its end; stopped, nothing rests on them | 2026-12-23 |
| `data.geopf.fr` | IGN, Géoplateforme | none (404) | BD TOPO is under the [Licence Ouverte 2.0](https://www.data.gouv.fr/datasets/bd-topo-r) | allowed | documented WFS | 2026-12-23 |
| `data.go.id` | Government of Indonesia, open data | `/private/` closed | not read | allowed | judged on `robots.txt` alone; nothing read | 2026-12-23 |
| `data.go.th` | Digital Government Development Agency, Thailand's open-data portal | 403 | not read | refused | answers programs with a refusal | 2026-12-24 |
| `www.data.gouv.fr` | Etalab, Direction interministérielle du numérique (data.gouv.fr) | some paths closed | [allow](https://github.com/etalab/Licence-Ouverte/blob/master/LO.md) | allowed | closed paths not read; a dataset carries its own licence (the Licence Ouverte 2.0 for the Monuments historiques list) | 2026-10-25 |
| `data.gov.au` | Australian Government | some paths closed | a licence per dataset | allowed | closed paths not read | 2026-12-23 |
| `data.gov.spb.ru` | not read | unreachable (no answer in 30 s); answered 404 on 2026-12-06 | not read | refused | unreachable; to be read again | 2026-12-13 |
| `data.gov.tw` | Taiwan's government open data platform (政府資料開放平臺) | open | [privacy page](https://data.gov.tw/privacy), silent on programs; the datasets are published under the Open Government Data License | allowed | open data | 2027-01-02 |
| `data.grid3.org` | GRID3, Columbia University | some paths closed; `Crawl-delay: 60` | not read | allowed | judged on `robots.txt` alone; nothing read; its files stand on ArcGIS hosts | 2026-12-23 |
| `data.humdata.org` | UN OCHA (HDX) | 202 with an empty body, twice | not read | refused | an automated-reader check | 2026-12-23 |
| `data.ibb.gov.tr` | İstanbul Büyükşehir Belediyesi | not reached: timed out twice | not reached | not read | no answer | 2026-12-23 |
| `data.mos.ru` | Open data portal of the Government of Moscow | not reached | not read | refused | unreachable: timed out; its `apidata.mos.ru` too | 2026-12-23 |
| `data.nsw.gov.au` | Government of New South Wales | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`; `ClaudeBot` and other training crawlers closed, a refusal of training | a licence per dataset, mostly CC BY | allowed | our reading is no training; the catalogue API is documented | 2026-12-23 |
| `data.overheid.nl` | Nationaal Dataportaal of the Dutch government | many paths closed, `Crawl-delay: 10`; groups for `ClaudeBot`, `GPTBot`, `CCBot` and other crawlers under `Disallow: /`, a refusal of training | not read: no terms page is linked, and `/disclaimer` answers 404 | allowed | closed paths not read, one page per 10 s; judged on `robots.txt`, whose `*` group holds for `Claude-User` | 2026-12-13 |
| `data.unesco.org` | UNESCO (open-data portal, on Opendatasoft) | some paths closed (`/api/`, the downloads and the feeds closed to every agent but Googlebot; read 2026-10-25) | [bar mining, bar automated access, bar AI use, allow](https://www.unesco.org/en/terms-use) (the portal's terms link; read from a survey's copy of 2026-10-02) | allowed | closed paths not read, and the World Heritage dataset (`whc001`) is behind `/api/`: a survey reads it only through the catalogue's own UNESCO rows (`lookup unesco`, #1981), which the UNESCO run takes from it as a program under ADR-0148 ([its record](global/unesco-world-heritage-list.md)) | 2026-10-25 |
| `datasets.seed.nsw.gov.au` | NSW SEED environmental data portal | answers 202 with no body | not read | refused | a challenge, no page reaches the reader | 2026-12-23 |
| `dataverse.harvard.edu` | Harvard University | 202 with an empty body | not read | not read | one try | 2026-12-23 |
| `datazone.birdlife.org` | BirdLife International | closes `ClaudeBot` only | not read | refused | answers 429 to a program | 2026-12-23 |
| `daten.berlin.de` | Land Berlin | `/search/`, `/core/` and other paths closed; dataset pages open | not read | not read | only robots.txt read | 2026-12-23 |
| `dati.comune.roma.it` | Roma Capitale | `*` under `Disallow: /` | not read | refused | a request here breaks robots.txt | 2026-12-23 |
| `www.dati.gov.it` | AgID | 403 | not read | refused | robots.txt itself is refused | 2026-12-23 |
| `dati.lazio.it` | Regione Lazio | some paths closed, `/api/` among them; Crawl-Delay 10 | not read | not read | only robots.txt read | 2026-12-23 |
| `datos.cdmx.gob.mx` | Ciudad de México | not reached: timed out twice | not reached | not read | no answer | 2026-12-23 |
| `www.datos.gob.ar` | Gobierno de la República Argentina | unreachable (timeout) | not read | refused | unreachable; to be read again | 2026-12-13 |
| `datos.gob.bo` | the state's open data | answers 403 | not read | refused | its `robots.txt` is refused to a program | 2026-12-27 |
| `datos.gob.cl` | Gobierno de Chile | open, `Crawl-Delay: 10` | not read | allowed | one page per 10 s | 2026-12-13 |
| `www.datos.gob.mx` | Gobierno de México | answers 403 | not read | refused | `robots.txt` answers 403; nothing of it read | 2026-12-13 |
| `www.datos.gov.co` | Ministerio de Tecnologías de la Información y las Comunicaciones (Colombia) | some paths closed (browse queries), `Crawl-delay: 1` | a licence per dataset | allowed | closed paths not read | 2026-12-13 |
| `datos.inah.gob.mx` | INAH | some paths closed (Drupal's default) | no licence stated on the datasets read | allowed | closed paths not read | 2026-12-13 |
| `www.datosabiertos.gob.pe` | Presidencia del Consejo de Ministros del Perú | open, `Crawl-delay: 10` | not read | allowed | one page per 10 s; judged on `robots.txt` | 2026-12-13 |
| `www.davidjones.com` | David Jones | some paths closed | not read | refused | a bot wall, not got round | 2026-12-22 |
| `www.dawn.com` | Dawn, newspaper | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `daytrip.com` | Daytrip, a car firm | `ai-input=yes`, `Claude-User` allowed | bars any "robot, spider or other automatic device" | refused | the terms forbid programs | 2026-12-24 |
| `www.dazhongsi.org` | houses of this block | no such host or no answer | not read | refused | not reachable | 2026-12-24 |
| `db.sac.or.th` | Princess Maha Chakri Sirindhorn Anthropology Centre | `Disallow: /` | not read | refused | `robots.txt`. The usual addresses of the terms and the home page of each were asked for once before the file had been judged; the pages were deleted and are cited nowhere | 2026-12-24 |
| `www.dcceew.gov.au` | Australian government | 403 | not read | refused | `robots.txt` itself answers 403 or a challenge | 2026-12-22 |
| `www.dcs.gov.za` | Department of Correctional Services | not reached | not reached | refused | its certificate fails | 2026-12-23 |
| `dda.gov.in` | Delhi Development Authority | no answer | not read | refused | did not answer on this day | 2026-12-23 |
| `www.ddp.or.kr` | Seoul Design Foundation | not read | not read | refused | its certificate fails; not worked around | 2026-12-24 |
| `www.ddr-museum.de` | DDR Museum Berlin GmbH | system paths closed | [silent on automated reading](https://www.ddr-museum.de/en/imprint) | allowed | closed paths not read | 2026-12-22 |
| `de.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open; a few pages, one at a time; closed paths not read | 2026-10-26 |
| `de.wikivoyage.org` | Wikimedia Foundation (Wikivoyage, content under CC BY-SA 4.0) | some paths closed | [allow, limit the rate](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | through the Action API, one request at a time, under Wikimedia's API rules (`/w/` is closed to crawlers, not to that API, ADR-0148); other closed paths not read | 2026-10-02 |
| `www.deccanherald.com` | Deccan Herald, newspaper | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `dedesgroup.com.au` | Dedes Waterfront Group | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `deeparrival.com` | travel guide | open | read: no copying of large portions | refused | its pages carry a hacker's mark, so nothing on them is trusted | 2026-12-24 |
| `delhi.gov.in` | Government of Delhi | 403 | not read | refused | answers 403 to programs | 2026-12-23 |
| `delhi2go.in` | delhi2go, city guide | open; robots.txt and llms.txt welcome Claude | [silent on automated reading](https://delhi2go.in/terms) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `delhiagratourpackages.com` | Experience My India, travel agency | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `delhigpt.in` | DelhiGPT, city guide | open | [bar "scrape the site or chat in bulk"](https://delhigpt.in/terms) | allowed | two pages read, not in bulk; facts only | 2026-12-23 |
| `delhipedia.com` | Delhipedia, city magazine | admin pages closed | silent | not to use | its pages carry an injected gambling banner, so the site looks taken over by somebody; three pages were read before that was seen, no file cites it | 2026-12-23 |
| `delhitourism.gov.in` | Delhi Tourism and Transportation Development Corporation (DTTDC) | none | [silent on automated reading](https://delhitourism.gov.in/dttdc/website-policy.html) | allowed | — | 2026-10-02 |
| `delhiwalks.in` | Delhi Walks, City Explorers | open | [silent on automated reading](https://delhiwalks.in/terms-conditions/) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.demmuseums.com` | DEM Museums, ticket seller | open | none linked | allowed | the home page only, cited nowhere | 2026-12-22 |
| `denizmuzesi.dzkk.tsk.tr` | Turkish Naval Forces, the Naval Museum | unreachable (the name does not resolve) | not read | refused | unreachable; to be read again | 2026-12-23 |
| `denkmaldatenbank.berlin.de` | Landesdenkmalamt Berlin | open to `*` | not read | allowed | one record read | 2026-12-23 |
| `www.denpasarkota.go.id` | Denpasar city | open to `*`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` closed | none seen | allowed | refuses training, not reading; the home page read | 2026-12-22 |
| `depts.washington.edu` | University of Washington (departmental pages; Silk Road Seattle) | some paths closed (`/icons/` and one CV path) | no terms page linked; photo copyright credits only | allowed | — | 2026-10-26 |
| `derkegel.de` | Der Kegel | open to `*` | [silent on automated reading](https://derkegel.de/impressum/) | allowed | nothing bars reading | 2026-12-22 |
| `www.desaseni.com` | Desa Seni | shop paths closed | none seen; the footer has a copyright line | allowed | a few pages read | 2026-12-22 |
| `descendencias.pt` | Descendências, a magazine of the Portuguese abroad | open | its terms bar copying and spreading for other than personal ends without leave; nothing on programs | allowed | a bar on copying is no bar on reading; facts only | 2026-12-24 |
| `www.destinationtnt.com` | Destination Trinidad and Tobago | `*` open; `ClaudeBot`, `anthropic-ai` and `Claude-Web` closed, a refusal of training | answers 403 | refused | every page tried answers 403 | 2027-01-02 |
| `www.detik.com` | detikcom | open | [allow](https://www.detik.com/copyright) | allowed | — | 2026-10-02 |
| `www.deutsche-kinemathek.de` | Stiftung Deutsche Kinemathek | system paths closed | [silent on automated reading](https://www.deutsche-kinemathek.de/en/imprint) | allowed | closed paths not read | 2026-12-22 |
| `deutscheoperberlin.de` | Deutsche Oper Berlin | `/support` closed | [silent on automated reading](https://deutscheoperberlin.de/en_EN/impressum) | allowed | closed path not read | 2026-12-22 |
| `www.deutschlandmuseum.de` | Deutschland Museum DM GmbH | open to `*` | [silent on automated reading](https://www.deutschlandmuseum.de/en/imprint/) | allowed | nothing bars reading | 2026-12-22 |
| `devdanshow.com` | Devdan Show, Bali Nusa Dua Theatre | closes `/admin`, `/booking/checkout`, `/booking/status` and `/api/` only | the footer's links to terms and privacy lead nowhere | allowed | the pages read are open to every program, and the site states no terms | 2026-12-22 |
| `www.devdiscourse.com` | Devdiscourse, news agency | script and image paths closed | [silent](https://www.devdiscourse.com/home/disclaimer) | allowed | facts only | 2026-12-23 |
| `www.dezeen.com` | Dezeen | open, `Crawl-delay: 1` | not read | not read | terms still owed; no page read | 2026-12-23 |
| `www.dezenovevinte.net` | DezenoveVinte, electronic journal 19&20 on the art of the 19th century | no robots.txt (404) | no terms page linked from the home page | allowed | nothing refuses | 2027-01-02 |
| `www.dfat.gov.au` | Australian government | 403 | not read | refused | `robots.txt` itself answers 403 or a challenge | 2026-12-22 |
| `www.dffe.gov.za` | Department of Forestry, Fisheries and the Environment | not read | not read | refused | its certificate fails | 2026-12-23 |
| `www.dha.com.tr` | Demirören News Agency | none (404) | [bar robots and automatic tools](https://www.dha.com.tr/kullanim-kosullari/) | refused | its terms; only the home page and the terms were opened | 2026-12-23 |
| `www.dhlstadium.co.za` | Cape Town Stadium | content signal search=yes, ai-train=no, use=reference; closes ClaudeBot | none found | allowed | drawn by script: the title only | 2026-12-23 |
| `www.dhm.de` | Stiftung Deutsches Historisches Museum | addresses with `id=` and `L=0` closed | [silent on automated reading](https://www.dhm.de/en/imprint/) | allowed | closed paths not read | 2026-12-22 |
| `www.dhowpalace-hotel.com` | Dhow Palace, a hotel | some paths closed | none found at the usual addresses | allowed | closed paths not read; facts only | 2027-01-02 |
| `www.diamondsresorts.com` | Diamonds Resorts, hotels at Nungwi and elsewhere | admin paths closed | not found at the usual addresses | not read | another page tells the same | 2027-01-02 |
| `diariodecuba.com` | Diario de Cuba, newspaper | some paths closed; `Content-Signal: ai-train=yes, search=yes, ai-input=yes` | [bar robots](https://diariodecuba.com/terminos-y-condiciones.html) used "con el fin de obtener [...] información no disponible a través del mismo" | allowed | the clause is of what the site does not offer, and the signal welcomes a model's input; facts only | 2026-12-24 |
| `www.diariodemexico.com` | Diario de México | answers 403 | not read | refused | left | 2026-12-23 |
| `www.diariodigital.com.do` | Diario Digital RD | system paths and some bots closed | none found | allowed | facts only | 2026-12-24 |
| `diariodigitalrd.com` | Diario Digital RD | system paths and some bots closed | none found | allowed | facts only | 2026-12-24 |
| `www.diariolibre.com` | Grupo Diario Libre (Diario Libre, Santo Domingo) | open (`User-agent: *` closes `/xstatic/` only), the same through the fetch tool and to an ordinary client; no usage signal; `/.well-known/tdmrep.json` answers 404 | [bar copying](https://www.diariolibre.com/aviso-legal): II.2 "Se prohíbe expresamente, sin autorización formal de "GDL", modificar, transmitir o usar los contenidos de esta página"; silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; names only recorded | 2026-12-18 |
| `dictionaryofsydney.org` | State Library of New South Wales | 403 | not read | refused | `robots.txt` itself answers 403 or a challenge | 2026-12-22 |
| `www.die-zunft.com` | Zunft AG, Arminiusmarkthalle | none (404) | [silent on automated reading](https://www.die-zunft.com/impressum.html) | allowed | no robots file, nothing bars reading; `arminiusmarkthalle.com` leads here | 2026-12-22 |
| `www.digitalindia.gov.in` | Digital India | 403 | not read | refused | answers 403 to programs | 2026-12-23 |
| `digventures.com` | DigVentures Ltd | some paths closed (`/wp-admin/`, `/team/`, form uploads) | [bar reuse without leave](https://digventures.com/terms-conditions/): "nothing in these terms grants you a right or licence to use the intellectual property owned or controlled by DigVentures"; silent on robots, scraping, mining and AI | allowed | names only recorded; closed paths not read | 2026-10-24 |
| `dilijan.am` | Municipality of Dilijan, by its name | none | home page did not answer | refused | no answer | 2026-12-24 |
| `dilijancity.am` | Town of Dilijan, by its name | answers 403 | not read | refused | turns programs away; no page of it read | 2026-12-24 |
| `dilijanpark.am` | Dilijan National Park, by the name asked for | the name does not exist, with `www.` as without | not read | refused | no site at this address; the address of today not found | 2026-12-24 |
| `www.dineplan.com` | Dineplan | closes `/api/` and `/oauth-bridge` | [bar spiders, crawlers, scrapers and other automated means](https://www.dineplan.com/terms/user) | refused | terms, read after one of its pages; nothing used | 2026-12-23 |
| `discover-burkinafaso.com` | Discover Afrika, a tour operator | `/wp-admin/` closed | [bar copying](https://discover-afrika.com/terms-conditions/): "You agree not to reproduce, duplicate, copy, sell, resell or exploit any part of the Service"; silent on robots, scraping and AI | allowed | a bar on copying is no bar on reading | 2026-12-22 |
| `dimensi.petra.ac.id` | Petra Christian University, a journal | — | not read | refused | 403, a challenge | 2026-12-22 |
| `www.dintaifung.com.tw` | Din Tai Fung, Taiwan | no robots.txt (404) | none found | allowed | the owner's own page; facts only | 2027-01-02 |
| `www.diplomatie.gouv.fr` | French ministry of foreign affairs | Drupal's system paths closed | [legal notice](https://www.diplomatie.gouv.fr/fr/mentions-legales), silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.directoriocubano.info` | Directorio Cubano, news site | open | CC BY-NC-ND, bars reproduction, silent on automated reading | allowed | facts only | 2026-12-24 |
| `disbud.baliprov.go.id` | Dinas Kebudayaan Provinsi Bali, the province's culture office | open (`*` with an empty `Disallow`) | a privacy policy only | allowed | — | 2026-12-22 |
| `discover.moscow` | Discover Moscow, Moscow City Tourism Committee | `anthropic-ai` under `Disallow: /`; `*` open | no terms page linked; the footer puts its materials under CC BY 4.0 | allowed | a refusal of training refuses no reading (#2012) | 2026-10-25 |
| `discover.silkroad-samarkand.com` | Silk Road Samarkand, its map of venues | none | none linked | allowed | two pages read, on the Quran Museum and the list of venues | 2026-12-22 |
| `www.discoverafrica.com` | Discover Africa, a tour operator | service paths closed | forbids "any systematic or automated data collection activities" | refused | the terms forbid automated collection | 2026-12-24 |
| `www.discovergreece.com` | Discover Greece (Visit Greece) | open | [not read](https://www.discovergreece.com/terms-of-use) (answered 403) | refused | the terms page and the article page answer 403 to the fetch tool | 2026-10-25 |
| `www.discovermagazine.com` | Discover Magazine Inc. | some paths closed (`/api/`, `/preview/`, `/test/`) | [bar copying](https://www.discovermagazine.com/page/terms): § 5.7 "You agree not to bypass our robot exclusion headers or other measures we may use to prevent or restrict access" and "you will not copy, reproduce, modify … any content from the Service without our prior written consent" | allowed | the robots clause binds only what `robots.txt` closes; a bar on copying is no bar on reading; closed paths not read | 2026-10-25 |
| `disparda.baliprov.go.id` | Pemerintah Provinsi Bali (Dinas Pariwisata) | open | no terms page linked | allowed | — | 2026-10-02 |
| `disporapar.pontianak.go.id` | Pemerintah Kota Pontianak (Dinas Kepemudaan, Olahraga dan Pariwisata, DISPORAPAR) | none (`/robots.txt` answers 404, to the fetch tool and an ordinary client alike) | no terms page linked | allowed | its `/dev/pariwisata` link answers 404; `/pariwisata` is the list of destinations | 2026-12-17 |
| `www.district.in` | District by Zomato, tickets | account, order and parameter paths closed | the terms page opens only in a browser, not read | allowed | robots.txt leaves event pages open; to be judged again if its terms are read | 2026-12-23 |
| `www.districtsix.co.za` | District Six Museum | open | [Terms](https://www.districtsix.co.za/terms-and-conditions-of-use) | allowed | terms read: they speak of images and quotations, not of programs | 2026-12-23 |
| `distritomunicipal11.gmsantacruz.gob.bo` | the city's district 11, the old centre | open | none found (`/terms` is a 404) | allowed | nothing refuses | 2026-12-27 |
| `divebondi.com.au` | Dive Bondi | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `divessi.com` | SSI, diving schools | closed to all | not read | refused | `robots.txt` | 2026-12-24 |
| `djawanews.com` | Djawa News | some paths closed (`/admin/`) | a privacy policy and media guidelines only | allowed | closed paths not read | 2026-12-22 |
| `dk.com` | Dorling Kindersley Limited (DK), a Shopify storefront | open | [silent on automated reading](https://dk.com/pages/terms-and-conditions) | allowed | — | 2026-10-02 |
| `dkm.gov.uz` | Directorate for building and restoration under the Cabinet of Ministers of Uzbekistan | open | none linked; asks for a link to the source | allowed | one page read, on Dorus Saodat | 2026-12-22 |
| `dl.uc.pt` | the digital library of the University of Coimbra | the certificate fails | not reached | refused | the certificate does not hold | 2026-12-24 |
| `www.dmz.go.kr` | DMZ portal of the state | open | none found | allowed | script page; not used | 2026-12-24 |
| `dmz.paju.go.kr:8443` | City of Paju, DMZ Peace Tour | none | privacy and e-mail notices only | allowed | no term against programs | 2026-12-24 |
| `dmzinsidertour.com` | travel guide, sells tours for a commission | open | read | allowed | - | 2026-12-24 |
| `www.dn.pt` | Diário de Notícias, newspaper | open to this reader | [terms of use](https://www.dn.pt/termos-de-utilizacao), silent on a single reading | allowed | facts only | 2026-12-24 |
| `www.dnaindia.com` | DNA, newspaper | open | bar "any high volume, automated, or electronic means (including, without limitation, robots, spiders, scripts…)" | refused | the terms | 2026-12-23 |
| `www.dnoticias.pt` | Diário de Notícias da Madeira | service paths closed | [bar copying](https://www.dnoticias.pt/legal/termos-e-condicoes/), silent on programs | allowed | facts only | 2026-12-24 |
| `www.dnp.go.th` | Department of National Parks, Thailand | answers with an HTML page | not read | not used | no rules could be read | 2026-12-24 |
| `dobrarfronteiras.com` | Dobrar Fronteiras, a travel blog | service paths and queries closed | a privacy page with no rule for readers | allowed | nothing refuses; facts only | 2026-12-24 |
| `www.doc.govt.nz` | Department of Conservation | some paths closed | copyright page: CC BY 4.0 unless marked otherwise | allowed | closed paths not read; the main source of Auckland's gold | 2026-12-23 |
| `dogonlanguages.info` | Dogon and Bangime Linguistics Project | sitemap only, no rules | no terms read; content CC BY 4.0 | allowed | — | 2026-10-26 |
| `dolmama.am` | Dolmama Restaurant | open | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `dombulgakova.ru` | Bulgakov House theatre-museum | closes `Claude-User` | not read | refused | robots.txt | 2026-12-23 |
| `www.dombulgakova.ru` | Bulgakov House theatre-museum | closes `Claude-User` | not read | refused | robots.txt | 2026-12-23 |
| `dome.mit.edu` | MIT Libraries, Dome | some paths closed | none found at the usual addresses | allowed | closed paths not read; facts only | 2027-01-02 |
| `dominicantoday.com` | Dominican Today | system paths and search closed | only a privacy policy | allowed | facts only | 2026-12-24 |
| `domjp2.pl` | Family Home of John Paul II, Wadowice | none (404) | [list of rules](https://domjp2.pl/regulaminy) and [privacy page](https://domjp2.pl/polityka-prywatnosci), silent on automated reading; all rights reserved | allowed | facts only | 2026-12-24 |
| `www.domusweb.it` | Editoriale Domus | open | not read | refused | the page answered 403 to the fetch tool; nothing read | 2026-12-16 |
| `www.dondeir.com` | Dónde Ir (Grupo Medios) | open | no terms page linked | allowed | — | 2026-10-02 |
| `www.donglaishun.com` | Donglaishun | sends to the home page | not read | refused | its pages do not answer (504) | 2026-12-24 |
| `donskoi.org` | Donskoy Monastery | some paths closed (`/muzej`, `/malyj-sobor`, `/bolshoj-sobor` and others) | all rights reserved, silent on automated reading | allowed | closed paths not read | 2026-12-23 |
| `dosim.ktb.gov.tr` | Ministry of Culture and Tourism | open | none linked | allowed | nothing bars reading | 2026-12-23 |
| `www.dostor.org` | Al-Dostor, Egyptian newspaper | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`; `ClaudeBot` and `Claude-Web` under `Disallow: /`, a refusal of training | no terms page linked | allowed | facts, not text | 2026-12-22 |
| `downloads.unido.org` | UNIDO documents | a check for browsers answers in place of `robots.txt` | not read | refused | no page read | 2027-01-02 |
| `www.downtoearth.org.in` | Down To Earth, environment magazine | everything open | [allow copies for personal use only](https://www.downtoearth.org.in/terms-and-conditions), silent on robots | allowed | one page, facts only; the terms were read after the page | 2026-12-23 |
| `www.doyles.com.au` | Doyles | open | [silent on automated reading](https://www.doyles.com.au/terms-conditions/) | allowed | — | 2026-12-22 |
| `www.dpi.nsw.gov.au` | New South Wales Department of Primary Industries | refused (403) | not read | not read | the site refuses programs | 2026-12-22 |
| `www.dpm.org.cn` | Palace Museum | none (404) | [bar commercial use and altering, silent on automated reading](https://www.dpm.org.cn/bottom/privacy/236341.html) | allowed | facts only | 2026-12-24 |
| `dppp.pontianak.go.id` | the city of Pontianak's office of food, farming and fishery | none (404) | a copyright line and no terms | allowed | nothing refuses | 2026-12-24 |
| `dr1.com` | DR1 | open | those of its forums only, silent on automated reading | allowed | news only; facts only | 2026-12-24 |
| `www.drakenstein.gov.za` | Drakenstein Municipality | open | none linked in what could be read | allowed | robots.txt; the pages are drawn by script, nothing could be read | 2026-12-23 |
| `dtc.delhi.gov.in` | Delhi Transport Corporation | 403 | not read | refused | answers 403 to programs | 2026-12-23 |
| `www.dtpark.com` | Ditan Park | 403 | not read | refused | 403 to programs; no answer on https | 2026-12-24 |
| `www.duckislandicecream.co.nz` | Duck Island Ice Cream | open | a privacy policy only | allowed | nothing refuses | 2026-12-23 |
| `www.dumaexplorer.com` | Duma Explorer, a tour firm | some paths closed | only a [privacy page](https://www.dumaexplorer.com/privacy-policy), silent on automated reading | allowed | closed paths not read; facts only | 2027-01-02 |
| `www.dunya.com` | Dünya, newspaper | some paths closed | [bar copying](https://www.dunya.com/p/kunye) | allowed | a bar on copying is no bar on reading; facts only; closed paths not read | 2026-12-23 |
| `durbanvillewine.co.za` | Durbanville Wine Valley | open | none linked | allowed | robots.txt | 2026-12-23 |
| `dutchreview.com` | DutchReview (no legal entity named) | some paths closed | no terms page linked (privacy policy only) | allowed | — | 2026-10-24 |
| `www.dva.gov.au` | Australian Department of Veterans' Affairs | 403 | not read | refused | the server refuses programs | 2026-12-24 |
| `www.dvidshub.net` | US military media service | open | public domain | allowed | - | 2026-12-24 |
| `dyingtogetin.com` | Dying to Get In, a blog on cemeteries | `/wp-admin/` closed | none found at the usual addresses | allowed | facts only | 2027-01-02 |
| `www.dym.com.cn` | Beijing Dongyue Temple | closes the whole site | not read | refused | robots | 2026-12-24 |
| `dzieje.pl` | Polish History Museum, with PAP | Drupal system paths closed | [terms](https://dzieje.pl/regulamin) and [copyright](https://dzieje.pl/copyright): permitted use only, no copying, database law named; silent on automated reading | allowed | a bar on copying is no bar on reading | 2026-12-24 |
| `dziennikpolski24.pl` | Dziennik Polski (Polska Press) | `ai-train=no`; `ClaudeBot` closed, a refusal of training | [reservation](https://prywatnosc.polskapress.pl/eksploracja-tresci): "nie wyraża zgody na dokonywanie zwielokrotnień w celu eksploracji tekstu i danych, w tym na systematyczne pobieranie treści" | refused | a reservation of text and data mining | 2026-12-24 |
| `www.dzshike.com` | Dazu Rock Carvings Research Institute | none (404) | not read | allowed | the English attraction page redirects to a 404 on `www.dzskyjy.cn`; nothing read | 2026-10-26 |
| `www.e-architect.com` | e-architect | some paths closed (`/wp-admin/`...) | no terms page linked | allowed | closed paths not read | 2026-12-16 |
| `www.e-stat.go.jp` | Statistics Bureau and National Statistics Center, Japan | some paths closed | [allow reuse](https://www.e-stat.go.jp/terms-of-use), also under CC BY; [GIS terms](https://www.e-stat.go.jp/gis-terms) | allowed | closed paths not read; town-block bounds taken from its download | 2026-12-23 |
| `e.vnexpress.net` | VnExpress International (FPT) | open; names `Claude-SearchBot` and `Claude-User` with `Allow: /` | [bar copying](https://e.vnexpress.net/term_of_service.html): "You may not use any VnExpress Content for any other purpose without our prior written approval." Silent on robots, scraping and AI | allowed | a bar on copying is no bar on reading; names only recorded | 2026-10-24 |
| `earthworks.stanford.edu` | Stanford University | some paths closed; Crawl-delay 10 | not read | not read | only robots.txt read | 2026-12-23 |
| `eastafrica.wetlands.org` | Wetlands International | open | none linked | allowed | — | 2026-12-23 |
| `www.eastershow.co.nz` | The Easter Show | some paths closed | on the privacy page: individual, non-business use | allowed | facts only | 2026-12-24 |
| `www.eastershow.com.au` | Sydney Royal Easter Show | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `eastleighvoice.co.ke` | Eastleigh Voice | closes `Claude-User` too | not read | refused | robots.txt | 2026-12-23 |
| `easton.co` | a private blog on Sydney's pubs | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.eastsidegallery-berlin.de` | Künstlerinitiative East Side Gallery e. V. | not reached: the TLS connection fails | not reached | not read | no answer | 2026-12-22 |
| `www.easytravel.co.tz` | Easy Travel, a tour firm | admin and search paths closed | [silent on automated reading](https://www.easytravel.co.tz/terms-and-conditions) | allowed | closed paths not read; facts only | 2027-01-02 |
| `eatatgaggan.com` | - | - | - | refused | dead; the restaurant is at `gaggan.com` | 2026-12-24 |
| `eatbook.sg` | Eatbook, a food guide of Singapore | open | none seen but a privacy page | allowed | two pages read | 2026-12-22 |
| `eatdrinkplay.com` | Eat Drink Play | open | none linked from the pages read | allowed | — | 2026-12-22 |
| `www.eatingthaifood.com` | Eating Thai Food | open | bar copying, silent on programs | allowed | facts only; no page read beyond the terms | 2026-12-24 |
| `eatout.co.za` | Eat Out | open | not read | refused | its venue pages lead to news24.com, which is refused | 2026-12-23 |
| `www.eatout.co.za` | Eat Out | leads to news24 | not read | refused | the address leads to another site | 2026-12-23 |
| `www.eatyourworld.com` | Eat Your World, food guide | admin pages closed | read, see web/terms | not used | no page read | 2026-12-23 |
| `ebooks.denpasartourism.com` | Denpasar city's tourism office | open (comments only, no rule) | none linked | allowed | nothing is closed | 2026-12-22 |
| `ec-patr.org` | the Ecumenical Patriarchate | some paths closed | [silent on automated reading](https://ec-patr.org/terms/) | allowed | closed paths not read | 2026-12-23 |
| `echoboomer.pt` | Echo Boomer | some paths closed | [privacy policy](https://echoboomer.pt/politica-de-privacidade) only | allowed | one article read | 2026-12-24 |
| `www.ecns.cn` | China News Service, English | a few paths closed | [bar reproduction, silent on automated reading](https://www.ecns.cn/privacy-policy.shtml) | allowed | facts only | 2026-12-24 |
| `eco.sapo.pt` | ECO, newspaper | WordPress paths closed | [terms](https://eco.sapo.pt/termos-e-condicoes), silent on a single reading | allowed | facts only | 2026-12-24 |
| `ecobici.cdmx.gob.mx` | Ecobici, Government of Mexico City | closes /wp-admin/ | on the service, silent on automated reading | allowed | | 2026-12-23 |
| `ecoledessables.org` | École des Sables | open | privacy page only | allowed | no terms of use found | 2026-12-24 |
| `ecolur.org` | EcoLur | some paths closed | a line under its pages: no use without naming it; silent on automated reading | allowed | facts only | 2026-12-24 |
| `economictimes.indiatimes.com` | The Economic Times | no rules served | bar robots and scrapers | refused | judged by the terms of `www.indiatimes.com` | 2026-12-23 |
| `www.ecozipadventures.co.nz` | EcoZip Adventures | some paths closed | booking terms, silent on automated reading | allowed | closed paths not read | 2026-12-23 |
| `ecuador.travel` | Ministerio de Turismo del Ecuador ("Página Oficial de Promoción Internacional") | open (`Allow: /`, `/admin/` and `/login/` closed); the same file through the fetch tool | no terms page linked | allowed | closed paths not read; some pages answer the fetch tool with an image instead of text (`/es/quito/`) | 2026-11-04 |
| `www.ecuavisa.com` | Ecuavisa, Ecuador | `User-agent: *` with `Disallow: /`; search crawlers let in by name, `Claude-User` not among them | not read | refused | its robots file closes the site to agents it does not name | 2027-01-02 |
| `www.ecured.cu` | EcuRed (Cuban collaborative encyclopaedia) | none (`/robots.txt` redirects to a missing wiki page, 404) | not read (the disclaimer page linked in the footer answers 404) | allowed | — | 2026-10-26 |
| `edefines.com` | Edefines, guide | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `edenpark.co.nz` | Eden Park Trust | open, the shop's paths closed | a privacy policy only; the usual addresses of terms answer 404 | allowed | nothing refuses | 2026-12-23 |
| `egeac.pt` | EGEAC, the city's culture company | open; a delay of 3 s | [privacy policy](https://egeac.pt/politica-de-privacidade-e-proteccao-de-dados-pessoais/) only | allowed | one request in 3 s; no fact taken | 2026-12-24 |
| `egymonuments.com` | Ministry of Tourism and Antiquities of Egypt, its ticket shop | answers "Request Rejected" | not read | refused | the request for `robots.txt` itself was rejected, so no page was read; ticket prices come from `egymonuments.gov.eg` | 2026-12-22 |
| `egymonuments.gov.eg` | Ministry of Tourism and Antiquities of Egypt | open | [silent on automated reading](https://egymonuments.gov.eg/en/terms-and-conditions); bars reproduction without permission | allowed | facts, not text | 2026-12-22 |
| `egyptian-gazette.com` | The Egyptian Gazette (El Tahrir Printing and Publishing) | the content system's own paths closed | no terms page linked | allowed | — | 2026-12-22 |
| `egyptianmuseumcairo.eg` | Egyptian Museum, Cairo | open | not read | refused | the home page and the masterpieces page answer 403 to the fetch tool | 2026-10-25 |
| `egyptianstreets.com` | Egyptian Streets | no rule | no terms page linked, ethics and privacy pages only | allowed | — | 2026-12-22 |
| `www.egyptindependent.com` | Al-Masry Al-Youm (Egypt Independent) | `/wp/wp-admin/` closed | [silent on automated reading](https://www.egyptindependent.com/copyright/); non-personal or commercial reuse needs permission | allowed | facts, not text | 2026-12-22 |
| `egyptmusic.org` | Egyptian Center for Culture and Art (Makan) | open | [bar reproduction, silent on automated reading](https://egyptmusic.org/terms) | allowed | facts, not text | 2026-12-22 |
| `www.egypttelegraph.com` | Egypt Telegraph | some paths closed | no terms page linked | allowed | nothing counted | 2026-12-22 |
| `www.egypttoday.com` | Egypt Today | open | no terms page linked | allowed | — | 2026-12-22 |
| `eigamura.com` | Uzumasa Eigamura Co., Ltd. (Uzumasa Kyoto Village) | `User-agent: *` / `Allow: /` | not read | allowed | open robots.txt; the park's own page, read once | 2026-12-21 |
| `ejmiatsin.am` | Municipality of Vagharshapat (Etchmiadzin) | none | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `ejmiatsin.mus.am` | Museum of the Mother See, by its name in the directory | not read: the certificate has expired | not read | refused | a certificate that fails is not worked around | 2026-12-24 |
| `ejol.aau.edu.et` | Addis Ababa University, journals | only `/cache/` closed | none linked | allowed | — | 2026-12-23 |
| `eju.tv` | eju!, a news site of Bolivia | service paths closed | privacy only | allowed | nothing refuses | 2026-12-24 |
| `ekepanuku.co.nz` | Eke Panuku Development Auckland | not read | not read | refused | its certificate is of another name | 2026-12-23 |
| `www.ekonomist.com.tr` | Ekonomist, magazine | some paths closed | [bar copying](https://www.ekonomist.com.tr/sayfa/kunye) | allowed | a bar on copying is no bar on reading; facts only; closed paths not read | 2026-12-23 |
| `www.elaljibecomidatipica.com` | El Aljibe, a restaurant | none (404) | none found (`/terms`, `/legal`, `/privacy-policy` are 404s) | allowed | nothing refuses | 2026-12-27 |
| `www.elandcruise.com` | E-Land Cruise | not readable | not read | refused | the certificate fails; robots.txt was asked for seven times and nothing was read | 2026-12-24 |
| `elaragueno.com.ve` | El Aragüeño, a newspaper | 403 | not reached | refused | the site turns the request away | 2026-12-24 |
| `www.elbalad.news` | Sada El-Balad, Egyptian news site | reporter and control paths closed | no terms page linked, a privacy policy only | allowed | facts, not text | 2026-12-22 |
| `www.elcaribe.com.do` | El Caribe, Santo Domingo | answers 403 | not read | refused | unreachable to programs | 2026-12-24 |
| `elceo.com` | EL CEO | closes `blackhole` addresses | none linked on the page read | allowed | facts only; closed addresses not read | 2026-12-23 |
| `www.elcomercio.com` | Grupo El Comercio C.A., Quito | some paths closed (`/search/`, `/wp-json/`) | [bar reproduction for public or commercial ends, silent on automated reading](https://www.elcomercio.com/terminos-y-condiciones/) | allowed | facts only, no text copied | 2027-01-02 |
| `elcomercio.pe` | Empresa Editora El Comercio S.A. | some paths closed | [silent on automated reading](https://elcomercio.pe/terminos-y-condiciones/) | allowed | closed paths not read | 2026-10-02 |
| `elcongresista.mx` | El Congresista | not reached | not read | not read | no answer | 2026-12-23 |
| `www.eldebate.com` | Ediciones Católicos y Vida Pública, S.L.U. (El Debate) | some paths closed | [silent on automated reading](https://www.eldebate.com/aviso-legal.html) | allowed | clause 6.4 bars copying or reusing content without written leave, which recording names is not; closed paths not read | 2026-10-24 |
| `eldeber.com.bo` | EL DEBER, daily of Santa Cruz de la Sierra | some paths closed (`/buscar/`, `/portadas/`, `/service/`, PDFs); no Anthropic agent named; the same file through the fetch tool and as an ordinary client | [bar copying](https://eldeber.com.bo/terminos): clause 4.1, "queda prohibida la reproducción total o parcial, distribución o cualquier otra forma de explotación comercial"; silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; closed paths not read; a few pages, one at a time | 2026-12-17 |
| `eldia.com.do` | El Día, Santo Domingo | system paths closed | none found | allowed | facts only | 2026-12-24 |
| `eldiario.com` | elDiario, a news site of Venezuela | service paths closed | none found | allowed | nothing refuses | 2026-12-24 |
| `www.eldiario.ec` | El Diario EDIASA S.A., Portoviejo | open (`/preview/` closed) | [copies for personal use only, silent on automated reading](https://www.eldiario.ec/terminos-y-condiciones/) | allowed | facts only | 2027-01-02 |
| `eldinero.com.do` | Editorial CM (elDinero) | only `/wp-admin/` closed | [terms](https://eldinero.com.do/condiciones-generales/): any use or processing of the contents, whole or in part, needs written consent | refused | no page of its content read | 2026-12-24 |
| `elevatorworld.com` | Elevator World | WordPress paths closed | [privacy policy](https://elevatorworld.com/privacy-policy) only | allowed | no fact taken | 2026-12-24 |
| `elhijodelcuervo.com.mx`, `www.elhijodelcuervo.com.mx` | El Hijo del Cuervo | closes WordPress system paths | none found | allowed | closed paths not read | 2026-12-23 |
| `elmoro.mx` | Churrería El Moro | closes /wp-admin/ | none found | allowed | closed path not read | 2026-12-23 |
| `www.elnacional.com` | El Nacional, a newspaper of Venezuela | the search closed | has a page of its rules on AI, still owed | not read | terms still owed | 2026-12-24 |
| `elnorte.ec` | Grupo Corporativo El Norte, Ibarra | search, feed and query paths closed | [privacy policy only, silent on automated reading](https://elnorte.ec/politica-de-privacidad/) | allowed | closed paths not read | 2027-01-02 |
| `elnuevodiario.com.do` | Editora El Nuevo Diario | system paths and search closed; `Claude-User` allowed by name | [terms of service](https://elnuevodiario.com.do/condiciones-del-servicio/), silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.elobservador.com.uy` | El Observador (Uruguay) | `/preview/` closed | [terms](https://www.elobservador.com.uy/contenidos/terminos.html): no clause found | allowed | closed paths not read | 2026-12-16 |
| `www.eloriente.com` | El Oriente, news site of Ecuador's Amazon | open | on every page; silent on automated reading, copying needs leave | allowed | facts only | 2027-01-02 |
| `elpais.com` | Ediciones El País (PRISA) | disallows `Claude-User` with the other Anthropic agents (`Disallow: /`) | not read | refused | `robots.txt` disallows `Claude-User`, the agent that reads (`Disallow: /`) | 2026-10-25 |
| `elperuano.pe` | Editora Perú (El Peruano) | some paths closed | no terms page linked | allowed | the news pages are open; the closed paths (`/NormasElperuano/`, `/EdicionDigital/` and others) are not read | 2026-12-21 |
| `elquetzaldemindo.com` | El Quetzal de Mindo, lodge and chocolate maker | Squarespace's file: `ClaudeBot` and `anthropic-ai` in a group with other AI crawlers, a refusal of training; service paths closed | no terms page linked | allowed | closed paths not read | 2027-01-02 |
| `www.elsoldemargarita.com.ve` | El Sol de Margarita, a newspaper of the island | the search closed | none found | allowed | nothing refuses | 2026-12-24 |
| `eltaameer.com` | El Taameer, Egyptian property news site | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`; `ClaudeBot` under `Disallow: /`, a refusal of training | no terms page linked | allowed | facts, not text | 2026-12-22 |
| `www.eltelegrafo.com.ec` | El Telégrafo, Ecuador | `ClaudeBot` closed, a refusal of training; some paths closed | [data policy only, silent on automated reading](https://www.eltelegrafo.com.ec/politica-para-el-tratamiento-de-datos-personales) | allowed | closed paths not read | 2027-01-02 |
| `eltiempo.com.do` | El Tiempo, a paper of the Dominican east | open | none found | allowed | facts only | 2026-12-24 |
| `eltoque.com` | elTOQUE | open to `Claude-User` | not read | refused | the home page answers 403 | 2026-12-24 |
| `www.eluniversal.com` | El Universal, a newspaper of Caracas | open | none found | refused | answered a page request with a wall against programs on 27 December 2026 | 2026-12-27 |
| `www.eluniversal.com.mx` | El Universal | closes everything to `*` | not read | refused | no page read | 2026-12-23 |
| `www.eluniverso.com` | C.A. El Universo, Guayaquil | some paths closed, `Crawl-delay: 10` | [privacy policy only, silent on automated reading](https://www.eluniverso.com/politicas-privacidad/) | allowed | one page every ten seconds | 2027-01-02 |
| `elvenezolanonewspaper.com` | El Venezolano, a newspaper of Venezuelans abroad | open | none found | allowed | nothing refuses | 2026-12-24 |
| `www.elwatannews.com` | El Watan, Egyptian newspaper | open | [personal, non-commercial use, no copying](https://www.elwatannews.com/terms/) | allowed | facts only, never its text; no article was read | 2026-12-22 |
| `emaarskyview.com` | Emaar Sky View | open | [bar robots and automatic tools](https://emaarskyview.com/kurumsal/politikalar/kullanim-kosullari/) | refused | its terms; one page was read before them and is used nowhere | 2026-12-22 |
| `emarketing.hinews.cn` | 南海网 | 403 | not read | refused | 403 to our agent | 2027-01-02 |
| `www.emedia.sn` | E-media | no answer | not read | refused | its certificate failed | 2026-12-24 |
| `emersonspice.com` | Emerson Spice and Emerson on Hurumzi, hotels | open | only a [privacy page](https://emersonspice.com/privacy-policy/), silent on automated reading | allowed | facts only | 2027-01-02 |
| `emersonzanzibar.com` | Emerson Zanzibar | leads to `emersonspice.com` | not read | not read | the hotel's address is `emersonspice.com` | 2027-01-02 |
| `www.emperorsgarden.com.au` | the business of that name | no answer | not read | not read | the address does not answer | 2026-12-22 |
| `www.emporium.co.th` | The Mall Group | WordPress admin closed | privacy only | allowed | facts only | 2026-12-24 |
| `www.emquartier.co.th` | The Mall Group | WordPress admin closed | privacy only | allowed | facts only | 2026-12-24 |
| `en.aravot.am` | Aravot | none | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `en.armradio.am` | Public Radio of Armenia, by its name, in English | answers a challenge (403) | not read | refused | as `armradio.am` | 2026-12-24 |
| `en.bacc.or.th` | - | - | not read | refused | they answer programs with 403 or with a check against robots | 2026-12-24 |
| `en.capitalmuseum.org.cn` | Capital Museum, English | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `en.ceramics.ntpc.gov.tw` | New Taipei City Yingge Ceramics Museum, English pages | open | as `www.ceramics.ntpc.gov.tw` | allowed | facts only | 2027-01-02 |
| `en.chncpa.org` | National Centre for the Performing Arts, English | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `en.chnmuseum.cn` | National Museum of China, English | none (404) | a copyright page, silent on automated reading | allowed | facts only | 2026-12-24 |
| `en.cibercuba.com` | CiberCuba, the English edition | as `www.cibercuba.com` | the same terms as the Spanish edition | allowed | facts only | 2026-12-24 |
| `en.daoinfo.org` | Daoist Studies (wiki) | a Cloudflare content-signal preamble with no signal set and no rules | not read (footer links privacy and disclaimers only) | allowed | — | 2026-10-26 |
| `en.explorehainan.com` | Hainan's department of tourism | `*`: allows `/en/knowledge/`, closes `/knowledge-admin` and `/hnlycms/web` | no terms page linked from the home page | allowed | facts only | 2027-01-02 |
| `en.fergana.agency` | Fergana News Agency | open but for a query parameter | no terms page linked | allowed | one article read, on Shahrisabz | 2026-12-22 |
| `en.grandcarnavaldedakar.com` | Grand Carnaval de Dakar | open; allows search, answers and training; delay of 10 | none found | allowed | nothing refuses | 2026-12-24 |
| `en.linfamily.ntpc.gov.tw` | The Lin Family Mansion and Garden, English pages | open | as `www.linfamily.ntpc.gov.tw` | allowed | facts only | 2027-01-02 |
| `en.majalla.com` | Al Majalla | some paths closed | [bar copying, silent on automated reading](https://en.majalla.com/node/46076/terms-and-conditions) | allowed | facts, not text | 2026-12-22 |
| `en.mgronline.com` | MGR Online International | open; `ai-train=no`, `ai-input=yes` | privacy policy only | allowed | facts only | 2026-12-24 |
| `en.people.cn` | People's Daily Online | some paths closed | not read | not read | terms still owed; no page read | 2026-12-23 |
| `en.thairath.co.th` | Thairath | open | bar commercial copying | allowed | facts only; not cited | 2026-12-24 |
| `en.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | the terms bar only "automated uses of the Project Websites that are abusive or disruptive of the services" and "placing an undue burden"; `/w/` and special pages closed to every agent, articles open; a few pages, one at a time; closed paths not read | 2026-10-24 |
| `en.wikivoyage.org` | Wikimedia Foundation (Wikivoyage, content under CC BY-SA 4.0) | some paths closed | [allow, limit the rate](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | through the Action API, one request at a time, under Wikimedia's API rules (`/w/` is closed to crawlers, not to that API, ADR-0148); other closed paths not read | 2026-10-02 |
| `en.yna.co.kr` | Yonhap News Agency | opens `/view/AEN…` to `Claude-User` by name (30 November 2026), closes the rest of `/view/`, the search and `/web/`; bars `anthropic-ai` and other training crawlers | [bar copying, storing and distributing without leave](https://en.yna.co.kr/aboutus/copyright); silent on robots and AI | allowed | a fact is read, no text is copied; only `/view/AEN…` pages | 2026-12-24 |
| `web.ena.et` | not known | does not resolve | not read | refused | no answer; the agency is at `www.ena.et` | 2026-12-23 |
| `www.ena.et` | Ethiopian News Agency | open | the terms address answers 404 | allowed | — | 2026-12-23 |
| `www.enca.com` | eNCA | open | none linked on the page read | allowed | robots.txt | 2026-12-23 |
| `www.encirclephotos.com` | Encircle Photos, a photographer's site | open to all but `GPTBot` | a copyright note, silent on automated reading | allowed | facts only, no pictures | 2026-12-24 |
| `encyclocraftsapr.com` | Encyclopedia of crafts, Asia-Pacific | open | one copy for personal, non-commercial viewing | allowed | silent on programs; the page wanted is gone, nothing used | 2026-12-24 |
| `encyclopedia.am` | encyclopedia.am | `*` under `Disallow: /` | not read | refused | closed to every agent not named | 2026-12-24 |
| `encyklopedia.pwn.pl` | PWN Encyclopaedia | every address answers "Serwis Nieaktywny" | *not read* | refused | the service is switched off | 2026-12-24 |
| `encykorea.aks.ac.kr` | Encyclopedia of Korean Culture (Academy of Korean Studies) | search, writers' and hashtag paths closed | [free use of its articles' text, source named](https://encykorea.aks.ac.kr/Guide/ContentUse); silent on automated reading | allowed | articles by their number; pictures without the KOGL mark need leave | 2026-12-24 |
| `energylandia.pl` | Energylandia | admin, search and author paths closed | [park rules](https://energylandia.pl/regulamin-parku/) and [privacy page](https://energylandia.pl/files/MARKETING/Energylandia_Polityka_Prywatnosci_Strony.pdf), silent on automated reading | allowed | facts only | 2026-12-24 |
| `eng.taiwan.net.tw` | Tourism Administration, Ministry of Transportation and Communications, Taiwan (footer: "Copyright ©2019 Tourism Administration, M.O.T.C. Republic of China (Taiwan)") | none (`/robots.txt` answers an error page that holds no rules) | [bar copying](https://eng.taiwan.net.tw/m1.aspx?sNo=0042571): its images carry "one-time use rights" and "Please do not publicly disseminate Tourism Administration materials before obtaining official authorization"; silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; names only recorded; it and the Chinese edition (`www.taiwan.net.tw`) are one publisher's pages and count once | 2026-12-16 |
| `engenharia360.com` | — | training groups only | not read | allowed | its list ranks places by Instagram mentions, a popularity measure, not an editorial pick: not counted as a calibration source | 2026-12-16 |
| `english.aawsat.com` | Asharq Al-Awsat, newspaper | open | silent on automated reading | allowed | nothing bars reading; cited nowhere | 2026-12-22 |
| `english.ahram.org.eg` | Ahram Online (Al-Ahram) | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`; `ClaudeBot` and `anthropic-ai` with other AI crawlers under `Disallow: /`, a refusal of training | not read | refused | the home page answers 403 | 2026-12-22 |
| `english.beijing.gov.cn` | Beijing Municipal People's Government (English portal) | open (`User-agent: *` closes `/sd` only) | no terms page linked (the parks page shows no legal footer) | allowed | — | 2026-11-03 |
| `english.ftvnews.com.tw` | Formosa TV News, English | the name has no address | not read | refused | unreachable | 2027-01-02 |
| `english.gg.go.kr` | Gyeonggi Provincial Government | some paths closed (WordPress admin, search) | [re-use with credit](https://english.gg.go.kr/blog/daily-news/3252/): content "may be re-used/re-distributed only if the original source is appropriately credited"; no terms page linked | allowed | closed paths not read | 2026-10-26 |
| `english.gondola.taipei` | Maokong Gondola, English pages | none (404) | as `www.gondola.taipei` | allowed | nothing refuses | 2027-01-02 |
| `english.gov.taipei` | Taipei City Government, English pages | none (404) | [privacy and security policy](https://english.gov.taipei/News_Content.aspx?n=4E3FA84AC9A12D24&sms=5E019B60E5224755&s=84783B1599229CC2), with a declaration on open access to government data; silent on programs | allowed | its declaration | 2027-01-02 |
| `english.khs.go.kr` | Korea Heritage Service | open | none linked; its [Korean site's](https://www.khs.go.kr/html/HtmlPage.do?pg=/guide/copyright.jsp&mn=NS_08_03) give the open licence KOGL, source named; silent on automated reading | allowed | what bears no KOGL mark asks leave to be used: facts only | 2026-12-24 |
| `english.knps.or.kr` | Korea National Park Service | time out | not read | refused | unreachable | 2026-12-24 |
| `english.news.cn` | Xinhua, English | none (404) | none linked but an About page | allowed | facts only | 2026-12-24 |
| `english.president.gov.tw` | Office of the President, Taiwan, English pages | open | [privacy and security policies](https://english.president.gov.tw/Page/16), with the government's open information announcement | allowed | its announcement | 2027-01-02 |
| `english.udayavani.com` | Udayavani | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `english.visitbeijing.com.cn` | Beijing Municipal Bureau of Culture and Tourism | disallows every agent | no terms page linked | refused | `robots.txt` disallows every agent | 2026-10-02 |
| `english.visitkorea.or.kr` | Korea Tourism Organization (VISITKOREA) | `/totalSearch/search.do` closed | [bar commercial use, ask consent for other use of its materials](https://english.visitkorea.or.kr/svc/contents/contentsView.do?vcontsId=1593523&menuSn=403) (of 18 September 2026); silent on automated reading | allowed | a fact is read, no text is copied | 2026-12-24 |
| `english.visitseoul.net` | Seoul Tourism Organization (Visit Seoul; footer "© 2026 Seoul Tourism Organization") | some paths closed (`User-agent: *` closes `/member/`, `/admin/`, `/search*`); the same file to the fetch tool and to an ordinary client; no usage signal; `/.well-known/tdmrep.json` 404 | no terms page linked (the footer links only the [privacy statement](https://www.sto.or.kr/english/privacy)) | allowed | closed paths not read; no terms page to bar reading | 2026-11-04 |
| `english.zoo.gov.taipei` | Taipei Zoo, English pages | none (404) | as `www.zoo.gov.taipei` | allowed | nothing refuses | 2027-01-02 |
| `www.enidhi.net` | eNidhi India, a travel blog | open | none linked | allowed | one traveller's visit, used for a year | 2026-12-22 |
| `www.enjoyillinois.com` | Illinois Office of Tourism | some paths closed (`/admin`, `/search/`) | no terms page linked (privacy policy only) | allowed | closed paths not read | 2026-12-16 |
| `www.enmoretheatre.com.au` | Enmore Theatre | some paths closed; a delay of 10 s | the page linked answers 404 | allowed | closed paths not read | 2026-12-22 |
| `www.enperu.org` | Enperu | open | no terms page linked | allowed | — | 2026-10-02 |
| `www.enqueteplus.com` | EnQuête+ | some paths closed; delay of 10 seconds | none found | allowed | keep the delay; facts only | 2026-12-24 |
| `enrouteindianhistory.com` | Enroute Indian History, walks and articles | open | silent | allowed | nothing bars reading; facts only | 2026-12-23 |
| `enterpriseam.com` | Enterprise (Enterprise Ventures LLC) | open | no terms page linked | allowed | — | 2026-12-22 |
| `www.entertainmentquarter.com.au` | Entertainment Quarter (Carsingha) | none (a web page answers) | [personal use, silent on automated reading](https://www.entertainmentquarter.com.au/terms-of-use/) | allowed | — | 2026-12-22 |
| `www.entoto-natural-park.org` | a private site on the park | `/search` closed | [disclaimer](https://www.entoto-natural-park.org/2018/04/disclaimer.html) silent on automated reading | allowed | not the park's official site | 2026-12-23 |
| `env.am` | Ministry of Environment, by its name | not read: a self-signed certificate, with `www.` as without | not read | refused | a certificate that fails is not worked around | 2026-12-24 |
| `www.environment.nsw.gov.au` | New South Wales government | some paths closed | [silent on automated reading](https://www.environment.nsw.gov.au/copyright) | allowed | closed paths not read; `apps.environment.nsw.gov.au` is another site, refused | 2026-12-22 |
| `www.environment.sa.gov.au` | Department for Environment and Water, Government of South Australia | not read (terms page only) | [silent on automated reading](https://www.environment.sa.gov.au/copyright) | allowed | — | 2026-10-26 |
| `eotcmk.org` | Mahibere Kidusan, Ethiopian Orthodox Church | none (404) | none linked | allowed | — | 2026-12-23 |
| `www.epal.pt` | EPAL, the Water Museum's owner | 403 | not read | refused | its door | 2026-12-24 |
| `www.epmmop.gob.ec` | EPMMOP, Quito's public works company | times out | not read | refused | its robots file cannot be reached | 2027-01-02 |
| `eprints.whiterose.ac.uk` | White Rose Research Online | `/cgi/` closed, `Crawl-delay: 10` | not read | allowed | ten seconds between pages; closed paths not read | 2027-01-02 |
| `www.eqmoorepark.com.au` | Entertainment Quarter | not reached | not read | refused | no answer; `www.entertainmentquarter.com.au` is the precinct's site | 2026-12-22 |
| `www.erawanmuseum.com` | The Erawan Museum | `/wp-admin/` and shop paths closed | [rules for tickets and visitors](https://www.erawanmuseum.com/terms-of-service), silent on programs | allowed | facts only | 2026-12-24 |
| `erebuni.am` | Erebuni Museum, by the name asked for | the name does not exist, with `www.` as without | not read | refused | no site at this address; the address of today not found | 2026-12-24 |
| `www.erih.net` | — | answers 403 | not read | refused | robots.txt and the page read answer 403 to the fetch tool | 2026-10-24 |
| `es.mongabay.com` | Mongabay Latam | open, `Crawl-delay: 10` | its terms link answers 404 | allowed | one page every ten seconds | 2027-01-02 |
| `es.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open; a few pages, one at a time; closed paths not read | 2026-10-26 |
| `esapqa.capetown.gov.za` | City of Cape Town, map server of the open data portal | 503 | not reached | not read | answered 503 to five tries over the day | 2026-12-23 |
| `escapadas.mexicodesconocido.com.mx` | México Desconocido (g21 Comunicación) | open | no terms page linked | allowed | — | 2026-10-02 |
| `escs.am` | Ministry of Education, Science, Culture and Sport | no answer in 25 seconds, with `www.` as without | not read | refused | did not answer on this day | 2026-12-24 |
| `www.espncricinfo.com` | ESPNcricinfo | answers 403 | not read | refused | `robots.txt` answers 403 | 2027-01-02 |
| `estudogeral.uc.pt` | the University of Coimbra's repository | a redirect loop | not reached | refused | the site did not answer | 2026-12-24 |
| `www.et.emb-japan.go.jp` | Embassy of Japan | answers 403 | not read | refused | the site refuses programs | 2026-12-23 |
| `et.usembassy.gov` | US Embassy in Ethiopia | answers 403 | not read | refused | the site refuses programs | 2026-12-23 |
| `etd.aau.edu.et` | Addis Ababa University, theses | no answer | not read | refused | no answer | 2026-12-23 |
| `ethiomuseum.org` | not known | does not resolve | not read | refused | no answer | 2026-12-23 |
| `ethiopiancrown.org` | Crown Council of Ethiopia | `/wp-admin/` closed | no terms page linked | allowed | — | 2026-12-23 |
| `www.ethiopianquadrants.com` | Ethiopian Quadrants | open | silent on automated reading | allowed | nothing used | 2026-12-23 |
| `ethiopianrun.org` | Great Ethiopian Run | open | none found | allowed | — | 2026-12-23 |
| `ethiosports.com` | Ethiosports | TLS error | not read | refused | no answer | 2026-12-23 |
| `etientrotamundos.com` | EtienTrotamundos, a travel blog | service paths closed | privacy and cookies only | allowed | nothing refuses | 2026-12-24 |
| `etnomuzeum.eu` | Ethnographic Museum in Kraków | none (404) | [privacy page](https://etnomuzeum.eu/polityka-prywatnosci), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `etrain.info` | eTrain, railway timetables | open | silent (disclaimer) | allowed | nothing bars reading; facts only; one page read | 2026-12-23 |
| `eturbonews.com` | eTurboNews | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `www.etvbharat.com` | ETV Bharat | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `eurasia.travel` | Eurasia.travel | open but for the admin | no terms page linked | allowed | one page read, on the Siab Bazaar | 2026-12-22 |
| `eurasianet.org` | Eurasianet | reading open; `Content-Signal: ai-train=no`; closed to training robots | privacy page: silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.euronews.com` | Euronews | some paths closed | [personal use; silent on automated reading](https://www.euronews.com/terms-and-conditions) | allowed | two articles read, on the Imam al-Bukhari complex | 2026-12-22 |
| `www.europe.anglican.org` | the Diocese in Europe | open | silent on automated reading | allowed | nothing bars reading; cited nowhere | 2026-12-22 |
| `www.europeanwaterways.com` | European Waterways Ltd | open | [silent on automated reading](https://www.europeanwaterways.com/information/terms-and-conditions/) | allowed | the full conditions are PDFs linked from the terms page and were not read | 2026-10-24 |
| `www.evaneos.fr` | Evaneos (a travel marketplace of local agencies) | some paths closed (`/*/lieu/`, itinerary, quote and API paths, and a list of country paths; `/mali/` open); no Anthropic agent named; the same through the fetch tool and to an ordinary client | [bar copying](https://www.evaneos.fr/infos-legales/conditions-generales-d-utilisation/): art. 3, "il est strictement interdit de reproduire, copier, transmettre, redistribuer, rééditer des Contenus"; art. 2 bars "toute extraction et/ou réutilisation d'une partie qualitativement ou quantitativement substantielle" of its database; silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading, and the bar on extraction is the database right over a substantial part, which a few names from one page are not (`www.worldtravelguide.net` bars any part); closed paths not read | 2026-12-18 |
| `eve.fcsh.unl.pt` | e-VE, Dictionary of Early Modern Portuguese Expansion's site at NOVA FCSH, Lisbon | service paths closed | none (404 at the usual addresses) | allowed | nothing refuses; facts only | 2026-12-24 |
| `evendo.com` | Evendo | `Claude-User` allowed, `/participation/` closed, `ai-input=yes` | no terms page linked, a privacy page only | allowed | weak on history: machine-made praise; a listing and a pin only | 2026-12-22 |
| `www.eventcinemas.com.au` | Event Cinemas | some paths closed | bar automated reading | refused | the terms | 2026-12-22 |
| `www.eventfinda.com.au` | Eventfinda | not reached | not read | refused | answers 202 with an empty page | 2026-12-22 |
| `eventhub.am` | EventHub | open to assistants, `/api/` and checkout closed | terms: silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.everland.com` | Samsung C&T | open | not read: shown by a script only | not read | no page read | 2026-12-24 |
| `everything-everywhere.com` | Everything Everywhere (a personal travel site; no legal entity named) | some paths closed (`/wp-admin/` only) | no terms page linked (the page links no terms, disclaimer or privacy page) | allowed | read; not counted (one traveller's personal ranking) | 2026-10-24 |
| `evnreport.com` | EVN Report | none | editorial policy: silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.evt.com` | EVT | open | none on reading | allowed | nothing bars a reader | 2026-12-22 |
| `www.ewha.ac.kr` | Ewha Womans University | open | privacy only | allowed | - | 2026-12-24 |
| `www.ewn.co.za` | Eyewitness News | closes ClaudeBot and other AI crawlers; open to others | none found | allowed | our own agent is not among the closed | 2026-12-23 |
| `ex.chinadaily.com.cn` | China Daily, partners' pages | none (404) | those of `www.chinadaily.com.cn` | allowed | facts only | 2027-01-02 |
| `www.excelenciascuba.com` | Grupo Excelencias (Caribe News Digital) | open | no terms page linked | allowed | — | 2026-10-02 |
| `www.excelsior.com.mx` | Excélsior | open | bar robots that send more requests than a person | not read | left alone | 2026-12-23 |
| `executivedigest.sapo.pt` | Executive Digest, a business magazine (Multipublicações) | service paths closed | its terms forbid to "criar ou lançar quaisquer programas ou scripts para captar, indexar, recolher ou, de qualquer outra forma, extrair conteúdos" | refused | the terms bar scripts that collect or extract content | 2026-12-24 |
| `www.exoticca.com` | Exoticca Travel US, Inc. (Pangealand, S.L.) | open | [silent on automated reading](https://www.exoticca.com/us/terms-and-conditions) | allowed | — (the bridges page was fetched before the terms were read; the terms, read afterwards, are silent, so the reading stands) | 2026-10-24 |
| `expansion.mx` | Expansión | open | bar screen scraping and copying of the database | refused | only the terms were read | 2026-12-23 |
| `www.expedia.com` | Expedia | some paths closed | 429 at each of the usual addresses | refused | the site refuses programs | 2027-01-02 |
| `experience.tripster.ru` | TRIPSGO PORTAL L.L.C. (Tripster) | some paths closed; no Anthropic agent named | [bar extraction](https://experience.tripster.ru/about/terms/), clause 4.2: "Запрещается извлечение любых данных с сайта (парсинг) без письменного согласия Владельца Платформы" | refused | terms bar extracting data (parsing) save with the owner's written leave, and `robots.txt` names no Anthropic agent, so there is no leave; its fountain list is not counted (its HTML was fetched once to find the terms link; no name was read) | 2026-10-24 |
| `www.experienceegypt.eg` | Egyptian Tourism Authority (Experience Egypt) | open | no terms page linked | allowed | — | 2026-10-02 |
| `www.experienceoz.com.au` | Experience Oz | not read: 405 | not read | refused | answers 405 to a program | 2026-12-23 |
| `experitour.com` | Experitour, sales of tours | no answer (a timeout, then error 522) | not read | refused | no answer | 2026-12-24 |
| `expert.ru` | Expert, news | some paths closed | `/condition-use/`, silent on programs | allowed | closed paths not read | 2026-12-23 |
| `www.expertafrica.com` | Expert Africa, a tour firm | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`; agents that gather for training closed | only a [privacy page](https://www.expertafrica.com/privacy-policy), silent on automated reading | allowed | a refusal of training refuses no reading; facts only | 2027-01-02 |
| `www.expique.com` | Expique | open, `Crawl-delay: 10` | terms of booking only | allowed | facts only, ten seconds between requests | 2026-12-24 |
| `www.explore.com` | Static Media Inc. | open | [silent on automated reading](https://www.static.com/terms) ("You may not obtain or attempt to obtain any materials or information through any means not intentionally made available": a public article page is made available) | allowed | — | 2026-10-24 |
| `www.exploregroup.co.nz` | Explore Group | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | silent on automated reading | allowed | read for reference, not for training | 2026-12-23 |
| `www.explorehainan.com` | Hainan's department of tourism | the same file as `en.explorehainan.com` | no terms page linked from the home page | allowed | facts only | 2027-01-02 |
| `www.expopark.taipei` | Taipei Expo Park (花博公園) | no robots.txt (404) | privacy page read: no clause against programs | allowed | the owner's own page; facts only | 2027-01-02 |
| `www.expreso.ec` | Diario Expreso (Gráficos Nacionales S.A.), Ecuador | some paths closed (`/search`, `/hemeroteca/`); names `ClaudeBot`, `Claude-Web` and `anthropic-ai` and allows them | no terms page found; the footer bars passing the information on to others | allowed | facts only, closed paths not read | 2027-01-02 |
| `expresso.pt` | Expresso, newspaper | closes `Claude-User` | not read | refused | its `robots.txt` | 2026-12-24 |
| `www.extra.ec` | Diario Extra (Gráficos Nacionales S.A.), Ecuador | some paths closed (`/search`, `/hemeroteca/`); `anthropic-ai` in a group with other crawlers, a refusal of training | [a privacy policy only](https://www.extra.ec/politica/); the footer bars passing the information on to others | allowed | facts only, closed paths not read | 2027-01-02 |
| `extranet.inao.gouv.fr` | INAO, France | timed out | not read | refused | no answer to robots.txt | 2026-12-24 |
| `extraordinaryjourneys.com` | Extraordinary Journeys | `*` closes `/ai-about-us.txt`; groups for `ClaudeBot`, `Claude-User` and `Claude-SearchBot` hold only `Allow: /ai-about-us.txt`, which closes nothing | not read | allowed | judged on `robots.txt` alone; nothing of it read | 2026-12-18 |
| `fa.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open; a few pages, one at a time; closed paths not read | 2026-10-26 |
| `fa.wikivoyage.org` | Wikimedia Foundation (Wikivoyage, content under CC BY-SA 4.0) | some paths closed | [allow, limit the rate](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | through the Action API, one request at a time, under Wikimedia's API rules (`/w/` is closed to crawlers, not to that API, ADR-0148); other closed paths not read | 2026-10-02 |
| `fabsydneyflashbacks.blogspot.com` | a private blog on Sydney's past | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.fairfieldcity.nsw.gov.au` | Fairfield City Council | some paths closed | [silent on automated reading](https://www.fairfieldcity.nsw.gov.au/Site-Footer/Sub-Footer-Links/Terms-and-Disclaimer) | allowed | closed paths not read | 2026-12-22 |
| `www.fairview.co.za` | Fairview | open | bar robots and other automatic means | refused | terms, read after its home page; nothing used | 2026-12-23 |
| `falsebayecho.co.za` | False Bay Echo | Claude-User allowed | not reached | allowed | articles are drawn by script or answer 404 | 2026-12-23 |
| `fanabc.com` | Fana Media Corporation | open | no terms page linked | allowed | the same site as `www.fanabc.com` | 2026-12-23 |
| `www.fanabc.com` | Fana Media Corporation | open | no terms page linked | allowed | the older host of `www.fanamc.com` | 2026-12-23 |
| `www.fanamc.com` | Fana Media Corporation | open | no terms page linked | allowed | — | 2026-12-23 |
| `farandwild.travel` | Far and Wild Travel, a tour firm | some paths closed | none found at the usual addresses | allowed | facts only | 2026-12-24 |
| `www.farrells.com` | Farrells | redirects | not read | not used | no page read | 2026-12-24 |
| `fastestknowntime.com` | Outside Interactive, Inc. | some paths closed (Drupal's default) | not read (they are on the publisher's own site) | not read | not needed | 2027-01-02 |
| `fasvs.pt` | Fundação Arpad Szenes – Vieira da Silva | open | the shop's terms, bar reproduction | allowed | facts only | 2026-12-24 |
| `www.fatima.pt` | Sanctuary of Fátima | admin and app paths closed | reserve copying, silent on reading | allowed | facts only; closed paths not read | 2026-12-24 |
| `fatmarathoner.com` | Fat Marathoner | open | none read | not read | terms still owed; no page read | 2026-12-23 |
| `www.faustyna.pl` | Congregation of the Sisters of Our Lady of Mercy | nothing closed | [privacy page](https://www.faustyna.pl/zmbm/polityka-prywatnosci/), silent on automated reading; no terms of use found | allowed | pages under `/zmbm/`; the root answers an empty page | 2026-12-24 |
| `fbinter.stadt-berlin.de` | Land Berlin | none (404) | not read | not read | not used; `gdi.berlin.de` holds the services | 2026-12-23 |
| `www.featherdale.com.au` | Featherdale Sydney Wildlife Park | shop paths closed; `Content-Signal: search=yes,ai-train=no,use=reference` | [a disclaimer, silent on automated reading](https://www.featherdale.com.au/disclaimer/) | allowed | only training is barred | 2026-12-22 |
| `fed.dcceew.gov.au` | Australian Department of Climate Change, Energy, the Environment and Water | some paths closed; `Crawl-delay: 60` | not read | allowed | judged on `robots.txt` alone; one page a minute; nothing read | 2026-12-23 |
| `www.feinkost-kaefer.de` | Käfer | shop paths closed | [silent on automated reading](https://www.feinkost-kaefer.de/pages/impressum) | allowed | closed paths not read; used in no file | 2026-12-22 |
| `felonsbrewingco.com.au` | Felons Brewing Co | some paths closed | none linked from the pages read | allowed | the robots file also asks agents to have their user install a program from `shop.com`; not followed | 2026-12-22 |
| `fendika.org` | Fendika Cultural Center | some paths closed, for `anthropic-ai` too | none linked | allowed | closed paths not read | 2026-12-23 |
| `www.fenerbahce.org` | Fenerbahçe SK | some paths closed | not read | refused | pages answer 403 | 2026-12-23 |
| `www.feribotseferleri.com.tr` | a private ferry timetable site | open | [bar automated collection](https://www.feribotseferleri.com.tr/kullanim-kosullari) (§ 4: scraping, bots) | refused | its terms; two pages were fetched before them, then deleted | 2026-12-22 |
| `fespaco.bf` | FESPACO, the film festival of Ouagadougou | `/wp-admin/` closed | no terms page linked | allowed | one file read, the programme of the festival's days in Bobo-Dioulasso in 2025 | 2026-12-22 |
| `fest.moscowfilmfestival.ru` | Moscow International Film Festival | a few pages and `/tilda/` paths closed | a privacy policy only | allowed | closed paths not read | 2026-12-23 |
| `festival-of-lights.de` | Festival of Lights | open to `*` | [silent on automated reading](https://festival-of-lights.de/en/imprint/) | allowed | nothing bars reading | 2026-12-22 |
| `festivalesapac.com` | APAC, the keeper of the baroque music and theatre festivals of Santa Cruz | service paths closed | a copyright line | allowed | nothing refuses | 2026-12-24 |
| `www.fetedelamusique.de` | Fête de la Musique Berlin | system paths closed; many named bots closed whole | [silent on automated reading](https://www.fetedelamusique.de/impressum/) | allowed | our client is none of the named bots | 2026-12-22 |
| `www.fexpocruz.com.bo` | Fexpocruz, the keeper of the fairground | names a sitemap only | none found (`/terms`, `/legal`, `/privacy-policy` are 404s) | allowed | nothing refuses | 2026-12-27 |
| `fez-berlin.de` | FEZ-Berlin (KJfz-L-gBmbH) | system paths closed; many named bots closed whole | [silent on automated reading](https://fez-berlin.de/impressum) | allowed | our client is none of the named bots; closed paths not read | 2026-12-22 |
| `ficeda.com.mx` | Fideicomiso Central de Abasto | closes /wp-admin/ | none found | allowed | closed path not read | 2026-12-23 |
| `fieldmaps.io` | FieldMaps | open; comments carry content signals only | data ODbL, mixed with OpenStreetMap | allowed | about page read; data not used | 2026-12-23 |
| `figshare.com` | Figshare | 202 with an empty body | not read | not read | one try | 2026-12-23 |
| `filharmoniakrakow.pl` | Kraków Philharmonic | none (404) | [terms](https://filharmoniakrakow.pl/public/o-nas/rodo/regulamin-korzystania-z-serwisu/) (personal data, cookies), silent on automated reading; all rights reserved | allowed | facts only | 2026-12-24 |
| `film.iksv.org` | İKSV | open | none linked, only the festival's rules | allowed | nothing bars reading | 2026-12-23 |
| `www.filmmuseum-potsdam.de` | Filmmuseum Potsdam | `/admin/` and `/media/` closed | [silent on automated reading](https://www.filmmuseum-potsdam.de/impressum.html) | allowed | closed paths not read | 2026-12-22 |
| `www.filmpark-babelsberg.de` | Filmpark Babelsberg GmbH | open to `*` | [silent on automated reading](https://www.filmpark-babelsberg.de/impressum); copies "nur für den privaten, nicht kommerziellen Gebrauch" | allowed | nothing bars reading; facts are taken, no text or picture | 2026-12-22 |
| `www.financialafrik.com` |  | read | not read | not read | only robots.txt read; no page opened | 2026-12-24 |
| `www.findagrave.com` | Find a Grave | disallows `Claude-User` with the other Anthropic agents (`Disallow: /`) | not read | refused | `robots.txt` disallows `Claude-User`, the agent that reads (`Disallow: /`) | 2026-10-25 |
| `findarmenia.com` | Find Armenia | some paths closed | terms: silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.finearts.go.th` | Fine Arts Department | open | [website policy](https://www.finearts.go.th/main/categorie/website-policy) and [disclaimer](https://www.finearts.go.th/main/categorie/disclaimer), silent on programs | allowed | facts only | 2026-12-24 |
| `finnsbeachclub.com` | Finns Beach Club | open but for system paths | none seen but a privacy page | allowed | two pages read; `/about` is an error page | 2026-12-22 |
| `www.first-thursdays.co.za` | First Thursdays | closes nothing | none found | allowed | robots.txt | 2026-12-23 |
| `fish.gov.au` | Status of Australian Fish Stocks | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `www.fisheries.nsw.gov.au` | New South Wales fisheries | no answer | not read | not read | — | 2026-12-22 |
| `fishingbooker.com` | FishingBooker, Inc. | charter pages open | [bar "scraping" and faster than human robots](https://fishingbooker.com/terms/general_terms) | refused | terms, read after five pages; nothing of it is used | 2026-12-23 |
| `www.flanders.org.za` | Flanders' representation in South Africa | service paths closed | none found | allowed | nothing refuses; facts only | 2026-12-24 |
| `www.flohmarktimmauerpark.de` | Flohmarkt im Mauerpark | not reached: the TLS connection fails | not reached | not read | no answer | 2026-12-22 |
| `flotilia-radisson.ru` | a seller of river trips | not reached | not read | refused | unreachable: its certificate is another host's | 2026-12-23 |
| `www.flypgs.com` | Pegasus Hava Taşımacılığı A.Ş. (Pegasus Airlines) | open | not read | allowed | — | 2026-10-02 |
| `fmdss.forest.rajasthan.gov.in` | Rajasthan forest bookings | no answer | not read | refused | no page could be opened in December 2026 | 2026-12-23 |
| `www.fmm.co.za` | Franschhoek Motor Museum | open | read: no ban on programs | allowed | terms | 2026-12-23 |
| `www.fnnews.com` | Financial News | open | read, no ban | allowed | one page asked, 404; nothing used | 2026-12-24 |
| `focustaiwan.tw` | Central News Agency, English edition | as `www.cna.com.tw`: `ai-input=yes` | [privacy page](https://focustaiwan.tw/privacy), silent on programs; no terms linked | allowed | its usage signal allows a model's input; `/search/` not read; facts only | 2027-01-02 |
| `www.fodors.com` | — | answers a challenge | not read | refused | answers 403 or a challenge page | 2026-10-02 |
| `folhademanica.com` | Folha de Manica, a Mozambican news site | open (an empty `Disallow`) | none found at the usual addresses | allowed | nothing refuses; facts only | 2026-12-24 |
| `followalice.com` | Follow Alice, a tour firm | open, `Claude-User` named as welcome | [bar automated tools](https://followalice.com/terms-and-conditions): not to "use the website with the assistance of any automated scripting tool or software" | refused | the terms | 2027-01-02 |
| `www.fondationgoree.org` | Fondation Mémorial de Gorée (Tumblr) | allows | at an address not opened | not read | the foundation has a page of terms for its sites; only robots.txt read | 2026-12-24 |
| `www.fondazioneslowfood.com` | Slow Food Foundation for Biodiversity | only `/wp-admin/` closed | only privacy and cookie pages | allowed | facts only | 2026-12-24 |
| `food.detik.com` | detikcom (detikFood) | open (`*`: `Allow: /`; no Anthropic agent named) | [allow](https://www.detik.com/copyright) (the table's detik terms) | allowed | — | 2026-12-17 |
| `foodandpleasure.com` | Food and Pleasure | closes /wp-admin/ | silent on automated reading | allowed | closed path not read | 2026-12-23 |
| `foodperestroika.com` | Food Perestroika, blog | open but for the admin | [a privacy page only](https://foodperestroika.com/privacy-policy/) | allowed | one page read, on the Siab bazaar | 2026-12-22 |
| `www.forbes.com.tr` | Forbes Türkiye | some paths closed | none linked, only a privacy page | allowed | closed paths not read | 2026-12-22 |
| `www.forest.gov.tw` | Forestry and Nature Conservation Agency, Taiwan | none (404) | [open-data declaration of the government's site](https://www.forest.gov.tw/opendata); the footer bars carrying its pages over into other media | allowed | facts only | 2027-01-02 |
| `www.foriente.pt` | Fundação Oriente (Museu do Oriente) | none (a page is served in its place) | [legal page](https://www.foriente.pt/a-fundacao/informacao-legal), silent on programs | allowed | facts only | 2026-12-24 |
| `www.fosterandpartners.com` | Foster + Partners | 403 | not read | refused | the server refuses programs | 2026-12-24 |
| `www.foundationtheatres.com.au` | Foundation Theatres | open | bar public and commercial reuse, not reading | allowed | nothing bars a reader | 2026-12-22 |
| `www.fourseasons.com` | Four Seasons Hotels | 403 | not reached | refused | answers 403 to our User-Agent; not tried again | 2026-12-22 |
| `fr.allafrica.com` | AllAfrica | some paths closed, `Crawl-delay: 1` | as `allafrica.com` | allowed | closed paths not read | 2026-12-23 |
| `fr.apanews.net` | Agence de Presse Africaine | some paths closed; the delay of 1800 is Bingbot's | privacy page only | allowed | no terms of use found; facts only | 2026-12-24 |
| `fr.madar.mr` | MADAR, a news agency of Nouakchott | system paths closed | [terms](https://fr.madar.mr/conditions-utilisation/), silent on automated reading | allowed | facts only | 2026-12-24 |
| `fr.vikidia.org` | Vikidia, the children's encyclopaedia | `/w/` and special pages closed | [privacy page](https://fr.vikidia.org/wiki/Vikidia:Confidentialit%C3%A9), silent on automated reading | allowed | a lead only, as any wiki written by its readers | 2026-12-24 |
| `fr.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open; a few pages, one at a time; closed paths not read | 2026-10-26 |
| `fr.wikivoyage.org` | Wikimedia Foundation (Wikivoyage, content under CC BY-SA 4.0) | some paths closed | [allow, limit the rate](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikivoyage.org`; the `lookup` command reads only the English edition, so an article page under `/wiki/` is read by fetch, one at a time; closed paths not read | 2026-12-18 |
| `www.france24.com` | France 24 | closes `Claude-User` and other Claude agents | not read | refused | its `robots.txt` | 2026-12-24 |
| `franciszkanska.pl` | Franciscan friary, Kraków | only shop and admin paths closed | [privacy page](https://franciszkanska.pl/polityka-prywatnosci/), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `www.frankiespizzabytheslice.com` | formerly Frankie's Pizza | — | — | not to use | the address lapsed and leads to another business | 2026-12-22 |
| `www.franschhoek.co.za` | a private town guide | open | only a privacy page | allowed | robots.txt | 2026-12-23 |
| `franschhoek.org.za` | Franschhoek Wine Valley, the visitor office | open | only a privacy page | allowed | robots.txt | 2026-12-23 |
| `www.franschhoektatler.co.za` | Franschhoek Tatler, a newspaper | open | only a privacy page | allowed | robots.txt | 2026-12-23 |
| `franzmayer.org.mx` | Museo Franz Mayer | 403, a challenge | not read | refused | named as the museum's website only | 2026-12-23 |
| `www.franzoesische-kirche.de` | Französische Kirche zu Berlin | system paths closed | [silent on automated reading](https://www.franzoesische-kirche.de/de/impressum) | allowed | closed paths not read | 2026-12-22 |
| `fratelliparadiso.com` | Fratelli Paradiso | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `freddiemercurymuseum.com` | Freddie Mercury Museum, Zanzibar | answers 500 | not read | refused | a server error; to be read again | 2027-01-02 |
| `www.freepressjournal.in` | The Free Press Journal | open | [silent on automated reading](https://www.freepressjournal.in/legal) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.freetour.com` | Freetour.com GmbH | a `Claude-User` group with `Allow: /`; `ClaudeBot` under `Disallow: /`, a refusal of training; `/company/`, `/booking/` and `/review/` closed | [bar use of the content "for any commercial, competitive or other purpose"](https://www.freetour.com/terms); silent on robots, scraping, mining and AI | allowed | `robots.txt` lets `Claude-User` in by name; closed paths not read | 2027-01-02 |
| `freewalks.nz` | Freewalks.nz | some paths closed | silent on automated reading | allowed | every page carries the day it was changed | 2026-12-23 |
| `www.freischwimmer-berlin.com` | Freischwimmer | `/app/` and `/j/` closed, crawl delay 5 s | not read | allowed | the legal pages are under a closed path, so the terms are not read | 2026-12-22 |
| `www.fress.pt` | Fundação Ricardo do Espírito Santo Silva | shop paths closed | [the shop's terms](https://www.fress.pt/termos-e-condicoes) | allowed | closed paths not read | 2026-12-24 |
| `www.frommers.com` | FrommerMedia LLC | open | [not read](https://www.frommers.com/about/terms-of-service) | refused | pages answer 403 to the fetch tool | 2026-10-02 |
| `fsns.sn` |  | read | not read | not read | home page opened for the link to its terms alone; none found; nothing used | 2026-12-24 |
| `fso.gov.ru` | Federal Guard Service, keeper of the Mausoleum | no answer | not reached | refused | timed out | 2026-12-23 |
| `fuga.gouv.ml` | Government of Mali (FUGA, the portal of the regions) | unreachable (the certificate names `bailimmeuble.gouv.ml`, to the fetch tool and to an ordinary client) | not read | refused | unreachable; to be read again | 2026-12-18 |
| `www.fullers.co.nz` | Fullers360 | open | silent on automated reading | refused | the pages answer a program with a bot challenge; nothing kept | 2026-12-23 |
| `fumba.town` | The Fumba Times, a newspaper of Zanzibar (CPS) | open, `ClaudeBot` named as welcome, `Crawl-delay: 3` | only a [privacy page](https://fumba.town/privacy-policy), silent on automated reading | allowed | three seconds between pages; facts only | 2027-01-02 |
| `fundacioniglesiadelacompania.org.ec` | Fundación Iglesia de la Compañía de Jesús, Quito | WordPress admin, cart and log paths closed | privacy policy only | allowed | closed paths not read | 2027-01-02 |
| `www.fundacionjumex.org` | Fundación Jumex | closes /es/programa? and /en/programa?, asks a delay of 10 s | none found | allowed | 10 s between requests | 2026-12-23 |
| `fundacionmuseosquito.gob.ec` | Fundación Museos de la Ciudad, Quito | open | [privacy policy only, silent on automated reading](https://fundacionmuseosquito.gob.ec/politica-de-privacidad/) | allowed | — | 2027-01-02 |
| `www.fundacionunam.org.mx` | Fundación UNAM | read | not read | not read | no page used | 2026-12-23 |
| `fundulagoon.com` | Fundu Lagoon, Pemba | answers an error page | not read | refused | its robots file could not be read | 2027-01-02 |
| `www.funliday.com` | Funliday, Taiwan | open to this reader and to citing programs; training programs refused | `/terms` read: its front page's text only, no clause found; `/privacy` loops | allowed | facts only | 2027-01-02 |
| `funtimesmagazine.com` | FunTimes Magazine | searches, tags and technical paths closed; `Crawl-delay: 10` | none found at the usual addresses | allowed | ten seconds between pages; facts only | 2027-01-02 |
| `futurium.de` | Futurium gGmbH | `/cpresources/` closed | [silent on automated reading](https://futurium.de/de/impressum) | allowed | closed paths not read | 2026-12-22 |
| `www.gaertenderwelt.de` | Grün Berlin GmbH | open to `*` | [silent on automated reading](https://www.gaertenderwelt.de/impressum/) | allowed | nothing bars reading | 2026-12-22 |
| `gaggan.com` | Gaggan Anand | none | privacy only | allowed | facts only | 2026-12-24 |
| `gaia.inegi.org.mx` | INEGI | none (404) | [allow reuse with credit](https://www.inegi.org.mx/inegi/terminos.html) | allowed | web service documented at https://www.inegi.org.mx/servicios/catalogounico.html | 2026-12-23 |
| `gaiff.am` | Golden Apricot Yerevan International Film Festival | open | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `galadeturismo.co.mz` | Gala de Turismo, a Mozambican tourism prize | `Content-Signal: search=yes,ai-train=no,use=reference` over `Allow: /` | none found | refused | its pages answer "Account Suspended", so its terms cannot be read | 2026-12-24 |
| `www.galatasaray.org` | Galatasaray SK | open | silent on automated reading | allowed | read and cited nowhere | 2026-12-23 |
| `www.galatasarayhamami.com` | Galatasaray Hamam | some paths closed | none linked | allowed | closed paths not read | 2026-12-23 |
| `www.galeriakrakowska.pl` | Galeria Krakowska (ECE) | none (404) | [imprint](https://www.galeriakrakowska.pl/pl/imprint,63) and [privacy page](https://www.galeriakrakowska.pl/polityka_prywatnosci_pl.pdf), silent on automated reading | allowed | facts only | 2026-12-24 |
| `galeriemagazine.com` | Galerie Media Group | open (`Disallow:` empty) | no terms page linked ([privacy policy](https://galeriemagazine.com/privacy-policy/) only, silent) | allowed | — | 2026-10-24 |
| `galiciajewishmuseum.org` | Galicia Jewish Museum | shop and search paths closed | [shop rules](https://galiciajewishmuseum.org/regulamin-sklepu/) (its content for personal use) and [privacy page](https://galiciajewishmuseum.org/polityka-prywatnosci/), silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.gallery-weekend-berlin.de` | Gallery Weekend Berlin | open to `*` | [silent on automated reading](https://www.gallery-weekend-berlin.de/imprint/) | allowed | nothing bars reading | 2026-12-22 |
| `gallery.am` | National Gallery of Armenia | open | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `www.gambrinuslisboa.com` | Gambrinus | none (404) | none at the usual paths nor linked from the home page | allowed | the home page alone was read | 2026-12-24 |
| `www.gandhimuseum.org` | National Gandhi Museum | open but for admin paths, a request each 10 s | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `gandhismriti.gov.in` | Gandhi Smriti and Darshan Samiti | none (404) | [silent on automated reading](https://gandhismriti.gov.in/terms-conditions) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.ganghwa.go.kr` | Ganghwa County | closes listed folders | none found | allowed | stubs; not used | 2026-12-24 |
| `garagemca.org` | Garage Museum | some paths closed | `/license_agreement`, silent on programs | allowed | closed paths not read | 2026-12-23 |
| `www.garden-museum-hiei.co.jp` | Garden Museum Hiei (Keihan group) | unreachable: its certificate does not name the host | not read | refused | the robots.txt is unreachable, which refuses | 2026-12-21 |
| `www.gardens.org.nz` | New Zealand Gardens Trust | open | none found | allowed | nothing refuses | 2026-12-24 |
| `www.gardensonline.com.au` | GardensOnline | system paths closed | not read | refused | the site answers with a bot check | 2026-12-22 |
| `www.garrafeiranacional.com` | Garrafeira Nacional | no answer (503) | not read | refused | the server | 2026-12-24 |
| `gastrovino.mediamax.am` | Mediamax | open | terms as those of `mediamax.am` | allowed | facts only | 2026-12-24 |
| `gate.ahram.org.eg` | Al-Ahram, Egyptian newspaper | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`; `ClaudeBot` and `Claude-Web` under `Disallow: /`, a refusal of training | not read | refused | every page tried answers 403 | 2026-12-22 |
| `gatmuseum.am` | Museum of Literature and Art, whose branch the Perch Proshyan House-Museum is | none (404) | none found, in the usual addresses | allowed | facts only | 2026-12-24 |
| `www.gaviotahotels.com` | Gaviota Hotels | some paths closed | [silent on automated reading](https://www.gaviotahotels.com/aviso-legal) | allowed | closed paths not read | 2026-12-24 |
| `www.gaysornvillage.com` | Gaysorn Group | WordPress admin closed | written for its app, bar other use of the content | allowed | facts only | 2026-12-24 |
| `www.gazeta.uz` | ООО «Gazeta News» | open | [silent on automated reading](https://www.gazeta.uz/ru/terms/) | allowed | — | 2026-10-02 |
| `gazetakrakowska.pl` | Gazeta Krakowska (Polska Press) | `ai-train=no`; `ClaudeBot` closed, a refusal of training | [reservation](https://prywatnosc.polskapress.pl/eksploracja-tresci): "nie wyraża zgody na dokonywanie zwielokrotnień w celu eksploracji tekstu i danych, w tym na systematyczne pobieranie treści" | refused | a reservation of text and data mining | 2026-12-24 |
| `www.gazetasp.com.br` | Gazeta de S. Paulo | open | [termos](https://www.gazetasp.com.br/institucionais/termos-de-uso/): reserves text-and-data mining, machine learning and AI use | refused | reserves TDM; the page also answered 403; nothing read | 2026-12-16 |
| `www.gazetebirlik.com` | Gazete Birlik, newspaper | some paths closed | [silent on automated reading](https://www.gazetebirlik.com/kullanim-sartlari.html) | allowed | closed paths not read | 2026-12-23 |
| `gazeteoksijen.com` | Gazete Oksijen, newspaper | some paths closed | [silent on automated reading](https://gazeteoksijen.com/kunye) | allowed | closed paths not read | 2026-12-22 |
| `gbsad.ru` | Tsitsin Main Botanical Garden | `/cgi-bin/` closed | none on programs | allowed | — | 2026-12-23 |
| `www.gcatholic.org` | GCatholic.org | some paths closed | no terms page linked | allowed | — | 2026-10-25 |
| `gcatholic.org` | GCatholic | some paths closed (`/temp/`); `Google-Extended` and `GPTBot` under `Disallow: /`, refusals of training by other companies' crawlers | no terms page linked | allowed | closed paths not read | 2026-10-26 |
| `www.gconnect.in` | GConnect, news for government staff | admin pages closed | silent (disclaimer) | allowed | nothing bars reading; facts only; its table of holidays is in the page's script | 2026-12-23 |
| `gd-park.org.tw` | Guandu Nature Park | open but some paths | not read: every page answers with a proof-of-work wall (Anubis) against programs | refused | the site turns programs away | 2027-01-02 |
| `gdi.berlin.de` | Land Berlin | none (404) | Datenlizenz Deutschland Zero 2.0, stated in each service's capabilities | allowed | documented CSW and WFS | 2026-12-23 |
| `www.gedaechtniskirche-berlin.de` | Kaiser-Wilhelm-Gedächtnis-Kirchengemeinde | none (404) | [silent on automated reading](https://www.gedaechtniskirche-berlin.de/impressum) | allowed | no robots file, nothing bars reading | 2026-12-22 |
| `www.gekkeikan.co.jp` | Gekkeikan Sake Company | some paths closed (`/enjoy/museum/guide/` among them) | no terms page linked from the page read | allowed | closed paths not read; only the museum's page read | 2026-12-21 |
| `gem.eg` | Grand Egyptian Museum | 403 | not read | refused | its pages were not tried after the 403 | 2026-12-22 |
| `gendai.media` | 講談社 (Kodansha), 現代ビジネス | `ClaudeBot`, `anthropic-ai`, `Claude-Web` under `Disallow: /`, a refusal of training | [bar automated access, bar mining](https://gendai.media/terms): "自動化された手段（情報収集ボット、ロボット、クローラ、スパイダー、スクレーパー等）を用いて、本サービスにアクセス…する行為" | refused | terms bar robots and automated access; nothing of it read | 2026-10-25 |
| `genocide-museum.am` | Armenian Genocide Museum-Institute | none | home page empty to a plain reader; none found | allowed | facts only | 2026-12-24 |
| `www.geo.fr` | Prisma Media (GEO) | open to every agent but closed paths; no Anthropic group | not read: the site answers `tdm-reservation: 1` with `tdm-policy: https://ops.programme-tv.net/tdm/tdm.json` | refused | reserves text-and-data mining in a machine-readable way (TDMRep header); nothing of it read | 2026-10-24 |
| `www.geo.gov.taipei` | Geotechnical Engineering Office, Taipei City (the city's hiking trails) | none (404) | as `www.gov.taipei` | allowed | nothing refuses | 2027-01-02 |
| `geo.nyu.edu` | New York University | redirects to `ultraviolet.library.nyu.edu` | not read | not read | not used | 2026-12-23 |
| `geobasis-bb.de` | LGB Brandenburg | only SemrushBot closed; crawl-delay 10 | not read | not read | one page reached by the redirect of `inspire.brandenburg.de/robots.txt` | 2026-12-23 |
| `www.geoboundaries.org` | William & Mary geoLab | open | licence stated per boundary | allowed | documented API; some countries are OpenStreetMap | 2026-12-23 |
| `geocatmin.ingemmet.gob.pe` | INGEMMET, Peru's geological survey | unreachable (its certificate does not verify) | not read | refused | an unreachable `robots.txt` refuses | 2026-12-23 |
| `www.geocuba.cu` | Geocuba, the state's map firm | its certificate fails | not read | refused | not worked around | 2026-12-24 |
| `geodati.gov.it` | AgID | none (404) | not read | allowed | home page read | 2026-12-23 |
| `geodezja.krakow.pl` | City of Kraków, surveying department | no answer | *not read* | refused | its robots file could not be read | 2026-12-24 |
| `www.geoidep.gob.pe` | IDEP, Peru's spatial data infrastructure | none (404) | not read | allowed | judged on `robots.txt` alone; nothing read | 2026-12-23 |
| `geoportal.big.go.id` | Badan Informasi Geospasial | open | not read | allowed | judged on `robots.txt` alone; nothing read | 2026-12-23 |
| `geoportal.brandenburg.de` | Land Brandenburg | open | not read | not read | only robots.txt read | 2026-12-23 |
| `geoportal.cl` | Infraestructura de Datos Geoespaciales de Chile | open | not read | allowed | judged on `robots.txt`; the monuments service it lists answers 404 | 2026-12-13 |
| `geoportal.conabio.gob.mx` | CONABIO | not reached: the TLS connection fails | not reached | not read | one try | 2026-12-23 |
| `geoportal.cultura.gob.pe` | Ministerio de Cultura del Perú | none (404) | none found | allowed | — | 2026-12-13 |
| `geoportal.denpasarkota.go.id` | City of Denpasar, map portal | `*` open; the same refusal of training | not read | allowed | judged on `robots.txt` alone; nothing read | 2026-12-23 |
| `www.geoportal.gov.pl` | Head Office of Geodesy and Cartography | `/wp-admin/`, `/?s=` closed | [terms](https://www.geoportal.gov.pl/pl/o-geoportalu/regulamin/): not protected by copyright; published with the source named; silent on automated reading | allowed | source named | 2026-12-24 |
| `geoportal.ine.gob.bo` | the statistics office's map | none: the map's own page answers | not read | not read | the map was not read | 2026-12-27 |
| `geoportal.sernanp.gob.pe` | SERNANP, Peru's protected areas service | only `/wp-admin/` closed | none found on its data | allowed | links the data, whose own host is down | 2026-12-23 |
| `geoportale.comune.roma.it` | Roma Capitale | none (404) | none found on the site; the WMS states no access constraints | allowed | documented WFS; no licence stated for its layers, so no shape kept | 2026-12-23 |
| `geoportale.regione.lazio.it` | Regione Lazio | `/cgi-bin/`, `/api/`, `/static/`, `/uploaded/` closed | [CC BY 4.0](https://geoportale.regione.lazio.it/about/) | allowed | documented WFS | 2026-12-23 |
| `www.georgeherald.com` | Group Editors Company | open to AI crawlers | [bar any robot, spider or data-mining without written authority](https://www.georgeherald.com/Pages/Disclaimers) | refused | terms, read after one page; nothing of it is used | 2026-12-23 |
| `www.geosenegal.gouv.sn` | Agence nationale de l'aménagement du territoire (ANAT), Géo Sénégal | some paths closed, `Crawl-delay: 1` | [free use and change with the source named, products for profit only with consent](https://www.geosenegal.gouv.sn/conditions-d-utilisation.html) | allowed | protected areas of 2017 as a shapefile; no bounds of quarters | 2026-12-24 |
| `geoserver.iphan.gov.br` | IPHAN (Instituto do Patrimônio Histórico e Artístico Nacional) | none (404) | the WFS states no access constraint and no fee; federal open data under [Decreto 8.777/2016](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2016/decreto/d8777.htm), art. 3 IV: "permissão irrestrita de reuso das bases de dados publicadas em formato aberto" | allowed | — | 2026-12-13 |
| `geoservices.big.go.id` | Badan Informasi Geospasial, Indonesia's mapping agency | none (404) | none stated on the layers | allowed | public map services read one request at a time; no licence, so nothing kept | 2026-12-23 |
| `geoservicios.sernanp.gob.pe` | SERNANP, map services | none (404) | not read | refused | every service answers 500; to be tried again | 2026-12-23 |
| `geoservidor.minam.gob.pe` | Ministry of the Environment, Peru | answers 403 with a challenge | not read | refused | turns programs away | 2026-12-23 |
| `geoservidorperu.minam.gob.pe` | Ministry of the Environment, Peru | answers 403 with a challenge | not read | refused | turns programs away | 2026-12-23 |
| `www.geotech.cu` | Geotech, the state's firm of geographic data | the connection fails | not read | refused | no answer | 2026-12-24 |
| `www.gep.ntpc.gov.tw` | New Taipei City Gold Museum (新北市立黃金博物館) | open | [privacy and security page](http://www.gep.ntpc.gov.tw/xmdoc/cont?xsmsid=0G350682397248708708), silent on programs | allowed | facts only | 2027-01-02 |
| `www.getaway.co.za` | RamsayMedia (Pty) Limited (Getaway) | some paths closed (`/wp-admin/`) | [bar robots, bar mining](https://www.getaway.co.za/terms-and-conditions/): 2.9.1 bars "any robot, spider, other automatic device or technology" for monitoring or copying the site, and data-mining without written authority | refused | terms bar robots and mining, with no leave for an AI agent; nothing of it read | 2026-12-18 |
| `getlisbon.com` | getLISBON | one WordPress path closed | [disclaimer and cookies](https://getlisbon.com/terms), silent on reading | allowed | one article read | 2026-12-24 |
| `getmyboat.com` | GetMyBoat, boat hire | account paths closed | none found at the usual addresses | not read | its prices carry no date; no page of it was needed | 2026-12-24 |
| `www.getyourguide.com` | GetYourGuide | see the reason | not read | refused | 403 | 2026-12-22 |
| `gezibilen.com` | Gezibilen | some paths closed | none linked, only a privacy page | allowed | closed paths not read | 2026-12-22 |
| `www.gg.go.kr` | Gyeonggi Province | closes listed folders | copyright page, KOGL | allowed | - | 2026-12-24 |
| `www.gg.gov.au` | Governor-General of Australia | 403 | not read | refused | `robots.txt` itself answers 403 or a challenge | 2026-12-22 |
| `www.ghanamuseums.org` | Ghana Museums and Monuments Board | none (404) | not read | allowed | judged on `robots.txt` | 2026-12-13 |
| `ghionhotel.com` | not known | empty page | not read | refused | no site there; the hotel is at `ghionhotel.com.et` | 2026-12-23 |
| `ghionhotel.com.et` | Ghion Hotels Enterprise | open | none linked | allowed | its sitemap holds spam links of others: only its own pages are read | 2026-12-23 |
| `www.ghwk.de` | Gedenk- und Bildungsstätte Haus der Wannsee-Konferenz | none (404) | [silent on automated reading](https://www.ghwk.de/en/imprint) | allowed | no robots file, nothing bars reading | 2026-12-22 |
| `ghzrzyw.beijing.gov.cn` | Beijing Commission of Planning and Natural Resources | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `www.giapo.com` | Giapo | open to `*`; `search=yes, ai-train=no, use=reference`; `ClaudeBot`, `Claude-Web` closed | terms of service silent on reading by program | allowed | the closed names are of training | 2026-12-23 |
| `www.gibbsfarm.org.nz` | Gibbs Farm | closed to training robots only (ClaudeBot, anthropic-ai and others) | none on the site | allowed | a refusal of training, not of reading; home page opened for the footer | 2026-12-24 |
| `www.gingerindianrestaurant.com.au` | the business of that name | no answer | not read | not read | the address does not answer | 2026-12-22 |
| `ginjinhaespinheira.com` | Francisco Espinheira & Ca. | Shopify's shop paths closed | bar copying, silent on reading | allowed | facts only; closed paths not read | 2026-12-24 |
| `gis-bldam-brandenburg.de` | Brandenburgisches Landesamt für Denkmalpflege | none (404) | [internal use only; publication needs written consent](https://gis-bldam-brandenburg.de/index.php?page=nutzungshinweise.php) | allowed | may be read; its shapes may not be passed on | 2026-12-23 |
| `gis-heritage.go.kr` | Korea Heritage Service, map of the heritage | search and list paths closed | [KOGL, by the mark on each work, source named](https://gis-heritage.go.kr/main.do) | allowed | its page of the protected grounds' shapes (`/newMain/heritageDownload.do?type=0`) answered with an error on 24 December 2026; try again for outlines | 2026-12-24 |
| `gis.environment.gov.au` | Australian Department of Climate Change, Energy, the Environment and Water, map services | none (404) | the National Heritage List is [CC BY 3.0 AU](https://data.gov.au/data/dataset/national-heritage-list-spatial-database-nhl-public) | allowed | the service the catalogue links | 2026-12-23 |
| `github.com` | GitHub | many paths closed; crawl-delay 1 for named agents | not read | allowed | closed paths not read | 2026-12-23 |
| `giza.fas.harvard.edu` | The Giza Project at Harvard University | none (404) | no terms page linked | allowed | — | 2026-12-22 |
| `www.glassbottomboat.co.nz` | Glass Bottom Boat Goat Island | open | booking terms, silent | allowed | nothing refuses | 2026-12-24 |
| `glebemarkets.com.au` | Glebe Markets | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `gleebooks.com.au` | Gleebooks | some paths closed | not read | refused | a wall that asks for JavaScript, not got round | 2026-12-22 |
| `www.globalinch.org` | Global InCH, encyclopedia of heritage | open | [silent on automated reading](https://www.globalinch.org/terms-condition/) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.globaltimes.cn` | Global Times | open | none found | allowed | facts only | 2026-12-24 |
| `globalvoices.org` | Global Voices, news | crawl delay of 10 seconds | not read | not read | no page of it was needed | 2026-12-23 |
| `www.globetrotter-fotos.de` | Globetrotter-Fotos, a photographer's site | some paths closed (Joomla's own) | [imprint](https://www.globetrotter-fotos.de/impressum) forbids copying the texts and pictures; silent on automated reading | allowed | facts only | 2026-12-24 |
| `gm54.wordpress.com` | a blog on Mozambique | the standing file of wordpress.com, service paths closed | the host's own terms bar no reading | allowed | closed paths not read | 2026-12-24 |
| `gmig.ru` | the former Gulag History Museum, now the Museum of Memory | closes `ClaudeBot`; `Content-Signal: ai-train=no, use=reference` | none linked | allowed | facts for reference, nothing for training; one page, a placeholder | 2026-12-23 |
| `www.gmsantacruz.gob.bo` | the city of Santa Cruz de la Sierra | open | none found | allowed | nothing refuses | 2026-12-24 |
| `www.go2africa.com` | Go2Africa Travel Services (Pty) Ltd | some paths closed (search, filters); `Content-signal: search=yes, ai-train=yes, use=reference`; no Anthropic agent named | [bar robots](https://www.go2africa.com/website-terms-conditions): 1.9 bars using "web crawlers or web spiders" to collect or copy content without written consent, search engines excepted | refused | terms bar robots, with no leave for an AI agent; its Ilha de Moçambique page was not read | 2026-12-18 |
| `www.goatislanddive.co.nz` | Goat Island Dive & Snorkel | open | booking terms, silent | allowed | nothing refuses | 2026-12-24 |
| `www.goatislandmarine.co.nz` | University of Auckland | open to all but named search robots | copyright notice, silent | allowed | facts only | 2026-12-24 |
| `www.gob.ec` | Gobierno del Ecuador, portal of public procedures | some paths closed (`/core/`, `/search/`) | [privacy policy only, silent on automated reading](https://www.gob.ec/politica-privacidad-tratamiento-datos-personales) | allowed | closed paths not read | 2027-01-02 |
| `www.gob.mx` | Gobierno de México | open | [silent on automated reading](https://www.gob.mx/terminos) | allowed | — | 2026-10-02 |
| `www.gob.pe` | Estado Peruano (gob.pe) | open | no terms page linked | allowed | — | 2026-10-02 |
| `www.godominicanrepublic.com` (and `es.godominicanrepublic.com`) | Ministerio de Turismo de la República Dominicana (footer: "© 2026 Dominican Republic Ministry of Tourism. All Rights Reserved") | open (`User-agent: *`, `Allow: /`, `/admin` and `/api/` closed), the same through the fetch tool and to an ordinary client; no usage signal; `/.well-known/tdmrep.json` answers 404 | no terms page linked (the [privacy policy](https://www.godominicanrepublic.com/privacy-policy) only, silent on automated reading) | allowed | closed paths not read; some attraction pages (`/things-to-do/museo-de-la-altagracia`) redirect to a generic page | 2026-12-18 |
| `www.goethe.de` | Goethe-Institut | home page answers 403 | not read | refused | the site refuses programs | 2026-12-23 |
| `goexplore.family` | GoExplore.Family, a travel guide | open | bars "automated tools, bots, scrapers" | refused | the terms forbid programs | 2026-12-24 |
| `www.gogung.go.kr` | National Palace Museum of Korea | open | [copyright policy, KOGL](https://www.gogung.go.kr/gogung/main/contents.do?menuNo=800151); silent on automated reading | allowed | — | 2026-12-24 |
| `www.gokhran.ru` | Gokhran of Russia, keeper of the Diamond Fund | a group for Yandex only | none linked | allowed | — | 2026-12-23 |
| `www.goldenhorse.org.tw` | Taipei Golden Horse Film Festival Executive Committee | empty file | [privacy policy](https://www.goldenhorse.org.tw/aboutus/privacy/), silent on programs | allowed | facts only | 2027-01-02 |
| `golosarmenii.am` | Golos Armenii | reading open; `Content-Signal: ai-train=no`; closed to training robots | a line under its pages: a link is asked for, no commercial use | allowed | facts only | 2026-12-24 |
| `www.gondola.taipei` | Maokong Gondola, Taipei Rapid Transit Corporation | none (404) | [the company's open data declaration](https://www.metro.taipei/News_Content.aspx?n=BD13B1ACE1C92D02&sms=397D9220FC82B394&s=791780E919AB130C): text may be used and passed on, its source named | allowed | nothing refuses | 2027-01-02 |
| `www.gonomad.com` | GoNOMAD Travel | `ClaudeBot` and `anthropic-ai` under `Disallow: /`, a refusal of training; for `*` three paths closed and `Crawl-delay: 60` | [silent on automated reading](https://www.gonomad.com/terms-of-use) | allowed | one page a minute at the most (its `Crawl-delay`) | 2026-12-22 |
| `goodheavens.co.nz` | Good Heavens | open | booking terms, silent on automated reading | allowed | nothing closed | 2026-12-23 |
| `goodmorningvoyage.com` | Good Morning Voyage, a travel blog | some paths closed | no terms page linked, only a privacy page | allowed | — | 2026-12-22 |
| `www.goodnewsfromindonesia.id` | Good News From Indonesia | `anthropic-ai` and `ClaudeBot` under `Disallow: /` with other AI crawlers, a refusal of training; `*` keeps articles open with `Content-Signal: ai-train=no, search=yes, ai-input=yes`; the same file through the fetch tool | [bar commercial use and republishing](https://www.goodnewsfromindonesia.id/page/terms) (as `ceritakawan.goodnewsfromindonesia.id`) | allowed | as `ceritakawan.goodnewsfromindonesia.id`, where its readers' articles now redirect; one source with it | 2026-12-17 |
| `www.gorkilen.ru` | not known | not reached | not read | refused | the name does not resolve | 2026-12-23 |
| `goslitmuz.ru` | State Literary Museum | some paths closed | silent on programs | allowed | closed paths not read | 2026-12-23 |
| `gostinyi-dvor.ru` | not known | `/cdn-cgi/` closed | none | refused | its home page is an empty redirect | 2026-12-23 |
| `got2globe.com` | Got2Globe, a Portuguese travel magazine | admin paths, feeds and addresses with an @ closed | none found at the usual addresses | allowed | facts only | 2026-12-24 |
| `goto.nagasaki-tabinet.com` | Goto City Tourism Association | some paths closed (search and filter queries) | [bar reproduction without permission](https://goto.nagasaki-tabinet.com/en/footer/about_us); silent on robots, mining and AI | allowed | a bar on copying is no bar on reading; closed paths not read | 2026-10-26 |
| `goturkiye.com` | Türkiye Tourism Promotion and Development Agency (TGA) | allows Anthropic agents by name | no terms page linked | refused | answered a 403 challenge page to the fetch tool | 2026-10-02 |
| `gouldsbooks.com` | Gould's Books | open; a delay of 10 s | none on reading | allowed | nothing bars a reader | 2026-12-22 |
| `www.gourmettraveller.com.au` | Gourmet Traveller | read | not read | not read | not needed | 2026-12-22 |
| `gouvernement.gov.bf` | Service d'information du gouvernement, Burkina Faso | `/wp-admin/` closed | no terms page linked | allowed | one article read, on Tiéfo Amoro | 2026-12-22 |
| `gov.am` | Government of Armenia | some paths closed | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `www.gov.br` | Governo Federal do Brasil (IPHAN's pages among them) | some paths closed; `/iphan` open | the footer licenses the site's content CC BY-ND 3.0; silent on automated reading | allowed | closed paths not read | 2026-12-13 |
| `www.gov.cn` | Government of China | open but for closed paths | not found | not read | no page used | 2026-12-24 |
| `www.gov.pl` | Government of Poland | no answer | *not read* | refused | its robots file could not be read, tried twice | 2026-12-24 |
| `www.gov.taipei` | Taipei City Government | none (the address answers a page with no rules) | [open data declaration](https://www.gov.taipei/News_Content.aspx?n=10FDEA7683714512&sms=AA987E1C50412097&s=3B6C92FD22C01611): text may be used and passed on, its source named | allowed | nothing refuses | 2027-01-02 |
| `www.gov.uk` | UK Government | `/*/print` and `/search/all` closed | [Open Government Licence v3.0](https://www.gov.uk/help/terms-conditions) | allowed | credit the source | 2026-12-21 |
| `gov.uz` | Government portal of Uzbekistan | refused (403) | not read | refused | the site refuses programs | 2026-12-22 |
| `www.governor.nsw.gov.au` | Office of the Governor of New South Wales | open | no terms found | allowed | — | 2026-12-22 |
| `www.govindas.com.au` | Govindas | open | [silent on automated reading](https://www.govindas.com.au/terms.html) | allowed | — | 2026-12-22 |
| `govt.chinadaily.com.cn` | China Daily, government pages | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `gowithguide.com` | GoWithGuide | account, review and request paths closed, blog and tours open | [silent on automated reading](https://gowithguide.com/terms) | allowed | a guides' marketplace: prices and practice, weak on history | 2026-12-22 |
| `www.goworldtravel.com` | Go World Travel, a magazine | service paths closed, ten seconds between requests | terms with nothing on programs | allowed | nothing refuses; facts only | 2026-12-24 |
| `www.goya.in` | Goya, food journal | search and account pages closed, also to ClaudeBot | not read | not read | no page of it was needed | 2026-12-23 |
| `www.gpsmycity.com` | GPSmyCity | some paths closed | bar automated reading | refused | the terms | 2026-12-22 |
| `graffitistreet.com` | GraffitiStreet | 403 | none read | refused | its door | 2026-12-24 |
| `grandcandy.am` | Grand Candy | some paths closed | terms of sale and privacy page: silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.grandpacificdrive.com.au` | Grand Pacific Drive | open | none on reading | allowed | nothing bars a reader | 2026-12-22 |
| `grandpark.seoul.go.kr` | Seoul Grand Park | closes /search/ | privacy only | allowed | - | 2026-12-24 |
| `www.grandtheatre.sn` |  | no answer | not read | refused | the host does not answer | 2026-12-24 |
| `granhoteldelaciudaddemexico.com.mx` | Gran Hotel Ciudad de México | open; `Content-Signal: search=yes, ai-train=no, use=reference` | silent on automated reading | allowed | read for facts, named as the source | 2026-12-23 |
| `www.granma.cu` | Granma, newspaper of the Communist Party of Cuba | some paths closed | none linked from the home page | allowed | closed paths not read | 2026-12-24 |
| `www.great-towers.com` | World Federation of Great Towers | some paths closed | [silent on automated reading](https://www.great-towers.com/privacy-policy) | allowed | closed paths not read | 2026-10-22 |
| `www.greatbarrier.co.nz` | Destination Great Barrier Island | open | only a privacy policy | allowed | judged on robots.txt | 2026-12-23 |
| `www.greatcircus.ru` | Bolshoi Circus, Moscow | open | not read | allowed | the robots file only; its facts are from a guide | 2026-12-23 |
| `www.greaterauckland.org.nz` | Greater Auckland | not read: 403 | not read | refused | answers 403 to a program | 2026-12-23 |
| `www.greatersydneyparklands.nsw.gov.au` | Greater Sydney Parklands | system paths closed | [CC BY 4.0](https://www.greatersydneyparklands.nsw.gov.au/copyright) | allowed | — | 2026-12-22 |
| `www.greatleapbrewing.com` | Great Leap Brewing | did not answer | not read | not used | no answer | 2026-12-24 |
| `greatmirror.com` | The Great Mirror, a geographer's photographs with notes (Bret Wallach) | open | none found | allowed | nothing refuses; facts only | 2026-12-24 |
| `greatwallforum.com` | once a forum on the wall, now a general blog | `/wp-admin/` closed | bar copying without leave, silent on automated reading | allowed | its old pages lead elsewhere; nothing is used | 2026-12-24 |
| `www.greatwallhiking.com` | Great Wall Hiking | open | none found that speaks of automated reading | allowed | its one page asked for was missing | 2026-12-24 |
| `greekcitytimes.com` | Greek City Times, news | some paths closed | none linked, only a privacy page | allowed | closed paths not read | 2026-12-23 |
| `greekreporter.com` | Greek Reporter | open | [not read](https://greekreporter.com/terms-of-use/) (answered 403) | refused | the terms page and the article page answer 403 to the fetch tool | 2026-10-25 |
| `greener.bangkok.go.th` | - | - | not read | refused | they answer programs with 403 or with a check against robots | 2026-12-24 |
| `www.greenme.it` | greenMe | some paths closed | bar data mining | refused | its terms | 2026-12-24 |
| `griffintheatre.com.au` | Griffin Theatre Company | open | none on reading | allowed | nothing bars a reader | 2026-12-22 |
| `grootconstantia.co.za` | Groot Constantia Trust | closes only `ClaudeBot` | read: no ban on programs | allowed | terms and robots.txt | 2026-12-23 |
| `groundup.org.za` | GroundUp | Claude-User allowed but for some paths | [Terms](https://groundup.org.za/copyright/) | allowed | its AI policy and copyright page read | 2026-12-23 |
| `gruen-berlin.de` | Grün Berlin GmbH | comments on content signals only, no rule | [silent on automated reading](https://gruen-berlin.de/impressum) | allowed | nothing bars reading | 2026-12-22 |
| `www.grunewaldturm.de` | unknown | addresses with queries and `/munin` closed | none: the page is empty | allowed | a parked address that says nothing of the tower | 2026-12-22 |
| `grupoanimal.mx` | Grupo Animal | closes /busqueda | none linked | allowed | closed path not read | 2026-12-23 |
| `www.grupocaminoreal.com` | Grupo Camino Real | open | silent on automated reading | allowed | | 2026-12-23 |
| `gruposid.com.do` | Grupo SID | open | [terms](https://gruposid.com.do/terminos-de-uso/) forbid robots and data gathering | refused | — | 2026-12-24 |
| `www.gsc.eg` | Gezira Sporting Club | none | no terms page linked | allowed | leads to a page for renewing membership; nothing counted | 2026-12-22 |
| `www.guardian.co.tt` | Guardian Media Limited | open, `Crawl-delay: 10` | [bar reproducing, silent on automated reading](https://www.guardian.co.tt/termsofservices-6.29.0.bca0639c74) | allowed | a bar on copying is no bar on reading; facts only | 2027-01-02 |
| `guayasamin.org.ec` | Fundación Guayasamín, Quito | fails its certificate (wrong host name) | not read | refused | its robots file cannot be reached | 2027-01-02 |
| `www.gugik.gov.pl` | Head Office of Geodesy and Cartography | editing and search paths closed | [privacy page](http://www.gugik.gov.pl/polityka-prywatnosci), silent on automated reading; no terms of use found | allowed | facts only; served over http | 2026-12-24 |
| `guia.melhoresdestinos.com.br` | Melhores Destinos | open | no terms page linked | allowed | — | 2026-10-02 |
| `www.guiadasemana.com.br` | Guia da Semana | answers a 403 challenge page | not read | refused | answers a challenge page; nothing of it read | 2026-10-24 |
| `www.guiarepsol.com` | Guía Repsol | answered 418 | not read | refused | the site refuses programs now; its line of 2026-10-02 has it allowed | 2026-12-24 |
| `guias-viajar.com` | Guías Viajar S.L. | open | [silent on automated reading](https://guias-viajar.com/aviso-legal-politica-cookies/) | allowed | — | 2026-10-02 |
| `guide.kyivcity.gov.ua` | Kyiv City State Administration (Visit Kyiv) | some paths closed (`/search`, `/user-profile`, registration and error paths) | none found (the footer links no terms or rules page) | allowed | closed paths not read; no terms page to bar reading | 2026-10-24 |
| `guide.michelin.com` | Michelin Guide | some paths closed; a legal notice in the file bars "web crawlers or other automated methods of browsing"; `ClaudeBot` under `Disallow: /` | not read | refused | the notice bars automated browsing | 2026-12-23 |
| `www.guidedistanbultours.com` | Urban Explorist Turizm, tours | some paths closed | [silent on automated reading](https://www.guidedistanbultours.com/en/terms-and-conditions) | allowed | closed paths not read | 2026-12-23 |
| `guides.travel.sygic.com` | not known | the name does not resolve | not read | refused | no answer | 2026-12-23 |
| `gulbenkian.pt` | Calouste Gulbenkian Foundation | `/wp-admin/` closed | [bar copying](https://gulbenkian.pt/termos-de-utilizacao/), silent on programs | allowed | facts only | 2026-12-24 |
| `www.gulf-times.com` | Gulf Times | `*`: some paths closed, a delay of 2 s | terms saved, not weighed | not read | not needed | 2027-01-02 |
| `gulfnews.com` | Gulf News | some paths closed (search, AJAX) | [terms](https://gulfnews.com/about-gulf-news/term-conditions): page is script-heavy, no clause found | allowed | judged on `robots.txt` alone; closed paths not read | 2026-12-16 |
| `gum.ru` | GUM | some paths closed | a public offer, silent on programs | allowed | closed paths not read | 2026-12-23 |
| `gumshara.com` | Gumshara | some paths closed | none linked from the pages read | allowed | the robots file also asks agents to have their user install a program from `shop.com`; not followed | 2026-12-22 |
| `gumshara.com.au` | the business of that name | no answer | not read | not read | the address does not answer | 2026-12-22 |
| `guomoruo.cssn.cn` | Guo Moruo Memorial Museum | none (404) | none linked | allowed | facts only; read on http, as its certificate is of another name | 2026-12-24 |
| `gurulist.net` | Gurulist | advert scripts closed | the legal notice bars scraping | refused | terms | 2026-12-24 |
| `www.guruwalk.com` | GuruWalk SL | some paths closed (bookings, calendars, messages) | [silent on automated reading](https://www.guruwalk.com/terms/terms_policy) | allowed | closed paths not read; the page speaks of a connector for AI assistants, which is not used | 2027-01-02 |
| `www.gw2ru.com` | ANO TV-Novosti (Gateway to Russia) | some paths closed | [bar copying](https://www.gw2ru.com/pages/rules): "Materials posted on the Services can be used only as prescribed by the Terms." Silent on robots and AI | allowed | names only recorded | 2026-10-24 |
| `gwanghwamun.seoul.go.kr` | Gwanghwamun Square (Seoul Metropolitan Government) | closes `*`, open to four search engines | not read | refused | the robots file only | 2026-12-24 |
| `www.gwkbali.com` (and `ticket.gwkbali.com`) | GWK Cultural Park | some paths closed (`/admin`, `/api`, `/studio`, `/_next`) | none linked | allowed | closed paths not read | 2026-12-22 |
| `gwzkrakow.pl` | Jewish Religious Community in Kraków | only `/wp-admin/` closed | none found: no link in the footer, guessed addresses answer 404 | allowed | facts only | 2026-12-24 |
| `gygl.beijing.gov.cn` | Beijing's park administration | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `www.gzt.com` | GZT | some paths closed | [bar copying](https://www.gzt.com/kurumsal/kullanimsartlari) | allowed | a bar on copying is no bar on reading; facts only; closed paths not read | 2026-12-22 |
| `habaguanexcuba.com` | no hotel firm any more: the address opens a page on writing résumés | redirects to another site | not read | refused | the lapsed domain of the Habaguanex hotels; no source | 2026-12-24 |
| `habanacultural.ohc.cu` | Habana Cultural, the cultural portal of the Oficina del Historiador | open to all | none linked from the home page | allowed | its directory pages and its monthly programmes in PDF | 2026-12-24 |
| `habanafilmfestival.com` | The film festival | the name does not resolve, with `www` too | not read | refused | no answer | 2026-12-24 |
| `www.habananuestra.cu` | Habana Nuestra, Oficina del Historiador | unreachable: the host does not resolve | not read | refused | — | 2026-12-24 |
| `www.habanaradio.cu` | Habana Radio, station of the Oficina del Historiador | unreachable: the certificate is of another host | not read | refused | — | 2026-12-24 |
| `www.habanos.com` | Habanos S.A. | `/wp-admin/` closed | [personal, non-commercial use, over 18](https://www.habanos.com/en/terms-and-conditions/), silent on automated reading | allowed | facts only; nothing of it was used | 2026-12-24 |
| `www.haber7.com` | Haber 7, news | some paths closed | [silent on automated reading](https://www.haber7.com/kullanim) | allowed | closed paths not read | 2026-12-22 |
| `www.haberturk.com` | Habertürk | some paths closed | [bar automated bulk collection and data mining](https://www.haberturk.com/kullanimkosullari) | refused | its terms | 2026-12-22 |
| `www.hacibekir.com` | Hacı Bekir, confectioner | none (an empty answer) | none linked | allowed | no rules, nothing bars reading | 2026-12-23 |
| `www.hackesche-hoefe.de` | Hackesche Höfe Berlin | `/preview/` and `/cms/` closed | [silent on automated reading](https://www.hackesche-hoefe.de/de/imprint) | allowed | closed paths not read | 2026-12-22 |
| `www.hadcoexperiences.com` | HADCO Experiences, who run the lodge at Asa Wright | `/wp-admin/` closed, `Crawl-delay: 10` | none found: the usual addresses lead to the home page; a privacy policy only | allowed | facts only | 2027-01-02 |
| `www.hafizmustafa.com` | Hafız Mustafa, confectioner | some paths closed; `ai-input=yes` | none linked | allowed | closed paths not read | 2026-12-23 |
| `www.haichangoceanpark.com` | Haichang Ocean Park | no answer in time | not read | refused | unreachable | 2027-01-02 |
| `www.haileselassie.net` | no publisher: the domain is for sale | open | of the domain seller | refused | no site there | 2026-12-23 |
| `hain.chinadaily.com.cn` | China Daily, Hainan | none (404) | those of `www.chinadaily.com.cn`: bar reprinting, silent on automated reading | allowed | facts only | 2027-01-02 |
| `www.hainan.gov.cn` | Hainan's provincial government (海南省人民政府) | none (`/robots.txt` redirects to a 404 page that holds no rules) | use that is not commercial is free within copyright law; reprints name the source; a commercial site may not link to it ([statement](https://www.hainan.gov.cn/hainan/footer/201808/138707442a63464e82619e24c0f729d8.shtml)) | allowed | facts only; to be judged again if the product turns commercial | 2027-01-02 |
| `haithabu-danewerk.de` | Archäologisches Landesmuseum / Stiftung Schleswig-Holsteinische Landesmuseen (World Heritage site's own site) | open (`User-agent: *` / `Disallow:` empty) | [bar copying](https://haithabu-danewerk.de/disclaimer/): § 3 "Die unerlaubte Vervielfältigung oder Weitergabe ... ist nicht gestattet"; silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; facts only recorded | 2026-10-26 |
| `hal.science` | HAL (CCSD) | `ClaudeBot`, `anthropic-ai`, `Claude-Web`, `ChatGPT-User` and others under `Disallow: /`; `*` some paths closed | [legal aspects](https://doc.hal.science/legal-aspects/): silent on automated reading | allowed | a refusal of training refuses no reading; one record's summary read | 2026-12-23 |
| `halalbooking.com` | HALALBOOKING Ltd. | some paths closed | [bar copying images](https://halalbooking.com/en-us/booking-conditions); silent on robots and AI | allowed | read; it names the Kalyan Minaret as history, not as a sight, so nothing of it counted | 2026-10-24 |
| `halktv.com.tr` | Halk TV, broadcaster | `Claude-User`, `ClaudeBot` and `anthropic-ai` under `Disallow: /` | not read | refused | its `robots.txt` | 2026-12-23 |
| `www.hallpax.com` | Hallpax | open | only a privacy policy | allowed | — | 2026-12-23 |
| `www.hambledoncottagemuseum.org.au` | Parramatta and District Historical Society | open; `Content-Signal: search=yes, ai-input=yes, ai-train=yes` | no terms found | allowed | — | 2026-12-22 |
| `hamdi.com.tr` | Hamdi Restaurant | open | none linked | allowed | nothing bars reading | 2026-12-23 |
| `hamsa.pl` | Hamsa restaurant | certificate for another name | *not read* | refused | failing certificate, with `www.` as without | 2026-12-24 |
| `handicrafts.nic.in` | Development Commissioner Handicrafts | no answer | not read | refused | did not answer on this day | 2026-12-23 |
| `hangang.seoul.go.kr` | Seoul Metropolitan Government, Han River parks | none | KOGL marks on its pages | allowed | - | 2026-12-24 |
| `www.happydaystravelblog.com` | Happy Days Travel Blog | none (empty) | not found | not read | its pages answer 404 | 2026-12-23 |
| `happygringo.com` | Happy Gringo, tour agency in Quito | allows Anthropic agents by name, `Claude-User` among them | [silent on automated reading](https://happygringo.com/terms-and-conditions/) | allowed | — | 2027-01-02 |
| `harborddiggers.com.au` | Mounties Group | some paths closed | no terms found; a privacy page only | allowed | closed paths not read | 2026-12-22 |
| `www.harbourtrust.gov.au` | Sydney Harbour Federation Trust | two files closed | [silent on automated reading](https://www.harbourtrust.gov.au/disclaimer/) | allowed | — | 2026-12-22 |
| `www.harita.gov.tr` | Harita Genel Müdürlüğü | not reached: timed out | not reached | not read | one try of 12 s | 2026-12-23 |
| `harris.krakow.pl` | Harris Piano Jazz Bar | only `/wp-admin/` closed | none found: no link in the footer, guessed addresses answer 404; all rights reserved | allowed | facts only | 2026-12-24 |
| `www.harryscafedewheels.com.au` | Harry's Cafe de Wheels | some paths closed | [silent on automated reading; copying needs leave](https://www.harryscafedewheels.com.au/terms) | allowed | closed paths not read | 2026-12-22 |
| `haryanaforest.gov.in` | Haryana Forest Department | administration path closed | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `haryanatourism.gov.in` | Haryana Tourism | no answer | not read | refused | did not answer on this day | 2026-12-23 |
| `havana-club.com` | Havana Club International | answers 403 | not read | refused | turns programs away | 2026-12-24 |
| `havanatimes.org` | Havana Times | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | none linked from the home page | allowed | a refusal of training refuses no reading; facts only | 2026-12-24 |
| `www.hawkesbury.nsw.gov.au` | Hawkesbury City Council | 403 | not read | refused | `robots.txt` itself answers 403 or a challenge | 2026-12-22 |
| `www.hazelhurst.com.au` | Sutherland Shire Council | 403 | not read | refused | `robots.txt` itself answers 403 or a challenge | 2026-12-22 |
| `www.hdg.de` | Stiftung Haus der Geschichte der Bundesrepublik Deutschland | open to `*` | [silent on automated reading](https://www.hdg.de/en/imprint) | allowed | nothing bars reading | 2026-12-22 |
| `www.headout.com` | Headout Inc. | some paths closed | [bar automated access](https://www.headout.com/terms-of-use/): § 9.2.2, "access, monitor or copy any Website Content using any robot; spider, scraper or other automated means" | refused | terms bar robots and scrapers, with no leave for an AI agent; nothing of it read | 2026-10-25 |
| `www.healthlandspa.com` | Health Land | open | none found | allowed | the page read holds no facts | 2026-12-24 |
| `heartofthecity.co.nz` | Heart of the City | open, `Crawl-delay: 10` | § 14 bars "a robot, spider, scraper or other automated means" | refused | the terms | 2026-12-23 |
| `heatherwick.com` | Heatherwick Studio | open | none linked, only a privacy policy | allowed | robots.txt | 2026-12-23 |
| `www.hedwigs-kathedrale.de` | St. Hedwigs-Kathedrale | addresses with `id=` and internal files closed | [silent on automated reading](https://www.hedwigs-kathedrale.de/impressum/) | allowed | closed paths not read | 2026-12-22 |
| `helderbergnaturereserve.co.za` | Friends of the Helderberg Nature Reserve | open | none linked | allowed | robots.txt | 2026-12-23 |
| `helenico.gob.mx` | Centro Cultural Helénico | open | none found | allowed | | 2026-12-23 |
| `www.helensville.co.nz` | Helensville Online | some paths closed | copyright notice against reproduction, silent on automated reading | allowed | facts only | 2026-12-23 |
| `www.helicopterscapetown.co.za` | Cape Town Helicopters | open | [Legal](https://www.helicopterscapetown.co.za/legal.html) | allowed | read: no ban on programs | 2026-12-23 |
| `hellomanly.com.au` | Hello Manly | one path closed | [reproduction by permission, silent on automated reading](https://hellomanly.com.au/terms-conditions/) | allowed | a fact is read, no text is copied | 2026-12-22 |
| `www.herengaanuku.govt.nz` | Herenga ā Nuku Aotearoa, the Outdoor Access Commission | none (404) | silent on programs | allowed | nothing refuses | 2026-12-23 |
| `www.heritage.go.kr` | Korea Heritage Service, heritage portal | `/heri/unified/` closed | the [Korea Heritage Service's](https://www.khs.go.kr/html/HtmlPage.do?pg=/guide/copyright.jsp&mn=NS_08_03), linked from its footer: KOGL, source named; silent on automated reading | allowed | closed path not read | 2026-12-24 |
| `www.heritage.nsw.gov.au` | New South Wales government | not reached | not read | refused | no answer | 2026-12-22 |
| `www.heritage.org.nz` | Heritage New Zealand Pouhere Taonga | none: the address answers with a page | bar copying save for private study and research; silent on robots | allowed | facts are read, no text copied; drawn by script, so read with a headless browser under our User-Agent | 2026-12-23 |
| `www.heritagehotelsofindia.com` | Heritage Hotels of India, Indianholiday | open | [silent on automated reading](https://www.heritagehotelsofindia.com/terms-and-conditions.html) | allowed | nothing bars reading; one page | 2026-12-23 |
| `hermanus-tourism.co.za` | Hermanus Tourism | open | none linked | allowed | robots.txt | 2026-12-23 |
| `www.hermanus.co.za` | hermanus.co.za | open | none linked | allowed | robots.txt; nothing used | 2026-12-23 |
| `hermanuswhalefestival.co.za` | Hermanus Whale Festival | open | none linked | allowed | robots.txt | 2026-12-23 |
| `www.heronsflight.co.nz` | Heron's Flight | some paths closed (Squarespace list) | silent on programs | allowed | closed paths not read | 2026-12-24 |
| `hetq.am` | Hetq | some paths closed | terms: no reproduction without consent; silent on automated reading | allowed | facts only | 2026-12-24 |
| `hhpress.am` | Hayastani Hanrapetutyun | none | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `www.hi.chinanews.com.cn` | China News Service, Hainan (中新网海南) | a few paths closed (some days of `/hnnew/`, `/part/`, `/iframe/`, `/hinew/`) | those of `www.chinanews.com.cn`: bar copying, silent on automated reading | allowed | facts only; closed paths not read | 2027-01-02 |
| `hi.wikipedia.org` | Wikipedia in Hindi | open | Wikimedia terms, as the other languages | allowed | read as the English one | 2026-12-23 |
| `hi.wikivoyage.org` | Wikimedia Foundation (Wikivoyage, content under CC BY-SA 4.0) | some paths closed | [allow, limit the rate](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | through the Action API, one request at a time, under Wikimedia's API rules (`/w/` is closed to crawlers, not to that API, ADR-0148); other closed paths not read | 2026-10-02 |
| `www.hieizan.gr.jp` | Hieizan-Biwako DMO (一般社団法人 比叡山・びわ湖DMO) | some paths closed | [silent on automated reading; copying only for personal or household use](https://www.hieizan.gr.jp/policy/) | allowed | closed paths not read | 2026-12-21 |
| `highfest.am` | High Fest | open | home page did not answer | refused | no answer | 2026-12-24 |
| `www.highfielddonkeys.nz` | Highfield Garden Reserve and Donkey Society | open; its content signal allows AI input | none on the site; copyright line in the footer | allowed | home page opened for the footer | 2026-12-24 |
| `hiking.biji.co` | Biji, walkers' site, Taiwan | open but for searches | biji.co/privacy read: no copying on, no evading robots | allowed | facts only | 2027-01-02 |
| `www.hilton.com` | Hilton | read | not read | not read | terms still owed; no page read | 2026-12-23 |
| `himetop.unicampus.it` | Università Campus Bio-Medico di Roma | open | none linked, only a privacy page | allowed | nothing bars reading | 2026-12-23 |
| `www.hinduismtoday.com` | Himalayan Academy, Hinduism Today | open | [bar copying and passing on, silent on automated reading](https://www.hinduismtoday.com/terms-and-conditions) | allowed | facts only | 2027-01-02 |
| `www.hindustantimes.com` | Hindustan Times | no rules served | bar robots and page-scraping | refused | terms | 2026-12-23 |
| `www.hinews.cn` | 南海网 (Hainan's news portal) | none (404) | its legal notice is on `emarketing.hinews.cn`, which answers 403 | refused | the terms cannot be read by our agent | 2027-01-02 |
| `www.historicalvillage.org.nz` | Howick Historical Village | some paths closed, the same for named AI programs | reproduction needs permission; silent on automated reading | allowed | facts only | 2026-12-24 |
| `historiccafesroute.com` | Historic Cafés Route | an HTML page, so no rules | legal page and privacy policy, silent on reading | allowed | — | 2026-12-24 |
| `historicengland.org.uk` | Historic England | answers 403 (an unavailable file) | [not read](https://historicengland.org.uk/terms/website-terms-conditions/open-data-hub/) | refused | every page fetched answers 403: `robots.txt` and the open-data hub's terms page | 2026-10-25 |
| `www.historyextra.com` | Our Media (HistoryExtra) | `ClaudeBot` under `Disallow: /`; `Content-Signal: search=yes, ai-train=no` | not read | refused | the fetch tool declines the host, so no page of it can be read | 2026-10-25 |
| `historyhit.com` | Hit Networks Ltd (History Hit) | some paths closed (`/wp/wp-admin/`) | [bar harvesting](https://www.historyhit.com/terms-and-conditions/): clause 4(b) bars users to "Harvest Content or IP addresses" | refused | terms bar harvesting the content, read as a bar on mining, with no leave for an AI agent; nothing of it read | 2026-10-24 |
| `historymuseum.am` | History Museum of Armenia | some paths closed | terms of ticket sale and privacy page: silent on automated reading | allowed | facts only | 2026-12-24 |
| `historyservicesnswblog.blogspot.com` | History Services NSW, a historian's blog | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.hkw.de` | Haus der Kulturen der Welt (KBB GmbH) | system paths and `/hkw-de/` closed | [silent on automated reading](https://www.hkw.de/en/impressum) | allowed | closed paths not read; storing or processing its contents in other publications needs leave: facts are taken, no text or picture | 2026-12-22 |
| `www.hkwb.net` | 海口网 | none (404) | drawn by scripts | not read | not needed | 2027-01-02 |
| `www.hmdb.org` | Historical Marker Database | some paths closed; `Content-Signal: ai-input=yes, ai-train=no` | [silent on automated reading](https://www.hmdb.org/terms.asp) | allowed | the signal welcomes a model's input; closed paths not read | 2026-12-23 |
| `www.hms.heritage.nsw.gov.au` | New South Wales government | 403 | not read | refused | `robots.txt` itself answers 403 or a challenge | 2026-12-22 |
| `hn.mountqixian.com` | Qixianling | the name does not exist | not read | refused | dead address | 2027-01-02 |
| `www.hndaily.com.cn` | 海南日报 | 403 | not read | refused | 403 to our agent | 2027-01-02 |
| `hodjapasha.com` | Hodjapasha Culture Center | none (an empty file) | [silent on automated reading](https://hodjapasha.com/terms-and-conditions.html) | allowed | nothing bars reading | 2026-12-22 |
| `www.hok.com` | HOK, architects | closes nothing that is read here | [terms](https://www.hok.com/terms-of-use/) bar copying, silent on automated reading | allowed | facts only | 2027-01-02 |
| `www.hola.com` | HOLA, S.L. | some paths closed (`/archivo/`, `/comentarios/`, `/tools/`, `/a/`) | [Aviso legal](https://www.hola.com/aviso-legal/): no clause on robots, scraping, mining or AI found | allowed | closed paths not read | 2026-12-16 |
| `www.holy-trinity.org.nz` | Holy Trinity Cathedral | open; `Content-Signal: search=yes, ai-input=yes, ai-train=yes` | no terms page | allowed | the signal allows it | 2026-12-23 |
| `www.holzmarkt.com` | Holzmarkt 25 | 403 | not read | refused | 403 to our client; linked as a website only | 2026-12-22 |
| `www.homedit.com` | Homedit | open | [terms](https://www.homedit.com/terms-of-service/): page did not load as text | allowed | judged on `robots.txt` alone; a content blog, weak | 2026-12-16 |
| `homegrown.co.in` | Homegrown, magazine | everything open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.homofaber.com` | Homo Faber (Michelangelo Foundation) | some paths closed | [personal, non-commercial use; silent on automated reading](https://www.homofaber.com/en/info/terms) | allowed | one page read, on the Meros paper mill | 2026-12-22 |
| `www.hookedonafrica.co.za` | Hooked On Africa Fishing Charters | only /wp-admin/ closed | [Terms](https://www.hookedonafrica.co.za/terms-conditions/) | allowed | read: no ban on programs | 2026-12-23 |
| `hops-and-barley-berlin.de` | Hops & Barley | `/contao/` closed | [silent on automated reading](https://hops-and-barley-berlin.de/impressum.html) | allowed | closed path not read | 2026-12-22 |
| `www.hordernpavilion.com.au` | Hordern Pavilion | not reached | not read | not read | no answer in December 2026 | 2026-12-22 |
| `horosho-tam.ru` | Horosho Tam, a guide | some paths closed; `ai-input=yes` and `ai-train=no` | bar any copying or use without the holder's consent (`/legal/terms`) | not used | the terms | 2026-12-23 |
| `www.horseranch.de` | once the Green Horse Ranch, Pululahua | none (404) | no terms page at the usual addresses (404) | allowed | the address is no longer the ranch's: in January 2027 it shows an offer to sell the domain, and nothing of it is used | 2027-01-02 |
| `hortus.msu.ru` | Aptekarsky Ogorod, Moscow University | open | none on programs | allowed | — | 2026-12-23 |
| `www.horyuji.or.jp` | Hōryū-ji | unreachable (the certificate failed to verify) | not read | refused | unreachable; to be read again | 2026-12-21 |
| `www.hospitalitymagazine.com.au` | Hospitality Magazine (Intermedia) | open | none linked from the pages read | allowed | — | 2026-12-22 |
| `www.hostelworld.com` | Hostelworld.com Limited | some paths closed (app, API, search, account) | [bar robots](https://www.hostelworld.com/legal/hostel-terms-and-conditions/): 7.4(a) bars accessing or copying content "using any robot, spider, scraper or other automated means" | refused | terms bar robots and scraping; its blog page on the island was not read | 2026-12-18 |
| `www.hotellavillachiquitana.com` | Hotel La Villa Chiquitana, San José de Chiquitos | open | none found | allowed | nothing refuses | 2026-12-24 |
| `www.hotelmanagement.com.au` | Hotel Management | open | none linked from the pages read | allowed | — | 2026-12-22 |
| `hotelravesis.com` | Hotel Ravesis | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.hotelsevillahabana.com` | an unofficial booking page for Hotel Sevilla | names a sitemap only | not read | not read | its home page alone, which calls itself unofficial; not used | 2026-12-24 |
| `hotspringflower.gov.taipei` | Taipei's hot spring pages (台北溫泉情報站), Department of Economic Development | none (404) | the city's open data declaration, as `www.gov.taipei` | allowed | nothing refuses | 2027-01-02 |
| `hotspringmuseum.taipei` | Beitou Hot Spring Museum, Taipei City | open but `/admin/` | its [copyright statement](https://hotspringmuseum.taipei/content.aspx?id=150) is drawn by a script: the saved page holds no text | allowed | nothing refuses; facts only | 2027-01-02 |
| `www.hpigeopark.org` | Heping Island Geopark, Keelung (和平島地質公園) | open; a `Content-Signal: search=yes, ai-input=yes` for one named bot | [privacy page](https://www.hpigeopark.org/privacy), silent on programs | allowed | facts only | 2027-01-02 |
| `hpip.org` | Heritage of Portuguese Influence, the Gulbenkian Foundation's encyclopaedia | the certificate fails | not reached | refused | the certificate does not hold | 2026-12-24 |
| `hpj.asj-oa.am` | Historical-Philological Journal, by its name | `*` under `Disallow: /` | not read | refused | closed to every agent not named | 2026-12-24 |
| `hq.news.cn` | Xinhua, Hainan | none (404 over http; https does not answer) | those of `www.news.cn`: bar reprinting, silent on automated reading | allowed | facts only | 2027-01-02 |
| `hq.xinhuanet.com` | Xinhua, Hainan | none (404) | those of `www.news.cn` | allowed | facts only | 2027-01-02 |
| `hram-alekseevskii.ru` | an unknown holder of a lapsed domain | open | not read | refused | the domain no longer belongs to the parish of St Alexius in Samarkand: it leads to an advertisement of casinos | 2026-12-22 |
| `www.hrcm.ntpc.gov.tw` | New Taipei City, High Riverbank Construction Management Office | open but for `AhrefsBot` | the open-data declaration of the city's sites, linked in the footer | allowed | facts only | 2027-01-02 |
| `www.hrw.org` | Human Rights Watch | some paths closed, not those read | permissions page: Creative Commons licence | allowed | — | 2026-12-23 |
| `www.hshgroup.com` | Hongkong and Shanghai Hotels | some paths closed | none linked from the home page | allowed | facts only | 2026-12-24 |
| `www.ht.org.tw` | Xingtian Temple, Taipei (行天宮) | open but some system folders | none linked on the home page | allowed | nothing refuses; facts only | 2027-01-02 |
| `htctt.org` | Holy Trinity Cathedral, Port of Spain | shop and service paths closed | none found | allowed | closed paths not read | 2027-01-02 |
| `www.huasenghong.com` | Hua Seng Hong | `/include/`, `/page/` closed | privacy policy only | allowed | facts only | 2026-12-24 |
| `www.huashan1914.com` | Huashan 1914 Creative Park | addresses with a query closed, and the search and member pages | [privacy page](https://www.huashan1914.com/w/huashan1914/privacy), silent on programs | allowed | closed paths not read | 2027-01-02 |
| `hugenoot.org.za` | Huguenot Society of South Africa | open | none linked | allowed | robots.txt | 2026-12-23 |
| `huguangguildhall.com` | looks like a ticket agent | `/wp-admin/` closed | none linked | allowed | nothing taken from it | 2026-12-24 |
| `humayunstombmuseum.com` | Humayun's Tomb museum | no answer | not read | refused | did not answer on this day | 2026-12-23 |
| `www.humboldtforum.org` | Stiftung Humboldt Forum im Berliner Schloss | `/wp-admin/` closed | [silent on automated reading](https://www.humboldtforum.org/de/impressum/); copying of contents or whole pages is barred | allowed | closed path not read; facts are taken, no text or picture | 2026-12-22 |
| `www.hurremsultanhamami.com` | Hürrem Sultan Hamam | some paths closed; `Content-Signal: ai-train=no, use=reference`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | none linked, only privacy notices | allowed | a refusal of training only; closed paths not read | 2026-12-23 |
| `www.hurriyetdailynews.com` | Hürriyet Daily News | some paths closed | [silent on automated reading](https://www.hurriyetdailynews.com/privacy-policy), a privacy policy, the only page linked | allowed | closed paths not read | 2026-12-22 |
| `hushardzan.am` | the state register of monuments, by its name | `Crawl-delay: 3` | not read | refused | its site map holds made-up addresses alone: it looks taken over | 2026-12-24 |
| `hyperallergic.com` | Hyperallergic | open but for service folders | bar copying | refused | the terms; one page was opened, its text is shut off, and nothing of it was used | 2026-12-24 |
| `hyurservice.com` | Hyur Service | some paths closed | terms of booking and privacy page: silent on automated reading | allowed | facts only | 2026-12-24 |
| `i-discoverasia.com` | iDiscover | open | none found | allowed | facts only | 2026-12-24 |
| `i-escape.com` | i-escape, a hotel guide | open but for booking paths | A7.3 bars robots, scraping and deep links | refused | the terms bar robots; no page read | 2026-12-22 |
| `iamvenezuela.org` | IAM Venezuela, a register of the country's monuments | shop paths closed | none found: `/terms`, `/legal/` and `/privacy-policy/` answer with the home page, which links none | allowed | nothing refuses | 2026-12-27 |
| `www.iat.pr.gov.br` | Instituto Água e Terra, Government of Paraná | Drupal default, core/admin paths closed | no terms page linked | allowed | closed paths not read | 2026-10-26 |
| `iatp.am` | HaykNet | none | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `www.ib.unam.mx` | Instituto de Biología (UNAM) | none (404) | none found | allowed | | 2026-12-23 |
| `www.ibarra.gob.ec` | GAD Municipal de Ibarra | none (404) | no terms page linked (an information security policy only) | allowed | — | 2027-01-02 |
| `ibiblio.org` | ibiblio, a library of the University of North Carolina; the lighthouse directory by Russ Rowlett | delay of 2 seconds; some paths closed, the directory open | none found at the usual addresses | allowed | facts only | 2026-12-24 |
| `www.iccrom.org` | ICCROM, the centre for the conservation of cultural property | service paths closed | a privacy page with no rule for readers | allowed | nothing refuses; facts only | 2026-12-24 |
| `iccsydney.com.au` | ICC Sydney | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `icebergs.com.au` | Bondi Icebergs Club | `/wp-admin` closed | no terms found, a privacy page only | allowed | — | 2026-12-22 |
| `ich.unesco.org` | UNESCO (Intangible Cultural Heritage) | `ClaudeBot` grouped with GPTBot, CCBot and others under `Disallow: /`; `Content-Signal: search=yes,ai-input=yes,ai-train=no`; `*` open; the shorter file served to a `Claude-User` string says the same | [bar mining, bar automated access, bar AI use, allow](https://www.unesco.org/en/terms-use): § 5 permits "retrieval of individual Materials by an Artificial Intelligence System" to answer a user's query, crediting UNESCO, keeping nothing beyond the answer, with no bulk extraction (terms of 2026-09-15) | allowed | the file refuses training and signals `ai-input=yes`, and the terms' § 5 is the leave: a few pages, one at a time, names only, UNESCO credited (#2012); it was refused on 2026-10-25 under the rule that refused any site naming an Anthropic agent | 2026-10-25 |
| `www.icm.gov.mo` | Cultural Affairs Bureau of the Macao SAR Government | some paths closed; `ClaudeBot` under `Disallow: /`, a refusal of training | no terms page linked (privacy policy only) | allowed | closed paths not read | 2026-10-26 |
| `www.icnf.pt` | ICNF, the nature conservation institute | open | not read | not used | its pages are drawn by a script | 2026-12-24 |
| `www.iconsiam.com` | Iconsiam Co. | the address answers with a page of the site | privacy policy only | allowed | no page of it could be saved; not cited as a source | 2026-12-24 |
| `id.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher and terms; robots.txt read, articles open; a few pages, one at a time; `/w/`, `/api/` and special pages not read | 2026-12-22 |
| `id.wikivoyage.org` | Wikimedia Foundation (Wikivoyage, content under CC BY-SA 4.0) | some paths closed | [allow, limit the rate](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | through the Action API, one request at a time, under Wikimedia's API rules (`/w/` is closed to crawlers, not to that API, ADR-0148); other closed paths not read | 2026-10-02 |
| `www.idctravel.com` | IDC Travel | `/wp-includes/`, `/go.php` closed | booking terms, silent on programs | allowed | facts only | 2026-12-24 |
| `www.idealista.pt` | idealista | answers a 403 challenge page | not read | refused | answers a challenge page; its fountains article was not read | 2026-10-24 |
| `idegeo.centrogeo.org.mx` | CentroGeo | `/cgi-bin/`, `/api/`, `/static/`, `/uploaded/` closed | no terms page found; licence stated per dataset | allowed | documented WFS and CSW | 2026-12-23 |
| `www.idep.gob.pe` | IDEP, Peru's spatial data infrastructure | none (404) | not read | allowed | judged on `robots.txt` alone; nothing read | 2026-12-23 |
| `idi.mne.gov.pt` | the diplomatic institute of Portugal's foreign ministry | service paths closed | none found | allowed | nothing refuses; facts only | 2026-12-24 |
| `www.idntimes.com` | PT Media Putra Nusantara (IDN Media, IDN Times) | some paths closed (query strings, search); no Anthropic agent named | [bar scraping of paid articles](https://www.idntimes.com/info/terms-of-services): § 10 bars "pengambilan data secara otomatis (scraping, crawling, harvesting) terhadap Artikel Login", for AI training among other ends, and bots used to obtain IDN Gold or promotions; § 3 bars copying the platform's content without written leave | allowed | the bar on scraping reaches only its login and paid articles, which are not read; a bar on copying is no bar on reading; free articles only, a few pages, one at a time; names only recorded | 2026-12-17 |
| `idpc.ma` | IDPC, Morocco's cultural heritage inventory (the publisher's full name not read) | unreachable (the name does not resolve) | not read | refused | unreachable; to be read again | 2026-12-13 |
| `idrb.com` | Icebergs Dining Room and Bar | open | none linked from the pages read | allowed | — | 2026-12-22 |
| `iett.istanbul` | İETT, the city's transport company | some paths closed | none linked | allowed | closed paths not read | 2026-12-23 |
| `if.com.au` | IF Magazine | open | none on reading | allowed | nothing bars a reader | 2026-12-22 |
| `ifan.ucad.sn` | IFAN | open | none found | allowed | no page of it used | 2026-12-24 |
| `www.ifez.go.kr` | Incheon Free Economic Zone | closes promo and journal | none found | allowed | not used | 2026-12-24 |
| `ifly.com.au` | iFLY Australia | `/basket` and `/ajax.php` closed | [bar reproduction, silent on automated reading](https://ifly.com.au/legal-info/goldcoast-downunder-legal-info) | allowed | a fact is read, no text is copied | 2026-12-22 |
| `ifs.sn` | Institut français du Sénégal | some paths closed | [silent](https://ifs.sn/mentions-legales/) | allowed | nothing refuses | 2026-12-24 |
| `www.igds.org` | International Association of Department Stores | open | none on reading | allowed | nothing bars a reader | 2026-12-22 |
| `www.igepn.edu.ec` | Instituto Geofísico, Escuela Politécnica Nacional | service paths closed | no terms page linked | allowed | — | 2027-01-02 |
| `www.igfm.sn` |  | read | not read | not read | only robots.txt read; no page opened | 2026-12-24 |
| `ignca.gov.in` | Indira Gandhi National Centre for the Arts | 403 | not read | refused | answers 403 to programs | 2026-12-23 |
| `www.ihchina.cn` | China National Academy of Arts, the register of living heritage | none (404) | [bar commercial use, ask for the source to be named, silent on automated reading](https://www.ihchina.cn/about/206.html) | allowed | facts only; one page was read before its robots file and notice were | 2026-12-24 |
| `ikweli.co.mz` | Ikweli, a newspaper of Nampula | service paths closed | a privacy page with no rule for readers, no terms | allowed | nothing refuses; facts only | 2026-12-24 |
| `www.iletisim.gov.tr` | Directorate of Communications (Presidency of Turkey) | `Content-Signal: ai-input=no` | not read | refused | the signal refuses a model's input | 2026-12-22 |
| `ilhademocambique.co.mz` | formerly a guide to the Island of Mozambique | sends to a betting site | not read | refused | the address has been taken over | 2026-12-24 |
| `www.ilmeteo.net` | iLMeteo.net | some paths closed (`/pruebas-publi/*`, `/s=*`) | not read | allowed | closed paths not read | 2026-12-16 |
| `www.ilpd.ac.rw` | Institute of Legal Practice and Development (Rwanda) | some paths closed (query and private paths) | no terms page linked | allowed | closed paths not read | 2026-10-26 |
| `www.ilpost.it` | Il Post, newspaper | some paths closed; `GPTBot` and `PerplexityBot` under `Disallow: /` | [silent on automated reading](https://www.ilpost.it/condizioni-generali/) | allowed | closed paths not read; facts only | 2026-12-24 |
| `imachupicchu.com` | iMachupicchu (ticket and tour agency) | some paths closed | [silent on automated reading](https://imachupicchu.com/terms-conditions/) | allowed | only `/wp-admin/` is closed | 2026-12-21 |
| `www.imaxsydney.com.au` | IMAX Sydney | not reached | not read | not read | no answer in December 2026 | 2026-12-22 |
| `imfree.tours` | I'm Free Tours | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `img.wanwang.xin` | Alibaba Cloud, the picture store of the ski village's site | none (404) | none linked | allowed | the price cards of the ski village alone | 2026-12-24 |
| `imhofffarm.co.za` | Imhoff Farm | only a trap path closed | [Terms](https://imhofffarm.co.za/terms-conditions/) | allowed | terms read: no ban on programs | 2026-12-23 |
| `imli.ru` | Gorky Institute of World Literature | `Crawl-delay: 30` | not read | allowed | no page read | 2026-12-23 |
| `www.immobiliare.it` | Immobiliare.it | open | not read | refused | the page answered 403 to the fetch tool; nothing read | 2026-12-16 |
| `imperialerskineville.com.au` | The Imperial, Erskineville | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `imyerevan.com` | Yerevan Productions | open | the terms link leads to an archive, not read | allowed | facts only | 2026-12-24 |
| `inah.gob.mx` | INAH | as `www.inah.gob.mx` | as `www.inah.gob.mx` | allowed | the same site without www; one bulletin read | 2026-12-23 |
| `www.inah.gob.mx` | Instituto Nacional de Antropología e Historia (Gobierno de México) | some paths closed (Joomla system paths; `/images/` open) | [silent on automated reading](https://www.gob.mx/terminos) (the footer's terms are gob.mx's, already in the table) | allowed | closed paths not read | 2026-10-26 |
| `inba.gob.mx` | INBAL | 403 | not read | refused | no page read | 2026-12-23 |
| `inbound.visitzanzibar.go.tz` | Zanzibar Commission for Tourism, the insurance of visitors | none: the address answers the page itself | not read | not read | no page of it was needed | 2027-01-02 |
| `incarail.com` | Inca Rail S.A. | open | [silent on automated reading](https://incarail.com/es/centro-de-ayuda/terminos-y-condiciones) | allowed | facts, not text | 2026-12-21 |
| `www.incheon.go.kr` | City of Incheon | none | copyright page read | allowed | not used | 2026-12-24 |
| `incredibleindia.gov.in` | Ministry of Tourism, India | open for `*`, `Claude-User` and `ClaudeBot`, one content path closed | silent on automated reading (`www.incredibleindia.gov.in/en/terms-of-use`) | allowed | the address without www of a site already in the table | 2026-12-23 |
| `www.incredibleindia.gov.in` | Ministry of Tourism, Government of India | open | [silent on automated reading](https://www.incredibleindia.gov.in/en/terms-of-use) | allowed | — | 2026-10-02 |
| `www.indagare.com` | Indagare | 403 | not read | refused | the site refuses programs | 2026-12-24 |
| `www.indembassybern.gov.in` | Embassy of India, Berne | open | not read | allowed | nothing bars reading; facts only | 2026-12-23 |
| `indiabiennale.culture.gov.in` | Ministry of Culture, India | `/api/`, `/admin/` closed | none found | allowed | nothing bars reading | 2026-12-23 |
| `www.indiacitywalks.com` | India City Walks, City Explorers | open | [silent on automated reading](https://www.indiacitywalks.com/terms-conditions/) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `indiago.app` | India GO, travel guide | open | [silent on automated reading](https://indiago.app/terms) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `indiahabitat.org` | India Habitat Centre | no robots.txt | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `indialegallive.com` | India Legal | closes `ClaudeBot` only | not read | refused | its pages answer 403 to programs | 2026-12-23 |
| `indianairforce.nic.in` | Indian Air Force | no answer | not read | refused | no connection | 2026-12-23 |
| `indianchristiansunited.org` | church directory | no answer | not read | refused | certificate error | 2026-12-23 |
| `indianexpress.com` | The Indian Express, newspaper | closes `Claude-User` | not read | refused | robots.txt | 2026-12-23 |
| `www.indianfoodfreak.com` | Indian Food Freak, restaurant reviews | admin pages closed | silent | allowed | nothing bars reading; facts only | 2026-12-23 |
| `indiankanoon.org` | Indian Kanoon, court judgments | answers 403 | not read | refused | the site turns robots away | 2026-12-23 |
| `indianmasterminds.com` | Indian Masterminds, news site | open but `/hindi/` | [bar "automated tools, bots or scraping methods to extract or collect website content"](https://indianmasterminds.com/terms-of-use/) | refused | one page was read before the terms were; it is deleted and no file uses it | 2026-12-23 |
| `indianprinterpublisher.com` | Indian Printer and Publisher | 403 | not read | refused | answers 403 to programs | 2026-12-23 |
| `indianrdc.mod.gov.in` | Republic Day site, Ministry of Defence | no answer | not read | refused | the name does not resolve | 2026-12-23 |
| `indiarailinfo.com` | India Rail Info | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `www.indiatimes.com` | Times Internet, whose terms cover The Times of India | open | bar robots and scrapers | refused | terms | 2026-12-23 |
| `indiatradefair.com` | India Trade Promotion Organisation | 403 | not read | refused | answers 403 to programs | 2026-12-23 |
| `www.indiatvnews.com` | India TV, news | some paths closed | [bar tools only at "an unreasonable load … except as permitted by our robots.txt policy"](https://www.indiatvnews.com/cms/terms-of-use) | allowed | one page at a time, a second apart | 2026-12-23 |
| `indielisboa.com` | IndieLisboa | open | none found | allowed | facts only | 2026-12-24 |
| `www.indoindians.com` | Indoindians, a guide for residents of Indonesia | nothing closed | a disclaimer and a copyright line | allowed | nothing refuses | 2026-12-24 |
| `www.indonesia.travel` | Ministry of Tourism of the Republic of Indonesia | open | [bar automated access](https://www.indonesia.travel/gb-en/terms-conditions/) | refused | terms bar robots, automated access or mining, with no leave for an AI agent | 2026-10-02 |
| `indonesiaexpat.id` | Indonesia Expat, a magazine | open | none seen; the footer has a copyright line | allowed | one page read | 2026-12-22 |
| `indonesiakaya.com` | Indonesia Kaya (a cultural portal of Bakti Budaya Djarum Foundation) | open (`*` with an empty `Disallow`); `www.` redirects here | [silent on automated reading](https://indonesiakaya.com/peraturan-ketentuan/): its rules govern what users post and the content they copy from elsewhere | allowed | — | 2026-12-17 |
| `indopacificimages.com` | Indopacific Images, a dive photographer's guide | `Allow: /` | none linked | allowed | robots.txt is open, and the site states no terms of use | 2026-12-22 |
| `www.ine.gov.mz` | Mozambique's National Institute of Statistics | the certificate fails | not reached | refused | the certificate does not hold | 2026-12-24 |
| `www.inegi.org.mx` | INEGI | some `/catalog/` paths closed | [allow reuse with credit](https://www.inegi.org.mx/inegi/terminos.html) | allowed | closed paths not read | 2026-12-23 |
| `inet.detik.com` | detikcom | open (`User-agent: *` / `Allow: /`; no Anthropic agent named) | [allow](https://www.detik.com/copyright) (the table's detik terms) | allowed | — | 2026-10-24 |
| `www.infobae.com` | Infobae | closes /buscador and /metrics | bar reproduction, silent on automated reading | allowed | facts only | 2026-12-23 |
| `infobluemountains.net.au` | Info Blue Mountains | six paths closed | none found, a copyright line only | allowed | — | 2026-12-22 |
| `www.infopedia.pt` | Infopédia | `ClaudeBot`, `anthropic-ai`, `Claude-Web` under `Disallow: /`, a refusal of training; `*` open with `Content-Signal: search=yes,ai-train=no,use=reference` | not read | allowed | judged on `robots.txt` alone; a refusal of training refuses no reading (#2012); nothing of it read | 2026-12-18 |
| `infopublik.id` | InfoPublik, the communication ministry's news portal | `/mc/` closed | all rights reserved and no terms | allowed | nothing refuses | 2026-12-24 |
| `www.infoquest.co.th` | InfoQuest (Dataxet) | open | [bar storing what is not a press release](https://www.infoquest.co.th/terms) (2.4) | refused | terms; nothing read | 2026-12-24 |
| `informacoeseservicos.lisboa.pt` | City of Lisbon | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference` (www.lisboa.pt) | not read | refused | the site refuses programs (403) | 2026-12-24 |
| `www.infosculturedufaso.net` | Infos Culture du Faso | open | [silent on automated reading](https://www.infosculturedufaso.net/conditions-generales-dutilisation/) | allowed | — | 2026-12-22 |
| `www.infraestructurapublica.cl` | Consejo de Políticas de Infraestructura (CPI); its pages redirect to cpichile.org | redirects to cpichile.org, whose `Claude-User` group leaves `/` open (`ClaudeBot`, `anthropic-ai` under `Disallow: /`) | no terms page linked (cpichile.org links a privacy policy only) | allowed | a refusal of training refuses no reading (#2012) | 2026-10-25 |
| `www.infraestruturasdeportugal.pt` | Infraestruturas de Portugal | service paths closed | [terms of use](https://www.infraestruturasdeportugal.pt/pt-pt/termos-de-utilizacao-ip), silent on programs | allowed | no fact taken | 2026-12-24 |
| `www.infrastructure.nsw.gov.au` | Infrastructure NSW | open | allow use that is not commercial | allowed | nothing bars a reader | 2026-12-22 |
| `www.inkl.com` | inkl | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `inmobiliario.do` | Inmobiliario.do | answers 403 | not read | refused | unreachable to programs | 2026-12-24 |
| `inmon.ru` | Ivanovsky Convent | open | none linked | allowed | — | 2026-12-23 |
| `www.innerwest.nsw.gov.au` | Inner West Council | some paths closed; `Crawl-delay: 10` | no terms found | allowed | closed paths not read; one page in ten seconds | 2026-12-22 |
| `www.inp.rnrt.tn` | Institut National du Patrimoine (Tunisia) | unreachable (timeout) | not read | refused | unreachable; to be read again | 2026-12-13 |
| `inshorts.com` | Inshorts, news digest | everything open but `/safe_redirect` | [bar "any robot, spider, retrieval application"](https://inshorts.com/tnc) from the App and its content | refused | one page was read before the terms were; it is deleted and no file uses it | 2026-12-23 |
| `insidegovernment.co.nz` | Inside Government NZ | open | no terms page found | allowed | dated news of the council's works; facts only | 2026-12-23 |
| `insideretail.com.au` | Inside Retail | some paths closed | bar copying, silent on reading | allowed | closed paths not read | 2026-12-22 |
| `www.insightguides.com` | Apa Digital AG (Insight Guides) | some paths closed | [not read](https://www.insightguides.com/static_page/insight-guides-terms-conditions) | allowed | closed paths not read | 2026-10-02 |
| `insights.masterworks.com` | Masterworks (art-investment platform's editorial blog) | open (`Disallow:` empty) | not read: [the terms page](https://www.masterworks.com/about/terms) renders only with JavaScript; judged on `robots.txt` alone | allowed | — | 2026-10-24 |
| `www.institutfrancais-senegal.com` | Institut français (old site) | answers 429 | not read | refused | its robots file could not be read; the house now uses `ifs.sn` | 2026-12-24 |
| `instituto-camoes.pt` | Camões, Portugal's institute for cooperation and language | service paths closed | none found | allowed | nothing refuses; facts only | 2026-12-24 |
| `insureandgo.com.au` | Europ Assistance Australia Pty Ltd (Insure&Go) | some paths closed (`User-agent: *` closes `/travel-hub/category`, `/quickquote/`, `/press-information`) | no terms page linked (privacy policy and policy wordings only) | allowed | read; nothing counted (the page was a list of articles) | 2026-10-24 |
| `www.intachdelhichapter.org` | INTACH, Delhi chapter | no answer | not read | refused | did not answer on this day | 2026-12-23 |
| `integracja.gugik.gov.pl` | Head Office of Geodesy and Cartography, joined county services | all closed save the home page, `/index.php` and `/cgi-bin/` | *not read*: `/warunki-wykorzystania.html` is closed to programs | allowed | open paths only; judged on `robots.txt` | 2026-12-24 |
| `interesante.com` | Interesante | closes /wp-admin/ | only a privacy notice | allowed | closed path not read | 2026-12-23 |
| `interestingengineering.com` | — | `anthropic-ai`, `Claude-Web`, `ClaudeBot` under `Disallow: /`, a refusal of training | [bar automated access](https://interestingengineering.com/tos), § 14(j): "use any robot, spider, scraper, or other automated means to access the Website for any purpose" | refused | terms bar robots and automated access; nothing of it read | 2026-10-25 |
| `www.interfax.ru` | Interfax | some paths closed | `/license`, silent on programs | allowed | read, not cited | 2026-12-23 |
| `www.international.ucla.edu` | UCLA International Institute | system paths closed (`/images`, `/media`, admin) | not read | allowed | closed paths not read | 2026-10-26 |
| `www.internationaltowers.com` | International Towers, Barangaroo | eight paths closed | [bars reproduction, silent on automated reading](https://www.internationaltowers.com/disclaimer) | allowed | a fact is read, no text is copied | 2026-12-22 |
| `intervenciones.inah.gob.mx` | Museo Nacional de las Intervenciones (INAH) | none (404) | those of gob.mx, silent on automated reading | allowed | | 2026-12-23 |
| `intl.dpm.org.cn` | Palace Museum, English | none (404) | none linked but a [privacy policy](https://intl.dpm.org.cn/detail/326.html) | allowed | facts only | 2026-12-24 |
| `intotravelchina.com` | Into Travel China, tours | a few paths closed | its terms are named in the footer without an address | not read | not needed | 2027-01-02 |
| `www.intrepidtravel.com` | Intrepid Travel, a tour firm | searches, accounts and technical paths closed | [booking terms alone, silent on automated reading](https://www.intrepidtravel.com/terms) | allowed | closed paths not read; facts only | 2027-01-02 |
| `investinchina.chinadaily.com.cn` | China Daily, regions' pages | none (404) | those of `www.chinadaily.com.cn` | allowed | facts only | 2027-01-02 |
| `inviaggio.touringclub.it` | Fondazione Touring Club Italiano | open | [silent on automated reading](https://www.touringclub.it/termini-e-condizioni) | allowed | — | 2026-10-02 |
| `invino.am` | In Vino, Yerevan | a comment asks assistants to have their user install a file from another site | privacy page only | refused | a planted instruction in `robots.txt`; never followed | 2026-12-24 |
| `www.inyourpocket.com` | In Your Pocket | open to `*`; `Content-Signal: ai-train=no, use=reference`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | none linked, only a privacy page | allowed | a refusal of training only | 2026-12-22 |
| `ioannpredtecha.ru` | Ivanovsky Convent | open | a link is asked for on reuse | allowed | — | 2026-12-23 |
| `iol.co.za` | Independent Online | closes ClaudeBot, anthropic-ai and Claude-Web; open to others | none found | allowed | our own agent is not among the closed | 2026-12-23 |
| `www.iperu.org` | Info Perú | some paths closed | [silent on automated reading](https://www.iperu.org/terminos-condiciones) | allowed | closed paths (search and others) not read; a private guide, not the state's iPerú service | 2026-12-21 |
| `ippmedia.com` | IPP Media, Tanzania | a challenge (403) | not read | refused | the site refuses programs | 2027-01-02 |
| `ipse-berlin.de` | Ipse | not reached | not read | not reached | the TLS handshake fails; `ipse.berlin` has no host | 2026-12-22 |
| `www.iranicaonline.org` | Encyclopaedia Iranica Foundation | some paths closed; `Crawl-Delay: 20` | not read | refused | the article page answers 403 to the fetch tool; nothing of it read | 2026-10-26 |
| `irhm.msgsu.edu.tr` | Mimar Sinan Fine Arts University | some paths closed | [silent on automated reading](https://irhm.msgsu.edu.tr/gizlilik-politikasi/) | allowed | closed paths not read | 2026-12-22 |
| `www.irishtimes.com` | The Irish Times | some paths closed; `ChatGPT-User`, `GPTBot` under `Disallow: /` | bar scraping | refused | terms bar automated collection | 2026-12-23 |
| `www.isa.ulisboa.pt` | Instituto Superior de Agronomia, University of Lisbon | service paths closed | none found | allowed | — | 2026-12-24 |
| `isac.uchicago.edu` | Institute for the Study of Ancient Cultures, University of Chicago | the content system's own paths closed | no terms page linked | allowed | — | 2026-12-22 |
| `isdb.ac.mz` | Instituto Superior Dom Bosco, Maputo | service paths closed | none found | allowed | nothing refuses; facts only | 2026-12-24 |
| `isk.geobasis-bb.de` | LGB Brandenburg | none (404) | not read | not read | not used | 2026-12-23 |
| `iskcondelhi.com` | ISKCON Temple Delhi | closes `ClaudeBot` only | [bar spidering, crawling and scraping](https://www.iskcondelhi.com/terms-of-use/) | refused | terms | 2026-12-23 |
| `islamansiklopedisi.org.tr` | İSAM, the Encyclopaedia of Islam | some paths closed; `Content-Signal: ai-train=no`; `ClaudeBot` and `anthropic-ai` under `Disallow: /`, a refusal of training; its opening notice bars automated bulk collection, at a user's request too, and lets AI assistants read single articles | [bar copying and any use without written leave](https://islamansiklopedisi.org.tr/kullanim_sartlari.php) | refused | the bar on collection by script and on use without leave, as judged in the survey; no article read | 2026-12-22 |
| `islamicart.museumwnf.org` | Museum With No Frontiers (Discover Islamic Art) | none (404) | not read: the [legal notice](https://www.museumwnf.org/about/legal-notice) is drawn by script | allowed | judged on `robots.txt` | 2026-12-22 |
| `www.islamveihsan.com` | İslam ve İhsan | some paths closed | [bar use of a whole article without leave](https://www.islamveihsan.com/sayfa/yasal-uyari) | allowed | a bar on copying is no bar on reading; facts only; closed paths not read | 2026-12-22 |
| `islandetickets.com` | Island E-Tickets, a ticket shop | no robots.txt: every address answers with a login page | not reached | not read | nothing read | 2027-01-02 |
| `www.isls.com` | ISLS, language travel agency | no answer (connection reset) | not read | not read | its robots file could not be read | 2027-01-02 |
| `istanbul-tourist-information.com` | Check for Trips GmbH, ticket seller | some paths closed | [silent on automated reading](https://istanbul-tourist-information.com/imprint/) | allowed | closed paths not read | 2026-12-23 |
| `istanbul.com` | istanbul.com, a guide | some paths closed | [bar automated tools](https://istanbul.com/page/terms): not to "Interfere with the Platform through automated tools (bots, scrapers, etc.)" | refused | its terms | 2026-12-22 |
| `istanbul.goturkiye.com` | Türkiye Tourism Promotion and Development Agency (TGA) | redirects to `goturkiye.com/istanbul/robots.txt` | not read | refused | redirects to `goturkiye.com`, which the table refuses | 2026-11-03 |
| `istanbul.ktb.gov.tr` | Istanbul directorate of the Ministry of Culture and Tourism | open | none linked | allowed | nothing bars reading | 2026-12-22 |
| `www.istanbul.tr.emb-japan.go.jp` | Consulate General of Japan in Istanbul | answers 403 | not read | refused | answers 403 | 2026-12-22 |
| `www.istanbul7hills.com` | Istanbul 7 Hills, travel guide | open | none linked | allowed | read and cited nowhere | 2026-12-23 |
| `www.istanbulakvaryum.com` | Istanbul Aquarium | some paths closed | none linked, only a privacy page | allowed | closed paths not read | 2026-12-23 |
| `istanbulclues.com` | Serhat Engul, licensed guide | some paths closed | [bar copying](https://istanbulclues.com/terms-conditions/) | allowed | a bar on copying is no bar on reading; facts only; closed paths not read | 2026-12-22 |
| `istanbulhavamuze.hvkk.tsk.tr` | Turkish Air Force | none (the address answers with a page) | none linked | allowed | no rules, nothing bars reading | 2026-12-23 |
| `www.istanbulmodern.org` | İstanbul Modern | open | [personal use, bar reproduction; silent on automated reading](https://www.istanbulmodern.org/en/corporate/privacy-policy-and-legal-notices) | allowed | a bar on copying is no bar on reading; facts only | 2026-12-22 |
| `istanbuloyuncakmuzesi.com` | Istanbul Toy Museum | some paths closed | [silent on automated reading](https://istanbuloyuncakmuzesi.com/pages/gizlilik-politikasi-ve-alisveris-kosullari) | allowed | closed paths not read | 2026-12-23 |
| `istanbultarihi.ist` | İSAM, the History of Istanbul | open (only the explanation of content signals) | [bar any use not expressly permitted without written leave](https://istanbultarihi.ist/kullanim-sartlari) | refused | its terms | 2026-12-22 |
| `istanbultourstudio.com` | Istanbul Tour Studio | open | none linked | allowed | nothing bars reading | 2026-12-23 |
| `www.istanbulugeziyorum.com` | YP Yazılım Ofisi, a city guide | some paths closed | [bar copying](https://www.istanbulugeziyorum.com/kullanim-kosullari) | allowed | a bar on copying is no bar on reading; closed paths not read | 2026-12-23 |
| `www.istat.it` | Istat | not reached: timed out twice | not reached | not read | no answer | 2026-12-23 |
| `www.isthmus.co.nz` | Isthmus Group | not read: 403 | not read | refused | answers 403 to a program | 2026-12-23 |
| `istinyepark.com.tr` | İstinye Park | some paths closed | none linked, only a privacy page | allowed | closed paths not read | 2026-12-23 |
| `isuien.or.jp` | Isuien (依水園) | some paths closed | not read | allowed | closed paths not read | 2026-12-21 |
| `it.wadowice.pl` | Tourist information, Wadowice | none (404) | none linked from the home page; all rights reserved | allowed | facts only | 2026-12-24 |
| `it.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open; a few pages, one at a time; closed paths not read | 2026-10-26 |
| `it.wikivoyage.org` | Wikimedia Foundation (Wikivoyage, content under CC BY-SA 4.0) | some paths closed | [allow, limit the rate](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | through the Action API, one request at a time, under Wikimedia's API rules (`/w/` is closed to crawlers, not to that API, ADR-0148); other closed paths not read | 2026-10-02 |
| `www.italia.it` | Ministero del Turismo (MiTur), Italia.it | open | [silent on automated reading](https://www.italia.it/it/termini-e-condizioni) | allowed | — | 2026-10-02 |
| `italyreview.com` | Italy Review Ltd (Sheffield) | some paths closed | no terms page linked (privacy policy only) | allowed | closed paths not read | 2026-10-24 |
| `itour.incheon.go.kr` | City of Incheon, tourism | open | copyright page read | allowed | not used | 2026-12-24 |
| `itto.org` | Iran Travel, Tourism and Touring Online NGO | open | no terms page linked | allowed | — | 2026-10-02 |
| `www.iucnredlist.org` | IUCN Red List | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`; agents that gather for training closed | [allow use for education, conservation and research](https://www.iucnredlist.org/terms); no reposting of its data | allowed | facts only, no data passed on | 2027-01-02 |
| `iugs-geoheritage.org` | International Union of Geological Sciences (IUGS Geoheritage) | some paths closed (shop and admin paths) | [bar copying for commercial use](https://iugs-geoheritage.org/legal-notice/): no "reproduction, distribution, and public communication" without authorisation; silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; facts only recorded | 2026-10-26 |
| `www.ivisitkorea.com` | TourTeller, a sole proprietorship registered in South Korea (IVisitKorea) | not read again; on 2026-10-24 some paths closed (WordPress, cart and search paths only) | [bar copying](https://www.ivisitkorea.com/terms/) when read on 2026-10-24: § 8 "Unauthorized use or reproduction is strictly prohibited"; no clause on robots, scraping, mining or AI | refused | every page tried (`/seoul/`, `/seoul-itinerary/`, `/best-things-to-do-in-seoul/`) answers 403 to the fetch tool; it was allowed when read on 2026-10-24 | 2026-11-04 |
| `www.iwanowski.de` | Iwanowski's Reisebuchverlag GmbH | some paths closed | [silent on automated reading](https://www.iwanowski.de/impressum/) | allowed | closed paths not read | 2026-10-02 |
| `iz.ru` | Известия | no answer in 30 s | not read | refused | one try | 2026-12-23 |
| `izi.travel` | izi.TRAVEL | system paths closed; its pages answer programs with a check of the browser | [terms](https://izi.travel/en/terms), silent on automated reading | refused | unreachable to programs | 2026-12-24 |
| `www.iziko.org.za` | Iziko Museums of South Africa | closes only `facebookexternalhit` | none linked, only a privacy page | allowed | robots.txt | 2026-12-23 |
| `www.izmailovsky-park.ru` | Izmailovsky Park of Culture and Rest | some paths closed | none linked | allowed | — | 2026-12-23 |
| `ja.kyoto.travel` | City of Kyoto and Kyoto City Tourism Association (Japanese edition of kyoto.travel) | open | [silent on automated reading](https://kyoto.travel/en/privacy-policy) | allowed | as `kyoto.travel`, the same publisher; one news page read | 2026-12-21 |
| `ja.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open; a few pages, one at a time; closed paths not read | 2026-10-26 |
| `jainstavan.in` | Stavan, directory of Jain temples | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `jamamichalika.pl` | Jama Michalika café | only `/wp-admin/` closed | [data protection page](https://jamamichalika.pl/rodo/), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `www.jambojambo.com.au` | the business of that name | no answer | not read | not read | the address does not answer | 2026-12-22 |
| `janpawel2.pl` | John Paul II Centre "Have No Fear!" | only `/wp-admin/` closed | [data protection page](https://janpawel2.pl/rodo/), silent on automated reading; no terms of use found; all rights reserved | allowed | facts only | 2026-12-24 |
| `www.japan-guide.com` | japan-guide.com | some paths closed | [silent on automated reading](https://www.japan-guide.com/e/e441.html) | allowed | closed paths not read | 2026-10-02 |
| `www.japan.travel` | Japan National Tourism Organization (JNTO) | some paths closed | [silent on automated reading](https://www.japan.travel/en/terms-of-use/) | allowed | closed paths not read | 2026-10-02 |
| `jardimbotanicodajuda.com` | once the Ajuda garden's, now a gambling site | open | its new owner's | refused | the name has lapsed | 2026-12-24 |
| `jardinbotanico.gmsantacruz.gob.bo` | the city's botanic garden | open | none found (`/terms` is a 404) | allowed | nothing refuses | 2026-12-27 |
| `jardinbotanicoquito.com` | Jardín Botánico de Quito | open | no terms page linked | allowed | — | 2027-01-02 |
| `www.jardinesdemandor.com` | was Jardines de Mandor; now a gambling page | open (`/wp-admin/` closed) | — | not used | the domain changed hands; no fact is taken from it | 2026-12-21 |
| `jasonbairdjackson.com` | a folklorist's own site (WordPress) | admin paths closed | none found at the usual addresses | not read | another page tells the same | 2027-01-02 |
| `www.jaypeehotels.com` | Jaypee Hotels | open | not read | allowed | nothing bars reading; facts only | 2026-12-23 |
| `jazzcuba.com` | A tour firm for Jazz Plaza | open, `Crawl-delay: 10` | [read](https://jazzcuba.com/terms-and-conditions-of-havana-jazz-festival/) | allowed | only the terms were read; nothing used | 2026-12-24 |
| `www.jb.mil.cn` | houses of this block | no such host or no answer | not read | refused | not reachable | 2026-12-24 |
| `jba.isa.ulisboa.pt` | Ajuda Botanical Garden | open | none found | not read | terms could not be read; its address only is written | 2026-12-24 |
| `www.jenolancaves.org.au`, `jenolancaves.org.au` | Jenolan Caves Reserve Trust | a few of the builder's own paths closed | [conditions of a visit, silent on automated reading](https://www.jenolancaves.org.au/conditions) | allowed | closed paths not read | 2026-12-22 |
| `jepin.pontianak.go.id` | Pemerintah Kota Pontianak (Jendela Pontianak Integrasi) | some paths closed (login, search, internal pages) | no terms page linked | allowed | closed paths not read; its list of the city's sights (`/wisata-kota`) draws its content by script, and a fetch shows only its title | 2026-12-17 |
| `jermukgroup.am` | Jermuk Group | some paths closed | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `www.jeuneafrique.com` | Jeune Afrique | read | [bar automated access](https://www.jeuneafrique.com/cgu-cgv/) | refused | its terms | 2026-12-24 |
| `jewelsafaris.com` | Jewel Safaris, a tour firm | closes addresses ending in .html | read | allowed | facts only | 2026-12-24 |
| `www.jewish-museum.ru` | Jewish Museum and Tolerance Center | queries closed, `Crawl-delay: 10` | silent on programs | allowed | ten seconds between pages | 2026-12-23 |
| `jewishfestival.pl` | Jewish Culture Festival | only shop and admin paths closed | [event rules](https://jewishfestival.pl/regulamin-wydarzen/) and [privacy page](https://jewishfestival.pl/polityka-prywatnosci/), silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.jewishvirtuallibrary.org` | Jewish Virtual Library | refused (403) | not read | refused | the site refuses programs | 2026-12-22 |
| `www.jf-ajuda.pt` | Parish council of Ajuda | open | [terms](https://www.jf-ajuda.pt/termos-e-condicoes), silent on programs | allowed | — | 2026-12-24 |
| `www.jf-alcantara.pt` | Parish council of Alcântara | WordPress paths closed | [privacy policy](https://www.jf-alcantara.pt/politica-privacidade) only | allowed | — | 2026-12-24 |
| `www.jf-belem.pt` | Parish council of Belém | open | [privacy policy](https://www.jf-belem.pt/politica-de-privacidade) only | allowed | — | 2026-12-24 |
| `www.jf-campodeourique.pt` | Parish council of Campo de Ourique | `use=reference` | the privacy page bars reproduction | allowed | its address only | 2026-12-24 |
| `www.jf-estrela.pt` | Parish council of Estrela | open | bar reproduction | allowed | its address only | 2026-12-24 |
| `www.jf-parquedasnacoes.pt` | Parish council of Parque das Nações | open | reuse under Lei 26/2016 | allowed | — | 2026-12-24 |
| `www.jhi.pl` | Jewish Historical Institute | `/ajax/`, `/api/` closed | [rules for the collections](https://www.jhi.pl/zbiory/regulamin-korzystania-ze-zbiorow) (copies by order) and [privacy page](https://www.jhi.pl/polityka-prywatnosci), silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.jiemian.com` | Jiemian News | some paths closed | copyright page bars reprinting; the register agreement allows a non-commercial reprint with credit; silent on automated reading | allowed | facts only; two pages read | 2026-12-24 |
| `www.jimthompson.com` | Jim Thompson (the silk company) | shop's cart and search paths closed | [terms of its shop](https://www.jimthompson.com/policies/terms-of-service), silent on reading by programs | allowed | facts only | 2026-12-24 |
| `jimthompsonhouse.com` | - | - | - | refused | the certificate is for another name | 2026-12-24 |
| `jimthompsonhouse.org` | James H.W. Thompson Foundation | WordPress admin closed | [/terms/](https://jimthompsonhouse.org/terms/) is a privacy text, silent on programs | allowed | facts only | 2026-12-24 |
| `www.jingabrewing.com` | Jing-A Brewing Co. | none (404) | none linked | not used | the whole site is one page: "under maintenance" | 2026-12-24 |
| `www.jingrun.com` | 京润珍珠 (Jingrun Pearl) | closes `/admin/`, `/api/`, `/tags/` | none at the usual addresses, none linked from `wh.jingrun.com` | allowed | facts only; `/museums/` holds the museum's hours | 2027-01-02 |
| `www.jmberlin.de` | Stiftung Jüdisches Museum Berlin | system paths closed | [silent on automated reading](https://www.jmberlin.de/en/credits-and-legal) | allowed | closed paths not read | 2026-12-22 |
| `www.jmd.co.kr` | Odusan Unification Observatory | none | read, silent on programs | allowed | - | 2026-12-24 |
| `www.jmf.pt` | José Maria da Fonseca, winery | manager path closed | none found | allowed | closed path not read | 2026-12-24 |
| `www.jn.pt` | Global Notícias (Jornal de Notícias; Evasões, the travel magazine, lives under `/evasoes`) | some paths closed (`/embed/`, `/_next/`, `/api/`), `Crawl-delay: 1`; GPTBot and CCBot under `Disallow: /`; no Anthropic group | not read | refused | `/evasoes` answers 403 to the fetch tool; nothing of it read | 2026-11-01 |
| `www.jnht.com` | Jamaica National Heritage Trust | open | ["All Rights Reserved"](https://www.jnht.com/disclaimer.php); silent on robots, mining and AI | allowed | a bar on copying is no bar on reading | 2026-12-13 |
| `jodd-fairs.com` | - | - | - | refused | the names do not resolve | 2026-12-24 |
| `joelouistheatre.com` | a Swedish moving company today | - | - | refused | the theatre's address has lapsed to another owner; never given as its website | 2026-12-24 |
| `www.jogyesa.kr` | Jogyesa temple | open but for `/_site_manager/` | none linked on the home page, © | allowed | — | 2026-12-24 |
| `johnnyafrica.com` | Johnny Africa, a travel blog | open | none found at the usual addresses | allowed | facts only | 2026-12-24 |
| `www.jongno.go.kr` | Jongno District | connection reset | not read | refused | unreachable | 2026-12-24 |
| `www.jornada.com.mx` | La Jornada | 403 | not read | refused | no page read | 2026-12-23 |
| `www.jornadanet.com` | Jornada, a blog on travel in Bolivia | open | read: nothing on programs | allowed | nothing refuses | 2026-12-24 |
| `jornaldemafra.pt` | Jornal de Mafra, regional daily | WordPress system paths closed only | privacy page and footer: no terms of use found | allowed | facts only | 2026-12-24 |
| `www.jornalnoticias.co.mz` | Jornal Notícias (Maputo) | open | not read | allowed | judged on `robots.txt` alone; nothing of it read | 2026-12-18 |
| `www.joseavillez.pt` | Grupo José Avillez | some paths closed | on vouchers only | allowed | no fact taken | 2026-12-24 |
| `www.josesaramago.org` | Fundação José Saramago | WordPress paths closed | [bar copying](https://www.josesaramago.org/termos-e-condicoes), silent on reading | allowed | facts only; closed paths not read | 2026-12-24 |
| `journals.openedition.org` | OpenEdition Journals | some paths closed | not found on the page read | allowed | closed paths not read | 2026-12-23 |
| `journals.ub.uni-heidelberg.de` | Heidelberg University Library (journals) | the address answers an Anubis bot challenge page instead of a file | not read | refused | a challenge page answers the agent; nothing of it read | 2026-10-26 |
| `www.journeylatinamerica.com` | Journey Latin America, a tour firm | open | privacy, cookies and booking only | allowed | nothing refuses | 2026-12-27 |
| `www.jovialholiday.com` | Jovial Holiday, travel agency | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.jpnn.com` | JPNN, a news site | search and service paths closed | a copy must carry the site's copyright; nothing on programs | allowed | nothing refuses | 2026-12-24 |
| `www.jrpass.com` | JRPass.com | open | not read | refused | the article page answers 403 to the fetch tool | 2026-10-24 |
| `www.jta.org` | Jewish Telegraphic Agency (70 Faces Media) | only `/wp-admin/` and `/jfed` closed | terms of use, silent on automated reading | allowed | facts only | 2026-12-24 |
| `jtm.com.mo` | Jornal Tribuna de Macau, a newspaper | `Claude-User` under `Disallow: /` | not read | refused | its `robots.txt` closes the reading agent by name | 2026-12-24 |
| `www.juming.org.tw` | Juming Museum (朱銘美術館), a private foundation | none (404) | none linked on the home page | allowed | nothing refuses; facts only | 2027-01-02 |
| `jungutbatu.desa.id` | the village of Jungutbatu | open to `*` but for system folders | none seen | allowed | robots.txt is open to articles; the home page read | 2026-12-22 |
| `www.justforyousn.com` | Just For You | no answer | not read | refused | the address does not resolve | 2026-12-24 |
| `www.juventudrebelde.cu` | Juventud Rebelde, newspaper | some paths closed | none linked from the home page | allowed | closed paths not read | 2026-12-24 |
| `www.jwire.com.au` | J-Wire | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `k5.kreml.ru` | Moscow Kremlin Museums, an older site | open | none linked | allowed | — | 2026-12-23 |
| `www.kadewe.de` | KaDeWe Group | not reached: the certificate does not verify | not reached | not read | no answer our client accepts | 2026-12-22 |
| `www.kaethe-kollwitz.berlin` | Käthe-Kollwitz-Museum Berlin | `/wp-admin/` closed | [silent on automated reading](https://www.kaethe-kollwitz.berlin/impressum/); no copying | allowed | closed path not read; facts are taken, no text or picture | 2026-12-22 |
| `www.kagithane.istanbul` | Kağıthane Municipality | some paths closed | none linked | allowed | the home page only, cited nowhere | 2026-12-23 |
| `www.kaipatikihotsprings.co.nz` | Kaipātiki Hot Springs | empty | terms of the baths, silent on automated reading | allowed | nothing refuses | 2026-12-23 |
| `www.kairali.com` | Kairali Ayurvedic Group | allows ClaudeBot | none found | allowed | robots.txt; facts only | 2026-12-23 |
| `www.kajima.co.jp` | Kajima Corporation | none (404) | not read | allowed | one page asked, 404; nothing used | 2026-12-23 |
| `www.kakedihatti.com` | Kake di Hatti's own site | no answer | not read | refused | no page could be opened in December 2026 | 2026-12-23 |
| `kalbar.antaranews.com` | ANTARA, the state news agency's West Kalimantan office | none (404) | one publisher with `www.antaranews.com`, whose footer forbids taking content for AI | refused | the publisher forbids programs to take its content for AI | 2026-12-24 |
| `kalbarprov.go.id` | the province of West Kalimantan | sends to a maintenance page on another host | not reached | refused | the site did not answer for itself | 2026-12-24 |
| `kaltim.idntimes.com` | PT Media Putra Nusantara (IDN Times, its Kalimantan edition) | some paths closed (query strings, search, `/ajax/`); no Anthropic agent named | [bar scraping of paid articles](https://www.idntimes.com/info/terms-of-services) (as `www.idntimes.com`) | allowed | as `www.idntimes.com`, and one source with it: free articles only, a few pages, one at a time | 2026-12-17 |
| `kalwaria.eu` | Bernardine friary, Kalwaria Zebrzydowska | `/szukaj/` closed | [privacy page](https://kalwaria.eu/polityka-prywatnosci-2/), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `kamaniauditorium.org` | Kamani Auditorium | none | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `kamasan.desa.id` | the village of Kamasan | open to `*` but for system folders | none seen | allowed | robots.txt is open to articles; the home page read | 2026-12-22 |
| `www.kameduli.eu` | Camaldolese hermits of Monte Corona in Poland (Bielany) | none: the address answers 302 to a page that is not there | none linked | allowed | facts only; `www.kameduli.info` is another owner's now and stays refused | 2026-12-24 |
| `www.kameduli.info` | not the Bielany monastery: a travel blog | no rules in the file | none found | refused | a lapsed name with another owner's articles; no source for the monastery | 2026-12-24 |
| `www.kanaga-at.com` | Kanaga Adventure Tours | open | not read (nothing of it read) | allowed | — | 2026-10-26 |
| `kanatelevision.com` | Kana TV | `/api/`, `/studio/` closed | only a privacy policy | allowed | closed paths not read | 2026-12-23 |
| `www.kanjiro.jp` | Kawai Kanjirō Memorial Museum | unreachable (the certificate failed to verify) | not read | refused | unreachable; to be read again | 2026-12-21 |
| `www.kanyon.com.tr` | Kanyon | open | none linked, only a personal-data notice | allowed | nothing bars reading | 2026-12-23 |
| `kapalicarsi.org.tr` | the site of that name (the Grand Bazaar) | unreachable (no answer) | not read | refused | unreachable; to be read again | 2026-12-22 |
| `kapelle-versoehnung.de` | Versöhnungsgemeinde Berlin | open to `*` | [silent on automated reading](https://kapelle-versoehnung.de/impressum/) | allowed | nothing bars reading | 2026-12-22 |
| `karakoygulluoglu.com` | Karaköy Güllüoğlu, baklava shop | some paths closed | not read | refused | pages answer 403 | 2026-12-23 |
| `www.karakoylokantasi.com` | Karaköy Lokantası, restaurant | open | none linked | allowed | nothing bars reading | 2026-12-23 |
| `www.karangahaperoad.com` | Karangahape Road Business Association | open; `ai-input=yes` | none linked | allowed | it says yes to use as input | 2026-12-23 |
| `www.karar.com` | Karar, newspaper | open | silent on automated reading | allowed | nothing bars reading; cited nowhere | 2026-12-22 |
| `karimhotels.com` | Karim's own site | admin pages closed | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.karimjee.com` | Karimjee Group, an investor in Bawe Island | open | none found at the usual addresses | allowed | facts only | 2027-01-02 |
| `karnet.krakowculture.pl` | Karnet, Kraków's cultural listings | none (404) | none found: no link in the footer, guessed addresses answer 404 | allowed | facts only | 2026-12-24 |
| `karneval.berlin` | Karneval der Kulturen | `/wp-admin/` closed | [silent on automated reading](https://karneval.berlin/impressum/) | allowed | closed path not read | 2026-12-22 |
| `kasimpasamevlevihanesi.com` | Kasımpaşa Mevlevi lodge | some paths closed; `ai-input=yes` | none linked | allowed | ordinary pages only; the file's note to assistants, with addresses of an interface, is not followed | 2026-12-23 |
| `kaskazi.co.za` | Kaskazi Kayaks | open | none found | allowed | not used | 2026-12-23 |
| `www.kasugataisha.or.jp` | Kasuga Taisha | some paths closed (`/wp-admin/`) | the site policy bars copying beyond private use, not reading | allowed | closed paths not read | 2026-12-21 |
| `www.katedra-wawelska.pl` | Wawel Cathedral parish | only `/wp-admin/` closed | none found; the footer reserves all rights | allowed | facts only | 2026-12-24 |
| `www.katerclub.de` | Kater Club GmbH | `/wp-admin/` closed | [silent on automated reading](https://www.katerclub.de/impressum-datenschutz/) | allowed | closed path not read | 2026-12-22 |
| `www.kathakkendra.in` | Kathak Kendra | open; Content-Signal says yes to every use | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `katieparla.com` | Katie Parla | open | [bar copying](https://katieparla.com/terms-of-service/) | allowed | a bar on copying is no bar on reading; facts only | 2026-12-23 |
| `www.kawauisland.org.nz` | Kawau Island residents' site | none (404) | none linked | allowed | home page only, not cited | 2026-12-23 |
| `kayak.co.za` | Cape Kayak Adventures | only /wp-admin/ closed | none found | allowed | robots.txt | 2026-12-23 |
| `kayakcapetown.co.za` | Kayak Cape Town | search closed | none found | allowed | robots.txt | 2026-12-23 |
| `www.kazanski-sobor.ru` | Kazan Cathedral | no answer over https | not reached | refused | its certificate is of another name | 2026-12-23 |
| `kazimierz.augustianie.pl` | Augustinian friars at St Catherine's Church, Kraków | nothing closed | none found, in the menu or the sitemap | allowed | facts only | 2026-12-24 |
| `kbf.krakow.pl` | Krakow Festival Office (`wianki.krakow.pl` leads here) | nothing closed | [privacy page](https://kbf.krakow.pl/polityka-prywatnosci/), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `kchcomunicacion.com` | KCH Comunicación, news site, Ecuador | open | [silent on automated reading](https://kchcomunicacion.com/politica/) | allowed | — | 2027-01-02 |
| `kebunraya.id` | Kebun Raya, the botanic gardens' operator | none (404) | none linked | allowed | — | 2026-12-22 |
| `www.kempinski.com` | Kempinski Hotels | booking, member and API paths closed | [bar robots and scraping without consent](https://www.kempinski.com/en/legal) | refused | the terms; linked as the hotel's website only | 2026-12-22 |
| `kendwarocks.com` | Kendwa Rocks, a beach hotel | a few technical paths closed; signals `search=yes`, `ai-input=yes`, `ai-train=yes` | none found at the usual addresses | allowed | closed paths not read; facts only | 2027-01-02 |
| `kennedypointvineyard.com` | Kennedy Point Vineyard | shop paths closed | silent on automated reading | allowed | closed paths not read | 2026-12-23 |
| `www.kenninji.jp` | Kennin-ji | none (`/robots.txt` 404) | no terms page linked | allowed | the treasures page read (Twin Dragons, Wind God and Thunder God screens) | 2026-12-21 |
| `kentakepage.com` | Kentake Page | open with a content signal; every terms address closed by the program's reading of the file | not read | not read | no page of it was needed | 2027-01-02 |
| `www.kerznercommunications.com` | Kerzner | no answer in time | not read | refused | unreachable | 2027-01-02 |
| `www.kewoulo.info` |  | read | not read | not read | only robots.txt read; no page opened | 2026-12-24 |
| `www.keybiodiversityareas.org` | KBA Partnership | answers with a web page, no rules | none linked | allowed | it answers programs; BirdLife's own `datazone.birdlife.org`, with the same bird areas, is refused in the register for answering 429 | 2026-12-23 |
| `keystothepast.info` | Durham County Council and Northumberland County Council (Keys to the Past HER) | some paths closed | [silent on automated reading](https://keystothepast.info/legal-information/) | allowed | closed paths not read | 2026-10-26 |
| `kgiop.gov.spb.ru` | not read | unreachable (no answer in 30 s) | not read | refused | unreachable on 2026-12-06 and on this date; to be read again | 2026-12-13 |
| `www.kh.or.kr` | Korea Heritage Agency | five boards closed | [its information may not be copied or passed on without leave](https://www.kh.or.kr/cms/content/view/706), and [KOGL for what is marked](https://www.kh.or.kr/cms/content/view/704); silent on automated reading | allowed | a fact is read, no text is copied; closed boards not read | 2026-12-24 |
| `khachkar.am` | khachkar.am | none | home page empty to a plain reader | allowed | facts only | 2026-12-24 |
| `www.khaleejtimes.com` | Khaleej Times | `ClaudeBot`, `anthropic-ai` under `Disallow: /`; `*` open | no terms page linked (a privacy notice only) | allowed | a refusal of training refuses no reading (#2012) | 2026-10-25 |
| `www.khalili.foundation` | Khalili Foundation | open | no terms page linked | allowed | nothing counted | 2026-12-22 |
| `www.khan.co.kr` | Kyunghyang Shinmun | open to us | terms, art. 18, bar robots and automated means | refused | no page read | 2026-12-24 |
| `khanlist.com` | KhanList, news digest | open but `/api`, `/admin` | [bar scraping or republishing without permission](https://khanlist.com/terms.html) | refused | one page was read before the terms were; it is deleted and no file uses it | 2026-12-23 |
| `www.khaosod.co.th` | Khaosod (Matichon) | open | none found at the usual addresses | allowed | facts only | 2026-12-24 |
| `www.khaosodenglish.com` | Khaosod English (Matichon) | WordPress admin closed | none found | allowed | facts only | 2026-12-24 |
| `www.khaoyainationalpark.com` | Khao Yai National Park | SemrushBot, Baiduspider, Bytespider and others barred by name | none linked | allowed | we are not among the barred; facts only | 2026-12-24 |
| `khlongsaensaep.com` | Khlong Saen Saep boat | open; `ai-train=no`, `use=reference` | none found; the home page is empty | not read | nothing there to read | 2026-12-24 |
| `khosrov.am` | Khosrov Forest State Reserve | reading open; `Content-Signal: ai-train=no`; closed to training robots | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `khosrovreserve.am` | not named: a page "under maintenance" | none: the home page answers, with a line of thanks for support to betting sites | not read | refused | looks lapsed; no source for the reserve | 2026-12-24 |
| `www.khs.go.kr` | Korea Heritage Service | search, one board and one file path closed | [KOGL, source named](https://www.khs.go.kr/html/HtmlPage.do?pg=/guide/copyright.jsp&mn=NS_08_03); silent on automated reading | allowed | closed paths not read | 2026-12-24 |
| `khufus.com` | Khufu's restaurant | `ai-train=no`, `ClaudeBot` closed, which is training; reading open | no terms page linked | allowed | home page only | 2026-12-22 |
| `kiermasze.com.pl` | Artim, organiser of fairs | only `/wp-admin/` closed | [privacy page](https://kiermasze.com.pl/polityka-prywatnosci/), silent on automated reading; no terms of use found | allowed | facts only; for the Christmas market | 2026-12-24 |
| `kikunoi.jp` | Kikunoi | none (`/robots.txt` 404) | no terms page linked | allowed | the main restaurant's page read | 2026-12-21 |
| `www.kilsangsa.info` | Gilsangsa, an old site | not read | not read | refused | its certificate fails | 2026-12-24 |
| `www.kinder.org.nz` | Kinder House Society | `/feeds` and `/_/` closed | no terms page | allowed | nothing refuses; a part of the page is old | 2026-12-23 |
| `kingpowermahanakhon.co.th` | King Power Mahanakhon | the site's program folders closed | "do not allow you to use, reproduce, or distribute any information without written permission" | refused | terms | 2026-12-24 |
| `kingsleyssydney.com.au` | Kingsleys | open | none linked from the pages read | allowed | — | 2026-12-22 |
| `kingstreetwharf.com.au` | King Street Wharf | open | none on reading | allowed | nothing bars a reader | 2026-12-22 |
| `kinomoscow.am` | Moscow Cinema, Yerevan | open | [rules for cinema-goers only](https://kinomoscow.am/am/terms-and-conditions), linked from the home page: silent on automated reading | allowed | facts only | 2026-12-24 |
| `kirishitan.jp` | Nagasaki Church Information Center (Hidden Christian Sites) | unavailable: `/robots.txt` answers a maintenance page | not read | refused | the component page answered 503 (server error) on 2026-10-26; nothing of it read | 2026-10-26 |
| `kitanotenmangu.or.jp` | Kitano Tenmangū | some paths closed (`/wp-admin/`) | no terms page found | allowed | closed paths not read | 2026-12-21 |
| `kizkulesi.gov.tr` | Ministry of Culture and Tourism | open | none linked | allowed | nothing bars reading | 2026-12-23 |
| `www.kleinconstantia.com` | Klein Constantia | open | read: no ban on programs | allowed | terms | 2026-12-23 |
| `www.kloster-chorin.org` | Eigenbetrieb Kloster Chorin | open to `*` | [silent on automated reading](https://www.kloster-chorin.org/rechtliche-hinweise/impressum/) | allowed | nothing bars reading | 2026-12-22 |
| `www.kmgzj.com` | Confucius Temple and Guozijian Museum | `/admin/` closed | none linked | allowed | facts only; answers on http alone | 2026-12-24 |
| `www.knma.org` | Kiran Nadar Museum of Art | everything open | [about cookies only](https://www.knma.org/terms-and-conditions/) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.knps.or.kr` | Korea National Park Service | all closed but `/front/portal/visit/` and `/portal/dulegil/bukhansan/` among a few | page of terms lies on a closed path, so not read | allowed | notices and closures lie on closed paths | 2026-12-24 |
| `koalapark-sanctuary.com.au` | Koala Park Sanctuary | shop paths closed | [conditions of entry to the park only](https://koalapark-sanctuary.com.au/conditions-of-entry/) | allowed | its home page carries injected gambling text: cite an inner page | 2026-12-22 |
| `kochar.am` | Yervand Kochar Museum | reading open; `Content-Signal: ai-train=no`; closed to training robots | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `www.kojaro.com` | کجارو (Kojaro) | open | no terms page linked | allowed | — | 2026-10-02 |
| `koka.ninpou.jp` | Kōka no Sato Ninjutsumura | none (an HTML page answers) | not read | allowed | no robots.txt; the village's own page, read once | 2026-12-21 |
| `kolegiata-anna.pl` | St Anne's parish | only `/wp-admin/` closed | [data protection](https://kolegiata-anna.pl/rodo/) and [cookies](https://kolegiata-anna.pl/polityka-plikow-cookies/) pages, silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `kolomna-navigator.ru` | booking site of the Kolomna museums | `/wp-admin/` closed | the same PDF | allowed | the PDF alone read | 2026-12-23 |
| `kolomnamuzej.ru` | Kolomna Kremlin museum-reserve | the system's own folders closed | none on copying found | allowed | — | 2026-12-23 |
| `kolomnapastila.ru` | Kolomna Pastila museum | `/wp-admin/` closed | a user agreement in PDF on `kolomna-navigator.ru`: the ticket service is for personal use; nothing on copying or programs found | allowed | facts only | 2026-12-23 |
| `www.komische-oper-berlin.de` | Komische Oper Berlin | empty | [silent on automated reading](https://www.komische-oper-berlin.de/en/imprint/) | allowed | nothing bars reading | 2026-12-22 |
| `komitas.mus.am` | Komitas Museum-Institute | not read: the certificate has expired | not read | refused | a certificate that fails is not worked around | 2026-12-24 |
| `kommuneplan.alleroed.dk` | Allerød Kommune | unreachable (no answer) | not read | refused | `robots.txt` unreachable; nothing of it read | 2026-10-26 |
| `komoot.com` | komoot | not judged | not read | not read | terms still owed; no page read | 2026-12-23 |
| `www.kompas.com` | Kompas, a newspaper | refuses text and data mining, and the home page to us | not read | refused | `robots.txt` refuses | 2026-12-24 |
| `www.konnopke-imbiss.de` | Konnopke's Imbiss | `/impressum` closed | [silent on automated reading](https://www.konnopke-imbiss.de/de/impressum) | allowed | the imprint is read at its open address | 2026-12-22 |
| `www.konzerthaus.de` | Konzerthaus Berlin | `/mkhb` and the magazine archive closed; two named bots closed whole | [silent on automated reading](https://www.konzerthaus.de/en/impressum) | allowed | closed paths not read | 2026-12-22 |
| `kopalnia-bochnia.pl` | Bochnia Salt Mine (`bochnia-mine.eu` leads here) | only `/wp-admin/` closed | [terms](https://kopalnia-bochnia.pl/regulamin/): other use by written consent, database law named; silent on automated reading | allowed | a bar on copying is no bar on reading | 2026-12-24 |
| `www.kopalnia.pl` | Wieliczka Salt Mine, in Polish | addresses with `?`, `php` or brackets closed | [legal page](https://www.kopalnia.pl/zastrzezenia-prawne) (data protection), silent on automated reading | allowed | closed paths not read | 2026-12-24 |
| `kopieckosciuszki.pl` | Kościuszko Mound Committee | nothing closed | [visiting rules](https://kopieckosciuszki.pl/regulamin-zwiedzania/) and [privacy page](https://kopieckosciuszki.pl/polityka-prywatnosci-i-rodo/), silent on automated reading; all rights reserved | allowed | facts only | 2026-12-24 |
| `www.korea.kr` | Korea Policy Briefing (Ministry of Culture, Sports and Tourism) | open but for the search of one engine and two catalogue scripts | [texts under the open licence KOGL type 1, source named](https://www.korea.kr/guide/copyRight.do); silent on automated reading | allowed | — | 2026-12-24 |
| `www.korea.net` | Korean Culture and Information Service | endless redirects | not read | refused | no page read | 2026-12-24 |
| `www.koreaherald.com` | The Korea Herald (Herald Corporation) | open but for `/_TP/`, `/_CP/`, `/_CT/` and `/PRnewswire` | not readable: linked from its footer on `members.heraldcorp.com`, whose `robots.txt` closes `*`; none at the usual paths of its own host | refused | terms that cannot be read; no article read | 2026-12-24 |
| `www.koreajoongangdaily.com` | Korea JoongAng Daily | closes ClaudeBot and other training programs | bar copying, silent on automated reading | allowed | facts only; its ClaudeBot group is a refusal of training | 2026-12-24 |
| `www.koreanfolk.co.kr` | Korean Folk Village | none | forbids collecting e-mail addresses only | allowed | - | 2026-12-24 |
| `www.koreatimes.co.kr` | The Korea Times | `/preview` closed; some companies' crawlers barred, none of ours | [bar commercial copying](https://www.koreatimes.co.kr/termsofservice); silent on automated reading | allowed | the terms are drawn by script; a fact is read, no text is copied | 2026-12-24 |
| `koreatravelatlas.com` | travel guide | open | read: link rather than copy | allowed | - | 2026-12-24 |
| `www.koridoor.co.kr` | Koridoor Tours | open | read | refused | no robot, scraper "or any manual process", no deep links; only the home page and its script were opened to find the terms | 2026-12-24 |
| `kosanji.com` | Kōzan-ji | none (`/robots.txt` answers with an HTML page) | no terms page linked; the footer bars reuse and copying of its text and pictures (無断で転用・複製する事を禁じます), not reading | allowed | the Chōjū-jinbutsu-giga page read | 2026-12-21 |
| `kosmo-museum.ru` | Memorial Museum of Cosmonautics | `/search` closed | use of materials with a link to the site | allowed | facts only, linked | 2026-12-23 |
| `www.kouka-ninjya.com` | Kōka-ryū Ninjutsu Yashiki | some paths closed (one plugin file) | no terms page linked | allowed | the home page read | 2026-12-21 |
| `www.kp.ru` | news; a guide | a web page in place of the file | not read | refused | — | 2026-12-23 |
| `www.kpf.com` | Kohn Pedersen Fox | `/wp-admin/` closed | its privacy page alone, silent | allowed | no page read | 2026-12-24 |
| `krakow.dominikanie.pl` | Dominican friars, Kraków | only `/wp-admin/` closed | [payment rules](https://krakow.dominikanie.pl/regulamin-platnosci/) and [privacy page](https://krakow.dominikanie.pl/polityka-prywatnosci/), silent on automated reading | allowed | facts only | 2026-12-24 |
| `krakow.jewish.org.pl` | Jewish community of Kraków, by its name | connection reset | *not read* | refused | not reachable; use `gwzkrakow.pl` | 2026-12-24 |
| `www.krakow.pl` | City of Kraków | only `AhrefsBot` closed | [legal page](https://www.krakow.pl/start/3307,artykul,informacje_prawne.html): no copying save non-commercial or personal use; photographs not for training or generating with AI; silent on automated reading | allowed | facts only; no photograph taken | 2026-12-24 |
| `krakow.travel` | Krakowskie Biuro Festiwalowe (the City of Kraków's tourism portal; footer: "Copyright 2016 Krakowskie Biuro Festiwalowe") | none (404, to the fetch tool and to an ordinary client alike); no usage signal; `/.well-known/tdmrep.json` answers 404 | not read: no terms page is linked, only an accessibility statement | allowed | judged on `robots.txt` alone; its guide's category pages are directories of every place of a type and were not counted | 2026-11-04 |
| `krakow.tvp.pl` | TVP3 Kraków | `/sess/`, `/shared/`, `/szukaj` closed | *not read*: the page is drawn by script and names none; `www.tvp.pl/regulamin` is closed to programs | allowed | judged on `robots.txt` | 2026-12-24 |
| `krakow.wyborcza.pl` | Gazeta Wyborcza (Agora) | `ClaudeBot`, `anthropic-ai` closed, a refusal of training; its comment: no "zwielokrotnianie … w celu eksploracji tekstow i danych" | *not read* | refused | a reservation of text and data mining in its `robots.txt` | 2026-12-24 |
| `www.krakowfilmfestival.pl` | Krakow Film Festival | `/wp-admin/` and `?ref=` closed | [legal page](https://www.krakowfilmfestival.pl/nota-prawna/) (almost empty) and [privacy page](https://www.krakowfilmfestival.pl/polityka-prywatnosci/), silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.krakowpost.com` | The Krakow Post | one plugin file closed | the link to its terms answers 404; its privacy page was not read | allowed | facts only | 2026-12-24 |
| `kreml.ru` | Moscow Kremlin Museums | open | "Правила использования материалов сайта": personal non-commercial use, no copying without leave; silent on programs | allowed | facts only, no text taken over | 2026-12-23 |
| `www.kremlin-izmailovo.com` | Izmailovo Kremlin | some paths closed | none linked | allowed | — | 2026-12-23 |
| `www.kremlin.ru` | President of Russia | no answer | not reached | refused | timed out, or no such host | 2026-12-23 |
| `kremlin.ru` | President of Russia | no answer | not reached | refused | timed out, or no such host | 2026-12-23 |
| `www.krg.nsw.gov.au` | Ku-ring-gai Council | a long list of old paths closed | [bar copying, silent on automated reading](https://www.krg.nsw.gov.au/Council/Information-pages/Copyright) | allowed | a fact is read, no text is copied | 2026-12-22 |
| `krowoderska.pl` | Krowoderska.pl Foundation | only `/wp-admin/` closed | [privacy page](https://krowoderska.pl/polityka-prywatnosci/), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `www.krua-apsorn.com` | Krua Apsorn (restaurant) | `/cgi-bin/` and `/crawl-tracker/` closed | none linked | allowed | facts only | 2026-12-24 |
| `www.kruaapsorn.com` | parked: "Find information, resources and relevant links" | open | none | refused | no longer the restaurant's; not used as a website | 2026-12-24 |
| `kruticy.moscow` | Krutitsy Metochion | `/wp-admin/` closed | none linked | allowed | — | 2026-12-23 |
| `krutitsy.moscow` | Krutitsy Metochion | `/wp-admin/` closed | none linked | allowed | — | 2026-12-23 |
| `www.ksponco.or.kr` | Korea Sports Promotion Foundation, Olympic Park | none | KOGL | allowed | - | 2026-12-24 |
| `kto.visitkorea.or.kr` | Korea Tourism Organization, company site | - | could not be read | refused | - | 2026-12-24 |
| `www.kuantu.org.tw` | Guandu Temple, Taipei (關渡宮) | none (404) | none linked on the home page | allowed | nothing refuses; facts only | 2027-01-02 |
| `kudago.com` | KudaGo | some paths closed | not read | refused | pages answer 403 to the fetch tool | 2026-10-16 |
| `kudeta.com` | Ku De Ta | open to `*`, `Content-Signal: ai-train=no, use=reference`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` closed | the club's own, for its guests | allowed | refuses training, not reading | 2026-12-22 |
| `www.kuladig.de` | Landschaftsverband Rheinland (KuLaDig) | some paths closed (`/map/`, `/Karte/`, search) | [content under CC BY 4.0](https://www.kuladig.de/Objektansicht/KLD-312719): "Der hier präsentierte Inhalt steht unter der freien Lizenz CC BY 4.0" | allowed | closed paths not read | 2026-10-26 |
| `kulinarny.krakow.pl` | City of Kraków | only `AhrefsBot` closed | those of `www.krakow.pl` | allowed | as `www.krakow.pl` | 2026-12-24 |
| `kultur.istanbul` | Kültür AŞ, the municipality of Istanbul | open | none linked, only a privacy page | allowed | nothing bars reading | 2026-12-22 |
| `www.kulturbrauerei.de` | TLG Kulturbrauerei GmbH & Co. KG | comments on content signals only, no rule | [for private and non-commercial use only](https://www.kulturbrauerei.de/impressum/); silent on automated reading | allowed | nothing bars reading; no fact is taken, and its English page answers 500 | 2026-12-22 |
| `kulturenvanteri.com` | Kültür Envanteri | some paths closed | [bar automated access](https://kulturenvanteri.com/kullanim-kosullari/): copying the data "bot, örümcek (spider), tarayıcı … 'içerik kazıma' (web scraping)" into databases without permission "kesinlikle yasaktır" | refused | terms bar collecting the data by bots or scraping, with no leave for an AI agent | 2026-10-25 |
| `www.kulturportali.gov.tr` | Ministry of Culture and Tourism | `Claude-User`, `ClaudeBot` and `anthropic-ai` under `Disallow: /` | not read | refused | its `robots.txt` | 2026-12-22 |
| `kultursanat.istanbul` | the city's culture and art site | unreachable (no answer) | not read | refused | unreachable; to be read again | 2026-12-22 |
| `www.kumeudistrict.co.nz` | Kumeu district site | none (404) | no terms page found | allowed | nothing of it is cited | 2026-12-23 |
| `kumeuriver.co.nz` | Kumeu River Wines | shop paths closed (Shopify) | bar spidering, crawling and scraping | refused | the same request: not followed | 2026-12-23 |
| `kumparan.com` | kumparan, a news site | names `Claude-User` and allows it | none found | allowed | nothing refuses | 2026-12-24 |
| `kun.uz` | Kun.uz, news | open to `*`; `ClaudeBot` and `anthropic-ai` under `Disallow: /`, a refusal of training | none linked; a footer lets its texts be used only with written consent, silent on robots | allowed | five articles read, on the Imam al-Bukhari complex and the festival Sharq Taronalari | 2026-12-22 |
| `kurama-spa.com` | Kurama Onsen | only admin and search paths closed | not read | allowed | closed paths not read | 2026-12-21 |
| `kureansiklopedi.com` | Küre, an encyclopaedia | open | bar scraping | refused | its terms | 2026-12-22 |
| `kuskovo.ru` | Ostankino and Kuskovo Museum-Reserve | open to `*` | none linked | allowed | the restoration site is drawn by script and gives no text | 2026-12-23 |
| `www.kuzacave.com` | Kuza Cave | shop and admin paths closed | only a [privacy page](https://www.kuzacave.com/privacy-policy), silent on automated reading | allowed | closed paths not read; facts only | 2027-01-02 |
| `kuzminki-lublino.ru` | not known | not reached | not read | refused | the name does not resolve | 2026-12-23 |
| `kuzminki-park.ru` | not known | not reached | not read | refused | the name does not resolve | 2026-12-23 |
| `kuzpark.ru` | not known | not reached | not read | refused | the certificate does not match the name; not worked around | 2026-12-23 |
| `kvmgm.ktb.gov.tr` | Ministry of Culture and Tourism | open | none linked, only a personal-data notice | allowed | nothing bars reading | 2026-12-22 |
| `www.kwangjangmarket.co.kr` | Gwangjang Market | not read | not read | refused | its certificate fails | 2026-12-24 |
| `kws.go.ke` | Kenya Wildlife Service | unreachable (no answer within 20 s) | not read | refused | `robots.txt` unreachable, read as a complete disallow (RFC 9309 § 2.3.1.4) | 2026-10-26 |
| `kwv.co.za` | KWV | closes only `ClaudeBot`, a training crawler | read: personal, non-commercial use; no copying of text | allowed | facts only, no text copied | 2026-12-23 |
| `www.kyobobook.co.kr` | Kyobo Book Centre | open to Claude-User, closed to ClaudeBot | [terms of 9 February 2026 forbid the collecting of the service's data by agents, robots, crawlers or scrapers without written leave](https://contents.kyobobook.co.kr/pmtn/policy/html/provision_v2026_02_09.html) | refused | only the terms were read | 2026-12-24 |
| `www.kyohaku.go.jp` | Kyoto National Museum (National Institutes for Cultural Heritage) | none (404) | [bar copying](https://www.kyohaku.go.jp/jp/policy/): "著作権者の許可なく改変、複製…方法の如何を問わず二次利用行為を一切禁じます"; silent on robots, mining and AI | allowed | a bar on copying is no bar on reading; only the home and policy pages read, nothing of it written into the gold | 2026-12-21 |
| `www.kyoto-gioncorner.com` | Kyoto Traditional Arts Foundation (Ōkini Foundation) | none (`/robots.txt` 404) | the linked privacy page answers 404 | allowed | the home page read | 2026-12-21 |
| `www.kyoto-nishiki.or.jp` | Kyoto Nishiki Market shopping street association | only `/wp-admin/` closed | not read | allowed | closed paths not read | 2026-12-21 |
| `www.kyoto-station-building.co.jp` | Kyoto Station Building Development Co., Ltd. | only `/wp/wp-admin/` closed | not read | allowed | closed paths not read | 2026-12-21 |
| `kyoto.travel` | City of Kyoto and Kyoto City Tourism Association | open | [silent on automated reading](https://kyoto.travel/en/privacy-policy) | allowed | — | 2026-10-02 |
| `kyotocity-kyocera.museum` | Kyoto City KYOCERA Museum of Art (City of Kyoto) | open (a full disallow for `Googlebot-Image` only) | [bar copying](https://kyotocity-kyocera.museum/terms/): "許可なく複製、転用…などの二次利用をすることを固く禁じます"; silent on robots, mining and AI | allowed | a bar on copying is no bar on reading; only the home and terms pages read | 2026-12-21 |
| `www.kyotohandicraftcenter.com` | Kyoto Handicraft Center | none (404) | not read | allowed | no robots.txt; the centre's own pages, read once each | 2026-12-21 |
| `www.kyotomm.jp` | Kyoto International Manga Museum (Kyoto Seika University) | some paths closed (WordPress admin, search); the fetch tool read it, while a plain client's request answered 403 | [bar copying](https://kyotomm.jp/en/sitepolicy/): copyright held by the museum, use within the personal use the Copyright Act permits; silent on robots, mining and AI | allowed | closed paths not read; a bar on copying is no bar on reading | 2026-12-21 |
| `www.kyotorailwaymuseum.jp` | Kyoto Railway Museum (JR West) | none (404) | no terms page linked from the home page | allowed | only the home page read | 2026-12-21 |
| `www.kyototourism.org` | Kyoto Prefecture ("Another Kyoto") | open | [silent on automated reading](https://www.kyototourism.org/en/privacy/) | allowed | — | 2026-10-02 |
| `la-motte.com` | La Motte | open | only a privacy page | allowed | robots.txt | 2026-12-23 |
| `www.la-razon.com` | La Razón, La Paz | sends to `larazon.bo` | not read | not read | no page of it was needed | 2026-12-24 |
| `labasilique.org` | Basilica of Our Lady of Heliopolis | answered 500 | not read | refused | — | 2026-12-22 |
| `lacasadetono.mx` | La Casa de Toño | closes /wp-json/ | those of its app, silent on automated reading | allowed | closed path not read | 2026-12-23 |
| `www.lacolombe.restaurant` | La Colombe Restaurant Group | open; content signals allow search, ai-input and ai-train | none linked | allowed | robots.txt | 2026-12-23 |
| `www.lagaceta.com.ar` | La Gaceta (Tucumán) | some paths closed (archive, search, AJAX) | no terms page linked | allowed | closed paths not read | 2026-10-26 |
| `www.laguarida.com` | the restaurant's own site | open | none linked | allowed | — | 2026-12-24 |
| `lahabana.com` | — | unreachable | not read | refused | `robots.txt` unreachable, read as a complete disallow (RFC 9309 § 2.3.1.4) | 2026-10-02 |
| `www.lahabana.gob.cu` | Portal del Ciudadano de La Habana | answers a challenge | not read | refused | turns programs away | 2026-12-24 |
| `www.lahora.com.ec` | Diario La Hora, Ecuador | `User-agent: *` with `Disallow: /`; search crawlers let in by name, `Claude-User` not among them | not read | refused | its robots file closes the site to agents it does not name | 2027-01-02 |
| `www.laiguana.tv` | La Iguana TV, a news site of Venezuela | `use=reference`, training refused; `Claude-User` not named | a cookie page only | allowed | nothing refuses | 2026-12-24 |
| `www.lajiribilla.cu` | La Jiribilla, cultural magazine | WordPress paths closed | none linked from the home page | allowed | closed paths not read | 2026-12-24 |
| `landezine-award.com` | Landezine | `/wp-admin` closed | none found | allowed | — | 2026-12-22 |
| `www.lanewayfestival.com` | Laneway Festival | no rules | personal, non-commercial viewing; no reproduction without permission | allowed | facts only; nothing of it is cited | 2026-12-24 |
| `langenachtdermuseen.berlin` | Kulturprojekte Berlin GmbH | `/wp-admin/` closed | [silent on automated reading](https://langenachtdermuseen.berlin/impressum/) | allowed | closed path not read; `www.lange-nacht-der-museen.de` leads here | 2026-12-22 |
| `www.languagecourse.net` | LanguageCourse S.L. | some paths closed | [bar "framing, scraping, data-mining, extraction or collection of the content"](https://www.languagecourse.net/terms-and-conditions.php) | refused | terms bar scraping and mining | 2027-01-02 |
| `www.languageinternational.com` | Language International, course listing | some paths closed; `ClaudeBot` among the crawlers named | [bar copying "using any robot, spider, scraper or other automated means"](https://www.languageinternational.com/terms-of-use) | refused | terms bar automated access | 2027-01-02 |
| `lanouvelletribune.info` | La Nouvelle Tribune | some paths closed | [bar reproduction](https://lanouvelletribune.info/mentions-legales/) | allowed | no bar on programs; facts only | 2026-12-24 |
| `www.laoperabar.com` | Bar La Ópera | none (404) | none found | allowed | | 2026-12-23 |
| `www.laosheteahouse.com` | Lao She Teahouse | not read | not read | refused | its certificate has expired | 2026-12-24 |
| `lapatilla.com` | La Patilla, a news site | 403 | not reached | refused | the site turns the request away | 2026-12-24 |
| `larenaissance.com.au` | La Renaissance | some paths closed | [silent on automated reading](https://larenaissance.com.au/pages/terms-conditions) | allowed | closed paths not read | 2026-12-22 |
| `larepublica.pe` | La República, Lima | closes named agents, ours not among them | bars access and storing by any system without written leave | refused | the terms forbid it | 2026-12-24 |
| `larganochedelosmuseos.gmsantacruz.gob.bo` | the city's night of museums | answers 400 | not read | not read | its robots.txt could not be read | 2026-12-27 |
| `www.larinconada.com.bo` | La Rinconada, a private park with a restaurant | service paths closed | none found (`/terms`, `/legal`, `/privacy-policy` are 404s, and its menus link none) | allowed | nothing refuses | 2026-12-27 |
| `laroussecocina.mx` | Larousse Cocina | read; the home page answers 403 | not read | refused | | 2026-12-23 |
| `lastsecond.ir` | لست‌سکند (LastSecond) | some paths closed | no terms page linked | allowed | closed paths not read | 2026-10-02 |
| `latestly.com` | LatestLY, news | no answer | not read | refused | no page could be opened in December 2026 | 2026-12-23 |
| `lavra.ru` | Trinity Lavra of St Sergius | some paths closed, `Crawl-delay: 10` | none linked | allowed | both addresses give the same page | 2026-12-23 |
| `www.lawa.org.nz` | Land, Air, Water Aotearoa | 403 from a firewall | not read | refused | 403 to programs | 2026-12-23 |
| `www.laylita.com` | Laylita.com, recipe site of an Ecuadorian cook | service paths closed | no terms page linked (a [privacy policy](https://www.laylita.com/privacy-policy/) only; "No copy without authorization" in the footer) | allowed | a bar on copying is no bar on reading | 2027-01-02 |
| `lbb.in` | LBB, city guide | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `leap.unep.org` | UNEP and partners, UNEP Law and Environment Assistance Platform | some paths closed (Drupal's default) | not read | not read | not needed | 2027-01-02 |
| `lebua.com` | lebua Hotels & Resorts | open | the privacy page allows extracts; silent on programs | allowed | facts only | 2026-12-24 |
| `www.leeumhoam.org` | Samsung Foundation of Culture | none (404) | none linked on the pages read | allowed | visit page only; the page asks leave for its pictures and texts in publications: facts only | 2026-12-24 |
| `lefaso.net` (and `tourisme.lefaso.net`) | LeFaso.net, a private news site of Burkina Faso | a group headed `User-agents: *` (sic) with `Allow: /`, `/spip.php/`, search and login paths closed, `Crawl-delay: 5`; `PetalBot` under `Disallow: /`; no Anthropic agent named; the same file through the fetch tool and to an ordinary client; `tourisme.lefaso.net` answers 404 | bar copying (footer): "Droits de reproduction et de diffusion réservés"; the footer's terms links point nowhere (`#`); silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; one page at a time, at least 5 seconds apart (its `Crawl-delay`); article URLs (`/spip.php?articleN`) are not under the closed `/spip.php/` | 2026-12-18 |
| `www.lefigaro.fr` | Le Figaro | the `Claude-User` group closes `/` and leaves `/voyages`, `/bons-plans` open; `ClaudeBot`, `anthropic-ai` under `Disallow: /` | not read | refused | the fetch tool declines the host, so no page of it can be read; `/voyages` would otherwise be open to it | 2026-10-25 |
| `www.legendariosdelguajirito.com` | the show's own site | open | none linked | allowed | the home page is a script without text | 2026-12-24 |
| `legislation.nsw.gov.au` | NSW Parliamentary Counsel's Office | some paths closed | not read | refused | answers 403 to the page | 2026-12-23 |
| `www.leighsawmillcafe.co.nz` | Leigh Sawmill Cafe | some paths closed (Squarespace list) | silent on programs | allowed | closed paths not read | 2026-12-24 |
| `www.lekkeslaap.co.za` | LekkeSlaap | answers 403 | not read | refused | the site refuses programs | 2026-12-23 |
| `www.lemke.berlin` | Brauerei Lemke Berlin | open to `*` | [silent on automated reading](https://www.lemke.berlin/impressum) | allowed | nothing bars reading | 2026-12-22 |
| `www.lemonde.fr` | Le Monde | closes Claude's agents and forbids automated browsing | not read | refused | its `robots.txt` | 2026-12-24 |
| `www.lengnoeiyi.com` | Wat Mangkon Kamalawat | - | - | refused | the name does not resolve | 2026-12-24 |
| `lenkom.ru` | Lenkom Theatre, Moscow | some paths closed | rules for visitors read: none on programs | allowed | closed paths not read | 2026-12-23 |
| `lenta.ru` | news | no answer | not read | refused | — | 2026-12-23 |
| `www.lepacha.com` | Le Pacha 1901 | empty | no terms page linked | allowed | home page only | 2026-12-22 |
| `lepetitjournal.com` | Le Petit Journal | some paths closed | [bar copying](https://lepetitjournal.com/mentions-legales-15) | allowed | a bar on copying is no bar on reading; facts only; closed paths not read | 2026-12-23 |
| `lequotidien.sn` | Le Quotidien | answers 403 | not read | refused | refuses the program; items republished on allAfrica are read there | 2026-12-24 |
| `ler.letras.up.pt` | the library of the University of Porto's Faculty of Arts | the certificate has expired | not reached | refused | the certificate does not hold | 2026-12-24 |
| `www.leral.net` |  | read | not read | not read | only robots.txt read; no page opened | 2026-12-24 |
| `lesoirdebamako.com` | Le Soir de Bamako | only `/wp-admin/` closed | none found | allowed | facts only | 2026-12-24 |
| `lesoleil.sn` | Le Soleil | open | [bar reproduction](https://lesoleil.sn/mentions-legales/) | allowed | personal and informative use; facts only | 2026-12-24 |
| `letsgosurfing.com.au` | Let's Go Surfing | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `www.lexpressdufaso-bf.com` | L'Express du Faso, a daily of Bobo-Dioulasso | `/wp-admin/` closed | [bar reproduction](https://www.lexpressdufaso-bf.com/mentions-legales/); silent on automated reading | allowed | a bar on copying is no bar on reading | 2026-12-22 |
| `www.lhm-hotels.com` | Legian Hotel Management | Japanese and older paths closed | none seen but a privacy page | allowed | one page read | 2026-12-22 |
| `www.libertaddigital.com` | Libertad Digital | some paths closed | not read (no terms page at the guessed address) | allowed | closed paths not read | 2026-12-16 |
| `libreinfo.net` | Libreinfo.net, a news site of Burkina Faso | `Content-Signal: search=yes,ai-train=no,use=reference`; `ClaudeBot` under `Disallow: /`, a refusal of training; open to `*` | no terms page linked, only a privacy page | allowed | — | 2026-12-22 |
| `lightfest.ru` | Circle of Light festival | some paths closed, `Crawl-delay: 2` | "all rights reserved" and a privacy policy, silent on programs | allowed | facts only; the delay kept | 2026-12-23 |
| `lighthouse.mq.edu.au` | Macquarie University, its news | a web page, no rules | not read | refused | the site refuses programs (403) | 2026-12-22 |
| `limantour.tv` | Licorería Limantour | none (404) | none found | allowed | | 2026-12-23 |
| `limelight-arts.com.au` | Limelight, a music magazine | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `listelist.com` | ListeList | some paths closed | [silent on automated reading](https://listelist.com/kunye/) | allowed | closed paths not read | 2026-12-23 |
| `listverse.com` | Listverse Limited (parent Ranker, Inc.) | open (`User-agent: *` / `Disallow:`) | [bar copying](https://listverse.com/terms-of-use/): "You may not modify, print or copy any part of the Website"; silent on robots, mining and AI | allowed | a bar on copying is no bar on reading; judged on its own `robots.txt`, not its parent's | 2026-10-25 |
| `www.limesromania.ro` | Programul Național Limes (no operator named) | none (404) | no terms page; a copyright line in the footer | allowed | — | 2026-12-16 |
| `www.linfamily.ntpc.gov.tw` | The Lin Family Mansion and Garden, New Taipei City (林本源園邸) | open | [privacy and security page](https://www.linfamily.ntpc.gov.tw/xmdoc/cont?xsmsid=0G350704794989524232), silent on programs | allowed | facts only | 2027-01-02 |
| `www.liputan6.com` | Liputan6, a news site | service paths closed | a disclaimer; nothing on programs | allowed | nothing refuses | 2026-12-24 |
| `www.lisboa.pt` | City of Lisbon | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference` (www.lisboa.pt) | not read | refused | the site refuses programs (403) | 2026-12-24 |
| `lisboaparapessoas.pt` | Lisboa Para Pessoas | WordPress paths closed | [bar collection by robots](https://lisboaparapessoas.pt/termos) | refused | its terms | 2026-12-24 |
| `www.lisboastorycentre.pt` | Lisboa Story Centre (ATL) | system paths closed; a delay of 10 s | none found | allowed | one request in 10 s | 2026-12-24 |
| `lisbonlisboaportugal.com` | Philip Giddings, one guide on four sites | `/ix/` and `/ebook/` closed | disclaimer and privacy only; the author complains of AI that repeats him without naming him | allowed | facts only, the page named each time | 2026-12-24 |
| `lisbonquake.com` | Quake, Lisbon Earthquake Centre | open | [bar reproduction](https://lisbonquake.com/termos), silent on programs | allowed | facts only | 2026-12-24 |
| `listindiario.com` | Editora Listín Diario, S.A. (Listín Diario, Santo Domingo) | open (`User-agent: *`, `Allow: /`; search, tag and print paths closed), the same through the fetch tool and to an ordinary client; no usage signal; `/.well-known/tdmrep.json` answers 404 | [bar copying](https://listindiario.com/aviso-legal.html): § 3.4 "está prohibido modificar, copiar, reutilizar, explotar, reproducir … si no se cuenta con la autorización expresa y por escrito de LISTÍN DIARIO"; silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; names only recorded; closed paths not read | 2026-12-18 |
| `www.littlestepsasia.com` | Little Steps Asia | 403 | not reached | refused | answers 403 to our User-Agent | 2026-12-22 |
| `liveandletsfly.com` | Live and Let's Fly | `ClaudeBot`, `GPTBot` and others under `Disallow: /`; `Claude-User` allowed; `*` some paths closed | no terms page read; the robots file's comment allows excerpts with credit | allowed | a refusal of training refuses no reading; facts only | 2026-12-23 |
| `www.livelaw.in` | LiveLaw, court news | search paths closed | personal, non-commercial use; silent on robots | allowed | facts only | 2026-12-23 |
| `www.livemint.com` | Mint, newspaper | open | bar robots, spiders and scrapers | refused | terms | 2026-12-23 |
| `www.livescience.com` | Future US, LLC (Future plc) | open to `*`; no Anthropic group | [bar automated access, bar mining](https://futureplc.com/terms-and-conditions-us/): Ground Rules k, "use any robot, mods, hacks, spider, crawlers or other automatic device … that intercepts, 'mines,' scrapes or otherwise accesses the Services … (in no event shall any robots.txt file … be construed as granting written permission …)" | refused | terms bar robots, scraping and mining, with no leave for an AI agent; nothing of it read | 2026-10-25 |
| `www.livius.org` | Livius.org (Jona Lendering) | open (comments only; no content signal set) | no terms page read; footer "All rights reserved" | allowed | — | 2026-10-26 |
| `liyuantheatre.cn` | a ticket agency, not the theatre | open | none linked | allowed | named for what it is | 2026-12-24 |
| `www.local-life.com` | Local Life (Lifeboat Limited) | `/*widget*/` closed | [terms](https://www.local-life.com/terms): no reproduction; silent on automated reading | allowed | a bar on copying is no bar on reading | 2026-12-24 |
| `www.local.mx` | Local MX | open | no terms page linked | allowed | — | 2026-10-02 |
| `www.localguidetoegypt.com` | The Local's Guide To Egypt | open | [silent on automated reading](https://www.localguidetoegypt.com/privacy-policy) | allowed | — | 2026-10-02 |
| `www.localmatters.co.nz` | Local Matters (Mahurangi Matters, Hibiscus Matters) | open | terms of service and copyright notice: no reproduction; silent on programs | allowed | facts only; articles behind the free login are read only as far as they are shown | 2026-12-24 |
| `www.localsamosa.com` | Local Samosa, city magazine | open | 404 | not used | no page read | 2026-12-23 |
| `locavorenxt.com` | Locavore NXT | `/editorial/` previews closed | none seen | allowed | the home page read; `www.locavorenxt.com` does not answer | 2026-12-22 |
| `lojascomhistoria.pt` | Lojas com História, City of Lisbon | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`; `anthropic-ai` and `Claude-Web` closed among the training crawlers | [the city's legal notice](https://lojascomhistoria.pt/termos-e-condicoes), silent on reading | allowed | a refusal of training refuses no reading | 2026-12-24 |
| `lokasibali.com` | Lokasi Bali, a directory | `/api/` paths closed | none seen but a privacy page | allowed | its listings carry no date | 2026-12-22 |
| `www.lokmattimes.com` | Lokmat Times | open | [bar "robots", "spiders" that send more requests than a person could](https://www.lokmattimes.com/terms-of-use/) | not used | the terms were read after one page; no file uses it, and none should | 2026-12-23 |
| `www.london-tickets.co.uk` | Headout Inc. (London Tickets) | open | [bar automated access](https://www.london-tickets.co.uk/terms/): § 9.2.2, the same Headout clause | refused | terms bar robots and scrapers, with no leave for an AI agent; nothing of it read | 2026-10-25 |
| `londonmuseum.org.uk` | London Museum | `Content-Signal: search=yes,ai-train=no,use=reference`; `ClaudeBot`/`Claude-Web` groups | [terms](https://londonmuseum.org.uk/about/policies/terms-of-use/): clause 1.4/§ 6 forbids scraping by external generative AI platforms | refused | terms bar scraping by AI platforms; nothing read | 2026-12-16 |
| `www.lonelyplanet.com` | Lonely Planet, a Red Ventures company (home page footer) | some paths closed | [bar mining, bar automated access](https://www.lonelyplanet.com/legal/website-terms) | refused | terms prohibit text-and-data mining, and "You may not copy, store, scrape or use any part of our site without permission" | 2026-10-02 |
| `www.lonelyplanet.de` | MAIRDUMONT GmbH & Co. KG (German edition) | `ClaudeBot` under `Disallow: /`, a refusal of training | [bar mining, bar AI use](https://www.lonelyplanet.de/impressum) | refused | terms bar mining and use by AI | 2026-10-25 |
| `www.lonelyplanet.es` | Editorial Planeta, S.A.U. (geoPlaneta), Spanish edition | allows Anthropic agents by name | [silent on automated reading](https://www.lonelyplanet.es/condiciones-de-uso-de-la-web) | allowed | — | 2026-10-02 |
| `www.lonelyplanet.fr` | EDI8 (Place des éditeurs), exclusive licensee of Lonely Planet Global Limited for French | some paths closed | [bar mining, bar AI use](https://www.lonelyplanet.fr/conditions-generales-dutilisation) | refused | terms bar use by or for AI | 2026-10-02 |
| `www.lonelyplanetitalia.it` | EDT srl (Italian edition; footer: "© 2026 Lonely Planet, a Red Ventures company") | open | no terms page linked | allowed | — | 2026-10-02 |
| `www.longfuyan.org.tw` | Zushi Temple, Sanxia (own site) | no answer (times out) | not reached | refused | - | 2027-01-02 |
| `www.longnice.com.tw` | Longnice Hot Spring (瀧乃湯), Beitou | open but some paths | not read | not read | only `robots.txt` asked; not needed | 2027-01-02 |
| `www.looptt.com` | Loop News | refuses the connection | not reached | refused | the site did not answer | 2027-01-02 |
| `lorestanology.lu.ac.ir` | Lorestan University | open (`Allow: /`, admin and document paths closed) | not read (Terms of Use page linked, not fetched) | allowed | judged on `robots.txt`; closed paths not read | 2026-10-26 |
| `www.losdanzantes.com` | Grupo Los Danzantes | open | none found | allowed | | 2026-12-23 |
| `www.losdanzantescoyoacan.com` | Los Danzantes Coyoacán | closes /wp-admin/ | none found | allowed | closed path not read | 2026-12-23 |
| `losinyiostrov.ru` | Losiny Ostrov National Park | `/my/`, `/checkout/` closed | none on programs | allowed | closed paths not read | 2026-12-23 |
| `lospinos.cultura.gob.mx` | Secretaría de Cultura | closes /Propuestas/ | none found | allowed | | 2026-12-23 |
| `www.lostiempos.com` | Los Tiempos, Cochabamba | ten seconds between requests | bars access and storing by any system without written leave | refused | the terms forbid it | 2026-12-24 |
| `www.lotteworld.com` | Lotte | - | could not be read | refused | - | 2026-12-24 |
| `www.louvre.fr` | Établissement public du musée du Louvre | Anthropic agents named, with image files closed (`Disallow: /*.jpg$` and the like) | [bar copying](https://www.louvre.fr/mentions-legales): reproduction "sans l'autorisation expresse des auteurs ou de leurs ayants droit est strictement interdite"; the ADAGP clause bars mining and AI training only for works of the ADAGP repertoire (modern artists' rights), not the pages read | allowed | a bar on copying is no bar on reading; the mining reservation covers the ADAGP repertoire only; image files not read | 2026-10-25 |
| `www.lovecentralcoast.com` | Central Coast tourism | a web page, no rules | not read | refused | the site refuses programs (403) | 2026-12-22 |
| `lovekrakow.pl` | LoveKraków | Drupal system paths closed | none found: no link in the footer, guessed addresses answer 404 | allowed | facts only | 2026-12-24 |
| `www.lovemoney.com` | LoveEverything.com Limited (lovemoney.com) | open | [bar copying](https://www.lovemoney.com/TermsOfUse): "Any other copying, distribution, storing or transmission of any kind … is strictly prohibited without our prior written permission." Silent on robots, scraping and AI | allowed | a bar on copying is no bar on reading; names only recorded | 2026-10-24 |
| `www.lovethailand.org` | Love Thailand | admin closed | privacy policy only | allowed | facts only | 2026-12-24 |
| `www.lovetillygroup.com` | Love Tilly Group | answered with a page, no rules | none linked from the pages read | allowed | — | 2026-12-22 |
| `lraber.asj-oa.am` | Lraber, bulletin of social sciences, by its name | `*` under `Disallow: /` | not read | refused | closed to every agent not named | 2026-12-24 |
| `lugares.inah.gob.mx` | INAH | some paths closed (Drupal's default) | not read | allowed | closed paths not read; judged on `robots.txt` | 2026-12-13 |
| `www.lugaresturisticos.org` | Lugares Turísticos, a travel guide | service paths closed | none found | allowed | nothing refuses | 2026-12-24 |
| `lumpineestadium.com` | - | - | not read | not used | sends the visitor to another address | 2026-12-24 |
| `www.lunaparksydney.com` | Luna Park Sydney | none served, a challenge page instead | not read | refused | the site answers 429 with a challenge | 2026-12-22 |
| `www.lungshan.org.tw` | Bangka Lungshan Temple, Taipei (艋舺龍山寺) | open | [copyright statement](https://www.lungshan.org.tw/zh-Hant/copyright): no copying without written leave but for fair use; silent on programs | allowed | facts only | 2027-01-02 |
| `lusavorich.am` | not known | the name does not exist, with `www.` as without | not read | refused | no site at this address; the address of today not found | 2026-12-24 |
| `www.lusoponte.pt` | Lusoponte, the Tagus bridges | certificate fails | not read | refused | not worked around | 2026-12-24 |
| `www.luvariaulisses.com` | Luvaria Ulisses | backend paths closed | privacy policy only | allowed | closed paths not read | 2026-12-24 |
| `luxatic.com` | Luxatic | open | [terms](https://luxatic.com/terms-and-conditions/): page did not load as text | allowed | judged on `robots.txt` alone; a content blog, weak | 2026-12-16 |
| `luxindiatours.com` | Lux India Tours | `/api`, `/admin` closed | [bar reproducing the text](https://luxindiatours.com/terms), silent on robots | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.luxunmuseum.com.cn` | Beijing Lu Xun Museum | none (404) | a legal statement on the site bars commercial use and reprinting without leave, silent on automated reading | allowed | facts only; answers on http alone | 2026-12-24 |
| `www.luzhniki.ru` | Luzhniki | not reached | not read | refused | unreachable: its certificate cannot be verified | 2026-12-23 |
| `lwj.sanya.gov.cn` | 三亚市旅游和文化广电体育局 (Sanya Municipal Bureau of Tourism, Culture, Radio, Television and Sports) | none (404 through the fetch tool and to an ordinary client) | not read: the footer's 版权所有 page was not opened | allowed | judged on `robots.txt` alone; the site holds the bureau's news and statistics and recommends no sight, so nothing of it is counted | 2026-12-18 |
| `www.lwt.co.kr` | Lotte | - | could not be read | refused | - | 2026-12-24 |
| `lwt.hainan.gov.cn` | 海南省旅游和文化广电体育厅 (Hainan Provincial Department of Tourism, Culture, Radio, Television and Sports) | none (`/robots.txt` redirects to a 404 page that holds no rules) | not read | refused | the home page gave the fetch tool no data in 30 s; to be read again | 2026-12-18 |
| `lxfactory.com` | LX Factory | none (a page is served in its place) | none found | allowed | a page drawn by a script, with no text; its address only | 2026-12-24 |
| `m.akhbarelyom.com` | Akhbar El-Yom | `Claude-User` under `Disallow: /` | not read | refused | — | 2026-12-22 |
| `m.bjnews.com.cn` | The Beijing News | open, Crawl-delay 5 | [as `www.bjnews.com.cn`](https://www.bjnews.com.cn/site/copyright) | allowed | facts only, five seconds between requests | 2026-12-24 |
| `m.gmw.cn` | Guangming Daily | `/content/` closed | not read | refused | the articles lie under the closed path | 2026-12-24 |
| `m.guardian.ng` | The Guardian of Nigeria, its mobile pages | the name does not resolve | not reached | refused | the site did not answer | 2026-12-24 |
| `m.pfcamp.com` | Petite France | - | - | refused | the certificate does not match the host | 2026-12-24 |
| `m.thepaper.cn` | The Paper | read, no bar to the articles | as `www.thepaper.cn` | allowed | facts only | 2026-12-24 |
| `www.m24.ru` | Moscow 24 | some paths closed | silent on programs | allowed | read, not cited | 2026-12-23 |
| `www.maat.pt` | MAAT, Fundação EDP | service paths closed | [bar automatic means](https://www.maat.pt/termos-de-utilizacao) | refused | its terms bar "software ou outros mecanismos automáticos"; its address only is written | 2026-12-24 |
| `www.machupicchu.gob.pe` | Ministerio de Cultura del Perú (Dirección Desconcentrada de Cultura de Cusco) | some paths closed | no terms page linked | allowed | only `/wp-admin/` is closed | 2026-12-21 |
| `mad-traveller.com` | Mad Traveller, a travel guide | open | none (404) | allowed | nothing refuses; facts only | 2026-12-24 |
| `www.madametussauds.com` | Merlin Entertainments | one path closed | [silent on automated reading](https://www.madametussauds.com/sydney/policies/terms-conditions/) | allowed | — | 2026-12-22 |
| `www.madbookings.com` | Mad Bookings, a South African travel agent | service paths closed | booking terms only | allowed | nothing refuses; facts only | 2026-12-24 |
| `madeswarung.com` | Made's Warung | open | none seen | allowed | the home page read | 2026-12-22 |
| `www.mafengwo.cn` | Mafengwo (马蜂窝) | disallows every agent (`User-agent: *` / `Disallow: /`) | not read | refused | `robots.txt` disallows every agent | 2026-10-24 |
| `mag.russpass.ru` | Russpass, the tourism platform of the Moscow City Tourism Committee (its journal) | some paths closed (`/admin`, `/preview/`, `/search-results`, under `*`); no Anthropic agent named | no terms page linked from the journal's footer (privacy policy and a personal-data notice only) | allowed | closed paths not read; `russpass.ru`, the platform's own host, is allowed in the table | 2026-11-03 |
| `magamcollection.northernbeaches.nsw.gov.au` | Northern Beaches Council | `ClaudeBot` closed, `*` open | not read | refused | every page answers 403 | 2026-12-22 |
| `magicpin.in` | magicpin, offers of restaurants | 403 | not read | refused | answers 403 | 2026-12-23 |
| `www.magicpin.in` | magicpin | 403 | not read | refused | answers 403 to programs | 2026-12-23 |
| `magpie.travel` | Magpie Travel | `/api/`, `/login`, `/admin` and the like closed | silent on programs | not used | the one page asked for is gone (404) | 2026-12-24 |
| `www.maidenshotel.com` | Maidens Hotel, Oberoi | 403 | not read | refused | refuses programs; named as a website only | 2026-12-23 |
| `www.maigoo.com` / `m.maigoo.com` | MAIGOO 买购网 (CN10) | open (`/ajaxstream/` only) | [bar robots](https://www.bang.cn/relief/): "未经公司许可，任何人不得擅自使用（包括但不限于通过任何机器人、蜘蛛等程序或设备监视、复制、传播、展示、镜像本服务中的内容）" | refused | terms bar robots and spiders, with no leave for an AI agent; nothing of it read | 2026-10-24 |
| `mainstand.co.th` | Main Stand | open | privacy policy only | allowed | facts only; not cited | 2026-12-24 |
| `maisondesesclaves.sn` |  | no answer | not read | refused | the host does not answer | 2026-12-24 |
| `www.maisonousmanesow.com` | Maison Ousmane Sow | some paths closed | not read | refused | the domain has lapsed: Wix answers with an error | 2026-12-24 |
| `maius.uj.edu.pl` | Jagiellonian University Museum, Collegium Maius | nothing closed | no terms of use found; [page on licences for pictures](https://maius.uj.edu.pl/kontakt/kwerendy-wypozyczenia-licencje), silent on automated reading; the privacy page, on `portal.uj.edu.pl`, *not read* | allowed | facts only | 2026-12-24 |
| `www.malaysia-traveller.com` | Malaysia Traveller, a guide | the name does not resolve | not reached | refused | the site did not answer | 2026-12-24 |
| `malaysia.travel` | Tourism Malaysia | open (`Disallow:` empty) | not read (answers 403) | refused | the home page, the terms pages and the article page answer 403 | 2026-10-24 |
| `mali24.info` | Mali 24 | open | none found | allowed | facts only | 2026-12-24 |
| `maliasilismz.go.tz` | the ministry of natural resources of Zanzibar | no answer | no answer | refused | the host did not answer | 2027-01-02 |
| `www.maliweb.net` | Maliweb, a Malian news site | some paths closed (`/cgi-bin/`, admin, editor, dev and staging paths); no Anthropic agent named; the same through the fetch tool and to an ordinary client | not read | allowed | judged on `robots.txt`; one article on a boat's sinking read for Mopti's gold | 2026-12-24 |
| `www.maly.ru` | Maly Theatre, Moscow | `*` open; `ClaudeBot`, `GPTBot`, `anthropic-ai` and `ChatGPT-User` closed by name among many | rules for visitors read: none on programs | allowed | a refusal of training refuses no reading (#2012) | 2026-12-23 |
| `mam.inba.gob.mx` | Museo de Arte Moderno | answers 403 | not read | refused | | 2026-12-23 |
| `mamak.com.au` | Mamak | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.mamak.com.au` | Mamak | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.mambaonline.com` | MambaOnline | open | none found | allowed | robots.txt | 2026-12-23 |
| `mambocabaret.com` | - | - | - | refused | the names do not resolve | 2026-12-24 |
| `mamm.art` | Multimedia Art Museum | some paths closed | silent on programs | allowed | closed paths not read | 2026-12-23 |
| `mamy.am` | Modern Art Museum of Yerevan | open | terms: for personal use, no copying or distribution without consent; silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.mandarinoriental.com` | Mandarin Oriental Hotel Group | open but for `/test-pages/` and query paths | [legal notices](https://www.mandarinoriental.com/en/legal-notices) allow extracts, bar incorporation in other works; silent on programs | allowed | facts only; `photos.mandarinoriental.com` answers 410, nothing read | 2026-12-24 |
| `www.mangeremountain.co.nz` | Māngere Mountain Education Centre | certificate is for another name | not reached | not read | a failing certificate is not worked around | 2026-12-24 |
| `manggha.pl` | Manggha Museum of Japanese Art and Technology | no rules in the file | [shop rules](https://manggha.pl/regulamin) and [privacy page](https://manggha.pl/polityka-prywatnosci), silent on automated reading | allowed | facts only | 2026-12-24 |
| `manlybeachnews.com.au` | Manly Beach News | open | [silent on automated reading; copying needs leave](https://manlybeachnews.com.au/terms-and-conditions) | allowed | — | 2026-12-22 |
| `www.manlyoceanadventures.com.au` | Manly Ocean Adventures | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `manlysurfschool.com` | Manly Surf School | does not bar `Claude-User` from what was read | bar republishing and storing, not reading | allowed | — | 2026-12-22 |
| `www.manlywharf.com.au` | Manly Wharf | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `manlywharfhotel.com.au` | the business of that name | no answer | not read | not read | the address does not answer | 2026-12-22 |
| `manofmany.com` | Man of Many | some paths closed | [bar automated means and any use with an AI program](https://manofmany.com/terms) | refused | its terms; pages were read before them, nothing is cited | 2026-12-22 |
| `www.manowar.co.nz` | Man O' War Vineyards | shop paths closed (Shopify) | silent on automated reading | allowed | the same request in robots.txt: not followed | 2026-12-23 |
| `manteigaria.com` | Manteigaria (Portugália Restauração) | open | privacy policy only | allowed | — | 2026-12-24 |
| `www.manukauheadslighthouse.org.nz` | Manukau Heads Lighthouse Trust | names no closed path | not read: 403 | refused | 403 to programs | 2026-12-23 |
| `mapcusco.pe` | Fundación BBVA Perú (Museo de Arte Precolombino) | open | no terms page linked | allowed | — | 2026-12-21 |
| `www.mapple.net` | 株式会社昭文社 (Shobunsha), まっぷるウェブ | open | [silent on automated reading](https://www.mapple.net/term/) | allowed | — | 2026-10-02 |
| `mapprod3.environment.nsw.gov.au` | NSW Department of Planning and Environment, map services | none (404) | the datasets are CC BY on `data.nsw.gov.au` | allowed | the services the catalogue links, one request at a time | 2026-12-23 |
| `www.mapquest.com` | MapQuest (System1) | `anthropic-ai`, `Claude-Web`, `ClaudeBot` under `Disallow: /`, a refusal of training | not read | refused | the home page answers the fetch tool with no content (HTTP 202); nothing of it read | 2026-10-25 |
| `maps.adac.de` | ADAC (Allgemeiner Deutscher Automobil-Club e.V.) | some paths closed (`/route?*`) | ADAC's terms, as `www.adac.de` (allowed in the table) | allowed | — (its Brussels page read is a directory of fifty sights, not a selection; nothing counted) | 2026-10-24 |
| `maps.six.nsw.gov.au` | NSW Spatial Services | none (404) | not read | allowed | judged on `robots.txt` alone; nothing read | 2026-12-23 |
| `www.mapsofindia.com` | Maps of India | open | as `mapsofindia.com` | allowed | the same site with www; facts only | 2026-12-23 |
| `mapsofindia.com` | Maps of India | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `mapy.geoportal.gov.pl` | Head Office of Geodesy and Cartography, map services | none (404) | [those of the geoportal](https://www.geoportal.gov.pl/pl/o-geoportalu/regulamin/); [BDOT10k](https://www.geoportal.gov.pl/pl/dane/baza-danych-obiektow-topograficznych-bdot10k/) free for any use | allowed | its services give outlines; source named | 2026-12-24 |
| `www.maquipucuna.org` | Fundación Maquipucuna | `Content-Signal: search=yes, ai-input=yes`; open | no terms page linked | allowed | — | 2027-01-02 |
| `www.maraeatea.co.nz` | Marae Ātea | not read | not read | refused | its certificate is of another name | 2026-12-23 |
| `www.maraton.istanbul` | Istanbul Marathon | answers a challenge | not read | refused | a challenge, and pages answer 403 | 2026-12-23 |
| `www.maratondelahabana.com` | The Marabana's site, kept by RPM Racing S.L.U. | none (404) | [legal text](https://www.maratondelahabana.com/texto-legal/index.html) bars reproduction, silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.marcopolo.de` | MAIRDUMONT GmbH & Co. KG (Marco Polo) | `ClaudeBot` under `Disallow: /`; `*` open | [silent on automated reading](https://www.marcopolo.de/impressum) | allowed | a refusal of training refuses no reading (#2012) | 2026-10-25 |
| `www.marcosafricanplace.com` | Marco's African Place | open | none found | allowed | robots.txt | 2026-12-23 |
| `www.mardigras.org.au` | Sydney Gay and Lesbian Mardi Gras | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `margaritaislandvenezuela.com` | a guide to Margarita Island | open, `Claude-User` allowed by name | the home page answers 429 | refused | the site turns the request away | 2026-12-24 |
| `marhaba.qa` | Marhaba (Qatar) | `ClaudeBot`, `anthropic-ai`, `Claude-Web` under `Disallow: /`; `Content-Signal: search=yes,ai-train=no`; `*` open | no terms page linked; a copyright notice bars reproducing its material without written leave | allowed | a refusal of training refuses no reading (#2012); a bar on reproducing is no bar on reading: names only, a few pages, one at a time | 2026-10-25 |
| `mariacki.com` | St Mary's Basilica | `ai-train=no`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` closed, a refusal of training | [privacy page](https://mariacki.com/polityka-prywatnosci/), silent on automated reading; no terms of use found | allowed | a refusal of training only | 2026-12-24 |
| `marienkirche-berlin.de` | Kirchengemeinde St. Marien | open to `*` | [silent on automated reading](https://marienkirche-berlin.de/impressum/) | allowed | nothing bars reading | 2026-12-22 |
| `www.marinacascais.com` | Marina de Cascais | open, content signals all yes | privacy only | allowed | open to agents | 2026-12-24 |
| `mariposasdemindo.com` | Mariposas de Mindo, butterfly garden | none (404) | no terms page linked | allowed | nothing refuses | 2027-01-02 |
| `www.maritimemuseum.co.nz` | New Zealand Maritime Museum | open | written permission to use its material; silent on robots | allowed | facts are read, no text copied | 2026-12-23 |
| `www.maritimenz.govt.nz` | Maritime New Zealand | some paths closed | Crown copyright, reuse with the source named | allowed | closed paths not read | 2026-12-23 |
| `www.marketcity.com.au` | Market City | open | none on reading | allowed | nothing bars a reader | 2026-12-22 |
| `marketeer.sapo.pt` | Marketeer | two WordPress paths closed | bar copying and "criar ligações ou frames"; silent on reading | allowed | one page opened, nothing taken | 2026-12-24 |
| `markthalleneun.de` | Markthalle Neun GmbH | `/panel` closed | [silent on automated reading](https://markthalleneun.de/impressum) | allowed | closed path not read | 2026-12-22 |
| `www.marriott.com` | Marriott International | - | not read | not used | no page read | 2026-12-24 |
| `www.martinhodaarcada.pt` | Martinho da Arcada | none (404) | none linked | allowed | — | 2026-12-24 |
| `martiros-saryan.mus.am` | Martiros Saryan House-Museum, by its name | not read: the certificate has expired | not read | refused | a certificate that fails is not worked around | 2026-12-24 |
| `www.maskandpuppets.com` | Setia Darma House of Masks and Puppets | open | none linked | allowed | — | 2026-12-22 |
| `www.maspero.eg` | National Media Authority of Egypt | `GPTBot` and other AI crawlers closed, Claude not named; `*` open | no terms page linked | allowed | — | 2026-12-22 |
| `www.masrawy.com` | Masrawy | some paths closed | [silent on automated reading](https://www.masrawy.com/policy) | allowed | facts, not text | 2026-12-22 |
| `massispost.com` | Massis Post, a newspaper of Armenians abroad | open | none found on the home page | allowed | facts only | 2026-12-24 |
| `www.massolit.com` | Massolit Books | TLS handshake fails | *not read* | refused | not reachable | 2026-12-24 |
| `masterjikihaveli.com` | Masterji Kee Haveli | no answer | not read | refused | the name does not resolve | 2026-12-23 |
| `www.masumiyetmuzesi.org` | the Museum of Innocence | some paths closed; `ai-input=yes` | none linked, only a privacy page | allowed | closed paths not read | 2026-12-23 |
| `matadornetwork.com` | Matador Ventures, Inc. (Matador Network) | some paths closed (`/comments/`, `/search/`, `/trackback/`); `User-agent: *` / `Disallow:` (empty) | [bar copying](https://matadornetwork.com/content/tos/): § 5.4 "any unauthorized access, distribution, reproduction, copying, retransmission, publication, sale, exploitation" of the Site "is hereby expressly prohibited"; § 4.2(c) bars harvesting data "regarding other Users". Silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; names only recorded; closed paths not read | 2026-10-24 |
| `www.matakanacoast.co.nz` | Matakana Coast Tourism | open | privacy page only, silent on programs | allowed | no terms on the site | 2026-12-24 |
| `www.matakanavillage.co.nz` | Matakana Village | some paths closed (Squarespace list) | gift-card terms only, silent | allowed | closed paths not read | 2026-12-24 |
| `www.matakanawine.com` | Matakana winegrowers | not served | not reached | refused | answers 456 to programs | 2026-12-24 |
| `www.matarikifestival.org.nz` | Matariki Festival, Auckland Council Events | `/umbraco/` and `/search/` closed | none at the usual addresses (404) | allowed | the council's main site refuses programs, this one answers them | 2026-12-24 |
| `matenadaran.am` | Matenadaran, by its name | answers a challenge (403) | not read | refused | turns programs away; no page of it read | 2026-12-24 |
| `www.matichon.co.th` | Matichon | WordPress admin closed | privacy policy only | allowed | facts only; not cited | 2026-12-24 |
| `matosurf.com` | Matosurf, a guide to windsurfing spots | open | read: a legal notice, nothing on programs | allowed | nothing refuses | 2026-12-24 |
| `mattsnextsteps.com` | Matt's Next Steps, a first-hand travel blog (no legal entity named) | some paths closed (`/wp-admin/` only), read through the fetch tool; an ordinary client's request answers 406 from the server's mod_security | [bar copying](https://mattsnextsteps.com/terms-and-conditions/): "You must not republish, sell, rent, or duplicate content from the website without explicit written permission." Silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; names only recorded | 2026-12-18 |
| `www.mauermuseum.de` | Mauermuseum – Museum Haus am Checkpoint Charlie | shop paths closed | [silent on automated reading](https://www.mauermuseum.de/en/imprint/) | allowed | closed paths not read | 2026-12-22 |
| `www.mauerpark.berlin` | Grün Berlin GmbH | open to `*` | [silent on automated reading](https://www.mauerpark.berlin/impressum/) | allowed | nothing bars reading; reached by a redirect from `gruen-berlin.de` | 2026-12-22 |
| `www.mauerpark.info` | Freunde des Mauerparks e. V. | open to `*` | [silent on automated reading](https://www.mauerpark.info/kontakt/impressum/) | allowed | nothing bars reading | 2026-12-22 |
| `maunga.nz` | Tūpuna Maunga o Tāmaki Makaurau Authority | none (404) | no terms page | allowed | nothing refuses | 2026-12-23 |
| `mavimarmara.net` | Mavi Marmara, ferry line | some paths closed; `Content-Signal: ai-train=no, use=reference`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | none linked | allowed | a refusal of training only | 2026-12-23 |
| `www.maximobistrot.com.mx` | Máximo Bistrot | open, asks a delay of 10 s | none found | allowed | 10 s between requests | 2026-12-23 |
| `www.maybesammy.com` | Maybe Sammy | some paths closed | [silent on automated reading; copying needs leave](https://www.maybesammy.com/terms-conditions) | allowed | closed paths not read | 2026-12-22 |
| `www.mbcksslr.taipei` | The Shilin Official Residence's own site | no robots.txt (answers with its front page) | none found | allowed | its pages are built by a script: no text to read | 2027-01-02 |
| `www.mbk-center.co.th` | MBK Center | - | - | refused | the certificate cannot be verified | 2026-12-24 |
| `www.mca.com.au` | Museum of Contemporary Art Australia | some paths closed | no terms on automated reading found | allowed | closed paths not read | 2026-12-22 |
| `mccahonhouse.org.nz` | McCahon House Trust | `/admin/` closed | no terms page found | allowed | nothing refuses | 2026-12-23 |
| `mcn-sn.com` |  | no answer | not read | refused | the host does not answer | 2026-12-24 |
| `mcn.sn` | Musée des civilisations noires | answers 404 | not read | not read | no site there | 2026-12-24 |
| `mcqp.co.za` | Mother City Queer Project | not read | not read | refused | its certificate is for another name | 2026-12-23 |
| `www.mdsd.or.kr` | Myeongdong Cathedral | 503 | not read | refused | no page read | 2026-12-24 |
| `media.destinationnsw.com.au` | Destination NSW, the press site | some paths closed | allow use that is not commercial | allowed | closed paths not read | 2026-12-22 |
| `media.lonelyplanet.com` | Lonely Planet (file store on Amazon S3) | none | no terms page linked | refused | Lonely Planet's file store: its chapter previews are the publisher's content under the same terms as www.lonelyplanet.com, and the files carry a no-copy flag | 2026-10-02 |
| `media.rufford.org` | The Rufford Foundation | open | disclaimer silent on automated reading | allowed | — | 2026-12-23 |
| `media.taiwan.net.tw` | Open Multimedia Data in Tourism, Tourism Administration, Ministry of Transportation and Communications, Taiwan (觀光多媒體開放資料) | none (404) | [open data declaration](https://media.taiwan.net.tw/zh-tw/portal/home/license): open data may be used for any purpose with the source named; the terms of membership bar copying of text and pictures without leave | allowed | its declaration; facts only | 2027-01-02 |
| `mediahub.belmond.com` | Belmond | open | those of `www.belmond.com` | allowed | robots.txt | 2026-12-23 |
| `mediahub.seoul.go.kr` | Seoul Metropolitan Government, city news portal | `/search`, `/members` and some board pages closed | [privacy and copyright page](https://mediahub.seoul.go.kr/manage/page/privacyAgree.do): readers' posts CC BY-NC-ND; silent on automated reading | allowed | `/archives/<number>` only; facts, no pictures | 2026-12-24 |
| `mediamax.am` | Mediamax | some paths closed | terms: no reproduction without consent, but for free use by law, with a link; silent on automated reading | allowed | facts only | 2026-12-24 |
| `medias24.com` | Médias24 | answers 403 | not read | refused | refuses the program | 2026-12-24 |
| `www.mediaweek.com.au` | Mediaweek | some paths closed | not read | refused | `robots.txt` closes it to `ClaudeBot` | 2026-12-22 |
| `www.mediawiki.org` | Wikimedia Foundation | some paths closed (`/w/`, `/api/`, `Special:` pages) | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use): no "automated uses of the Project Websites that are abusive or disruptive", and an API user follows the API policies | allowed | closed paths not read | 2026-12-13 |
| `medium.com` | Medium | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `meduza.io` | Meduza | `/insite/` and `/embed/` closed | none linked from the pages read | allowed | one article read, on the Bukharan Jews | 2026-12-22 |
| `medyascope.tv` | Medyascope, news | answers 403 | not read | refused | answers 403 | 2026-12-22 |
| `meet.eslite.com` | Eslite, Taiwan | open | home page answers 403 | refused | the site turns programs away | 2027-01-02 |
| `megeriancarpet.am` | Megerian Carpet Armenia | some paths closed | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `www.meilanfang.com.cn` | Mei Lanfang Memorial Museum | open | none seen | allowed | a script page with no text to read | 2026-12-24 |
| `www.melhoresdestinos.com.br` | Melhores Destinos | open | no terms page linked | allowed | — | 2026-10-02 |
| `www.melkakunture.it` | Italo-Spanish Archaeological Mission | none (404) | none linked | allowed | — | 2026-12-23 |
| `melnikovhouse.org` | nobody: the domain is for sale | — | not read | refused | not to be given as the house's website | 2026-12-23 |
| `members.heraldcorp.com` | Herald Corporation, members and terms of the Korea Herald | `Disallow: /` for `*` | not read | refused | two pages of terms were asked for before the answer of robots.txt was read, and deleted unread | 2026-12-24 |
| `www.memo.ru` | Memorial | no answer | not read | refused | unreachable: the name does not resolve | 2026-12-23 |
| `memorial.assembly.go.kr` | National Assembly | - | - | refused | refuse programs | 2026-12-24 |
| `www.memorialdegoree.org` | Fondation Mémorial de Gorée (Tumblr) | allows | the foundation has a page of terms for its sites, at an address not opened | not read | only robots.txt read | 2026-12-24 |
| `memorials.rmg.co.uk` | Royal Museums Greenwich, Maritime Memorials | two search engines' agents with a delay of 20 seconds; `ClaudeBot`, `Anthropic-ai`, `Claude-Web` and other named agents closed | none found at the usual addresses | allowed | a refusal of training refuses no reading; facts only | 2027-01-02 |
| `www.memphistours.com` | Memphis Tours | admin, client, ajax and query paths closed, for `Claude-User` by name too | [silent on automated reading](https://www.memphistours.com/general/terms-conditions) | allowed | a tour seller: what a tour holds and its price | 2026-12-22 |
| `www.memurlar.net` | Memurlar.net, news for civil servants | open | [bar bots and scrapers](https://www.memurlar.net/kurumsal/uyelik-sozlesmesi) | refused | its terms | 2026-12-22 |
| `www.menorca.info` | Editorial Menorca, S.A. | `anthropic-ai`, `ClaudeBot` under `Disallow: /`; `*` open | [reservation of text and data mining](https://www.menorca.info/aviso_legal.html): reserves use "mediante técnicas de minería de textos y datos, web scraping, TDM, crawling" | refused | a reservation of text-and-data mining; nothing of it read | 2026-10-26 |
| `www.mentalfloss.com` | Minute Media | allows `ClaudeBot` and `Claude-Web` by name | [bar bots](https://www.minutemedia.com/policies/terms-and-conditions): prohibited is "Any automatic use which is intended or designed to gather information about or from the Service, including without limitation Bots, Crawlers, Spiders, Robots, Sifters and Load Testers" — with no "save with leave" qualifier, so the `robots.txt` allowance does not lift it | refused | terms bar robots, automated access or mining, with no leave for an AI agent; nothing of it read | 2026-10-24 |
| `www.mercadodecampodeourique.pt` | Mercado de Campo de Ourique | sends to plain http, empty | not read | refused | not settled | 2026-12-24 |
| `mercadoroma.com`, `mr.mercadoroma.com` | Mercado Roma | closes /build/ and asset folders | privacy notice only | allowed | | 2026-12-23 |
| `mercadosonora.com.mx` | Mercado Sonora | closes /wp-admin/ | none found | allowed | closed path not read | 2026-12-23 |
| `www.merian.de` | Jahreszeiten Verlag GmbH (Merian) | allows Anthropic agents by name | [silent on automated reading](https://www.merian.de/impressum) | allowed | — | 2026-10-02 |
| `merivale.com` | Merivale (also `theberesford.com.au`, `newportarms.com.au`) | a bot wall instead of the file | not read | refused | a bot wall | 2026-12-22 |
| `meros.uz` | Meros, register of Uzbekistan's heritage | unreachable (timeout) | not read | refused | no answer | 2026-12-22 |
| `mesprestiges.com` | Mes Prestiges | unreachable (500) | not read | refused | a server error | 2026-12-24 |
| `metadatosgeograficos.sernanp.gob.pe` | SERNANP, metadata | none (404) | not read | allowed | judged on `robots.txt` alone; nothing read | 2026-12-23 |
| `www.meteoweb.eu` | Socedit srl (MeteoWeb) | some paths closed | [allow with credit](https://www.meteoweb.eu/note-legali/): "L'utilizzo parziale dei contenuti del sito è consentito previa citazione della fonte" | allowed | — | 2026-10-24 |
| `www.metro.taipei` | Taipei Rapid Transit Corporation | none (the address answers a page with no rules) | [open data declaration](https://www.metro.taipei/News_Content.aspx?n=BD13B1ACE1C92D02&sms=397D9220FC82B394&s=791780E919AB130C) | allowed | nothing refuses | 2027-01-02 |
| `metropol-moscow.ru` | Hotel Metropol, Moscow | some paths closed | privacy and cookie policies only | allowed | closed paths not read | 2026-12-23 |
| `www.metropolitan-touring.com` | Metropolitan Touring, tour company | service paths closed | [silent on automated reading](https://www.metropolitan-touring.com/tac/) | allowed | closed paths not read | 2027-01-02 |
| `metsamor.mus.am` | Metsamor museum-reserve | not read: the certificate has expired | not read | refused | a certificate that fails is not worked around | 2026-12-24 |
| `mexico.kidzania.com` | KidZania | none | not read | allowed | drawn by a script: only the title is in the page | 2026-12-23 |
| `mexico.quadratin.com.mx` | Quadratín México | closes /wp-admin/ | none linked on the page read | allowed | closed path not read | 2026-12-23 |
| `mexicocity.cdmx.gob.mx` | Gobierno de la Ciudad de México | open | [silent on automated reading](https://mexicocity.cdmx.gob.mx/terms-of-use/) | allowed | — | 2026-10-02 |
| `www.mexicodesconocido.com.mx` | México Desconocido (g21 Comunicación) | open | no terms page linked | allowed | — | 2026-10-02 |
| `mexiconewsdaily.com` | Mexico News Daily | some paths closed | only a privacy page linked | allowed | facts only; closed paths not read | 2026-12-23 |
| `www.mfat.govt.nz` | New Zealand Ministry of Foreign Affairs | open | none found at the usual addresses | not used | the page wanted answered 404 | 2026-12-24 |
| `www.mfk-berlin.de` | Museum für Kommunikation Berlin | `/wp-admin/` closed | [silent on automated reading](https://www.mfk-berlin.de/impressum/) | allowed | closed paths not read | 2026-12-22 |
| `mg.co.za` | Mail & Guardian | open, only /_next/ and /preview/ closed | none found on its home page | allowed | no terms found; b1 read its robots.txt first | 2026-12-23 |
| `mgnsw.org.au` | Museums & Galleries of NSW | one path closed | no terms found | allowed | — | 2026-12-22 |
| `mgomz.com` | not known | not reached | not read | refused | the certificate does not match the name; not worked around | 2026-12-23 |
| `www.mgomz.ru` | Kolomenskoye, Izmailovo and Lyublino Museum-Reserve | every address with a `?`, `/administrator` and `/poisk` closed | none linked | allowed | the bare address answers with a broken page; `/ru/…` works | 2026-12-23 |
| `mgorki.ru` | Gorki Leninskiye Museum-Reserve | every address with a `?` closed | bar any use of the materials without the museum's permission; silent on automated reading | allowed | a bar on copying; facts only, no address with a `?` read | 2026-12-23 |
| `mgronline.com` | MGR Online | open | [bar commercial copying](https://mgronline.com/terms-condition), silent on programs | allowed | facts only | 2026-12-24 |
| `mhnsw.au` | Museums of History New South Wales | none (404, a web page answers) | [allows non-commercial use, silent on automated reading](https://mhnsw.au/copyright/) | allowed | — | 2026-12-22 |
| `www.mi-3.com.au` | Mi3 | not reached | not read | refused | answers 202 with an empty page | 2026-12-22 |
| `www.miamiandbeaches.com` | Greater Miami Convention & Visitors Bureau | some paths closed | [silent on automated reading](https://www.miamiandbeaches.com/website-privacy-policy-cookies-and-terms) | allowed | — | 2026-10-24 |
| `www.middleeasteye.net` | Middle East Eye | some paths closed | [silent on automated reading](https://www.middleeasteye.net/terms-and-conditions) | allowed | facts, not text | 2026-12-22 |
| `www.migrationology.com` | Migrationology, a travel blog | open | only a [privacy page](https://www.migrationology.com/privacy-policy), silent on automated reading | allowed | facts only | 2027-01-02 |
| `www.miho.jp` | MIHO MUSEUM (Shumei Culture Foundation) | none (redirects to the home page) | [bar copying](https://www.miho.jp/rule): use beyond personal use "許可なく…複製、転用…する事は法律で禁止されています"; links allowed only to the top page; silent on robots, mining and AI | allowed | a bar on copying is no bar on reading | 2026-12-21 |
| `milcentro.pe` | MIL Centro | open | [silent on automated reading](https://milcentro.pe/docs/terms); they keep the content for personal use and bar copying and republishing it | allowed | facts are taken, not text | 2026-12-21 |
| `www.milehacker.com` | MileHacker, a travel guide | open, one second between requests | read: nothing on programs | allowed | nothing refuses | 2026-12-24 |
| `www.milenio.com` | Milenio | 403 | not read | refused | no page read | 2026-12-23 |
| `www.millenniumpost.in` | Millennium Post | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.millisaraylar.gov.tr` | National Palaces (Presidency of Turkey) | some paths closed | none linked, only a personal-data notice | allowed | closed paths not read | 2026-12-22 |
| `www.milliyet.com.tr` | Milliyet, newspaper | some paths closed; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | [bar copying](https://www.milliyet.com.tr/kunye/) | allowed | a refusal of training only; closed paths not read | 2026-12-23 |
| `mincult.am` | Ministry of Culture, by its name | not read: no valid https, with `www.` as without | not read | refused | not reachable over https; the ministry of today, `escs.am`, did not answer either | 2026-12-24 |
| `mindalae.com.ec` | Museo Mindalae (Fundación Sinchi Sacha), Quito | cart addresses closed | [privacy policy only](https://mindalae.com.ec/politica-de-privacidad-y-cookies-museo-mindalae/) | allowed | — | 2027-01-02 |
| `mindofahitchhiker.com` | Mind of a Hitchhiker, blog | a cache directory closed | [a privacy page only](https://mindofahitchhiker.com/privacy/) | allowed | one page read, on climbing the minaret | 2026-12-22 |
| `mindtrip.ai` | Mindtrip | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `www.mingtombs.com` | Ming Tombs | no answer | not read | refused | its robots file could not be read | 2026-12-24 |
| `www.miniaturk.com.tr` | Kültür AŞ, the municipality of Istanbul | open | none linked | allowed | nothing bars reading | 2026-12-22 |
| `www.minneapolis.org` | Meet Minneapolis | some paths closed | no terms page linked (privacy policy only) | allowed | — | 2026-10-24 |
| `www.minube.com` | P.R.S. Marketing Services, S.L. and Media Travel, S.L. (minube) | some paths closed (`User-agent: *` closes hotel, flight, profile and AJAX paths, `/guias/*`, `/que_ver-en/*`; `/tips/` open); no Anthropic agent named; the same file through the fetch tool and to an ordinary client; no usage signal | [bar extraction](https://www.minube.com/terminos-y-condiciones) (terms of 2019-02-18): "Ninguna parte del Contenido … podrá ser modificada, copiada, distribuida, reproducida, descargada, extraída, mostrada" without minube's prior written consent; silent on robots, mining and AI | refused | terms bar extracting the content save with the publisher's written leave, and `robots.txt` names no Anthropic agent, so there is no leave (read as Routard's clause is); three `/tips/actualidad/` articles on Margarita, fetched before the clause was weighed so, are not counted | 2026-12-17 |
| `www.minute.bf` | Minute.bf, a news site of Burkina Faso | open | [silent on automated reading](https://www.minute.bf/conditions-generales-dutilisation/) | allowed | one article read | 2026-12-22 |
| `mippci.gob.ve` | Venezuela's ministry of communication | service paths closed | a copyright line | allowed | nothing refuses | 2026-12-24 |
| `www.miradortorrelatino.com` | Mirador Torre Latino | some paths closed; `*` open; `Content-Signal: search=yes, ai-input=yes, ai-train=yes` | only a privacy notice | allowed | closed paths not read | 2026-12-23 |
| `mirex.gob.do` | Dominican ministry of foreign affairs | open | [terms](https://mirex.gob.do/terminos-de-uso), silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.mirrormedia.mg` | Mirror Media, Taiwan | open but for an API address | not read | allowed | nothing refuses; facts only; page.py's flag is of a shop's address on the front page | 2027-01-02 |
| `mirrorspectator.com` | The Armenian Mirror-Spectator | some paths closed | disclaimer and privacy page: silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.mirvac.com` | Mirvac | some paths closed | bar automated reading | refused | the terms | 2026-12-22 |
| `www.misericordia.eu` | Divine Mercy Sanctuary, Łagiewniki | nothing closed | [privacy page](https://www.misericordia.eu/pl/polityka-prywatnosci-i-pliki-cookies/), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `www.mit.krakow.pl` | Museum of Engineering and Technology | only `/wp-admin/` closed | [rules](https://www.mit.krakow.pl/regulaminy/) and [privacy page](https://www.mit.krakow.pl/polityka-prywatnosci/), silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.mitaddelmundo.com` | unknown, being read | open | none linked | allowed | the address is no longer the monument's: in January 2027 it shows a guide to sports on television, and nothing of it is used | 2027-01-02 |
| `mitaddelmundo.gob.ec` | Ciudad Mitad del Mundo, Prefectura de Pichincha | open | no terms page linked (a data protection policy only) | allowed | — | 2027-01-02 |
| `mitur.gob.do` | Dominican ministry of tourism | `/sistema/` closed | none found | allowed | facts only | 2026-12-24 |
| `www.miyako-odori.jp` | Gion Kōbu Kaburenjo | open (Cloudflare's content-signal comments, no `Content-Signal` line set) | not read | allowed | the theatre page tried answered 404; nothing read | 2026-12-21 |
| `miyako-odori.jp` | Gion Kōbu Kaburenjo | open (Cloudflare's content-signal comments only, no rule) | not read | allowed | the bare host, apart from `www.miyako-odori.jp`; the programme page `/miyako/` read | 2026-12-21 |
| `www.mj1787.com` | Bangka Qingshui Temple, Taipei (own site) | none (404) | none stated: the home page, read once for a link to terms, has none | allowed | facts only | 2027-01-02 |
| `mjanpawel2.pl` | Museum of John Paul II, Kraków | `/wp-admin/` and the shop's upload folders closed | rules and data page read: nothing on automated reading | allowed | facts only | 2026-12-24 |
| `www.mk.ru` | Moskovsky Komsomolets | `*` open for articles | not read | not read | terms still owed; no page read | 2026-12-23 |
| `www.mle.pl` | Mleczarnia café | nothing closed | none linked from the home page; guessed addresses answer 404 | allowed | facts only | 2026-12-24 |
| `www.mlit.go.jp` | Ministry of Land, Infrastructure, Transport and Tourism (Japan Tourism Agency multilingual text database) | none (404) | [allow reuse with credit](https://www.mlit.go.jp/tagengo-db/en/attention.html): "commercial use is also permitted"; silent on robots and AI | allowed | — | 2026-10-26 |
| `www.mmca.go.kr` | National Museum of Modern and Contemporary Art, Korea | four paths closed (`/about/vision.do`, `/html/Temporary/`, two lists) | [membership terms](https://www.mmca.go.kr/civil/memberAgreement.do) and [copyright policy, KOGL](https://www.mmca.go.kr/civil/copyright.do); silent on automated reading | allowed | — | 2026-12-24 |
| `mmoma.ru` | Moscow Museum of Modern Art | some paths closed, `Crawl-delay: 3` | copying needs written leave | allowed | facts only; three seconds between pages | 2026-12-23 |
| `mna.inah.gob.mx` | Museo Nacional de Antropología | answers 468 | not read | refused | | 2026-12-23 |
| `mnazulejo.gov.pt` | National Tile Museum | none (404) | none read | refused | its home was opened once for a link to terms; its address only | 2026-12-24 |
| `www.mncoches.gov.pt` | National Coach Museum | none (404) | none found | allowed | no fact taken; its address only | 2026-12-24 |
| `mng.mincultura.gov.co` | Ministerio de Cultura de Colombia | a challenge (Cloudflare 403) | not read | refused | no page reaches the fetch tool (a challenge) | 2026-12-13 |
| `mnk.pl` | National Museum in Kraków | only `/wp-admin/` closed | [visiting rules](https://mnk.pl/informacje-praktyczne/regulamin/) and [privacy page](https://mnk.pl/polityka-prywatnosci/), silent on automated reading; all rights reserved | allowed | facts only | 2026-12-24 |
| `mnp.am` | Ministry of Nature Protection, by its name | the name has no address, with `www.` as without | not read | refused | no site at this address; `env.am`, the other name asked for, fails its certificate | 2026-12-24 |
| `www.moc.gov.tw` | Ministry of Culture, Taiwan | none (404) | answers 403 | refused | the site turns programs away | 2027-01-02 |
| `www.mocabangkok.com` | MOCA Bangkok | `/wp-admin/` closed | none at the usual addresses, none linked | allowed | open `robots.txt`; facts only | 2026-12-24 |
| `mocak.pl` | MOCAK Museum of Contemporary Art | nothing closed | [reading-room rules](https://mocak.pl/regulamin) and [privacy page](https://mocak.pl/polityka-prywatnosci), silent on automated reading; all rights reserved | allowed | facts only | 2026-12-24 |
| `mocambiqueeporai.blogspot.com` | a travel blog | `/search` closed | none | allowed | closed paths not read | 2026-12-24 |
| `www.mocataipei.org.tw` | Museum of Contemporary Art Taipei | open | none linked on the home page | allowed | nothing refuses; facts only | 2027-01-02 |
| `www.mochileandoporelmundo.com` | Mochileando por el Mundo | some paths closed | [aviso legal](https://www.mochileandoporelmundo.com/aviso-legal/): no clause found | allowed | closed paths not read | 2026-12-16 |
| `www.modernghana.com` | Modern Ghana | open | its terms page read to the end: silent on automated reading | allowed | `b1` left it unread | 2026-12-23 |
| `moederkerk.co.za` | Dutch Reformed congregation of Stellenbosch | open | none linked | allowed | robots.txt | 2026-12-23 |
| `www.mof.or.th` | Marketing Organization for Farmers | empty | none linked | allowed | facts only | 2026-12-24 |
| `www.mogila.cystersi.pl` | Cistercian Abbey, Mogiła | Joomla system paths and `/images/` closed | [privacy page](https://www.mogila.cystersi.pl/index.php?option=com_content&view=article&id=831&Itemid=99), silent on automated reading; no terms of use found | allowed | closed paths not read | 2026-12-24 |
| `www.momak.go.jp` | The National Museum of Modern Art, Kyoto | none (redirects to the home page) | [bar copying](https://www.momak.go.jp/Japanese/sitepolicy.html): "無断で複製・転用することはできません"; silent on robots, mining and AI | allowed | a bar on copying is no bar on reading; only the home and policy pages read | 2026-12-21 |
| `monastery.ru` | Sretensky Monastery | some paths closed | none that bars reading | allowed | — | 2026-12-23 |
| `www.moneycontrol.com` | Moneycontrol, news | answers 403 | not read | refused | the site turns robots away | 2026-12-23 |
| `mongabay.co.id` | Mongabay Indonesia | an empty file, so nothing is closed | none linked | allowed | an empty robots.txt closes nothing, and the site states no terms of use | 2026-12-22 |
| `www.monino.ru` | not known | not reached | not read | refused | the certificate does not match the name; not worked around | 2026-12-23 |
| `www.monitor.co.ug` | Daily Monitor and The Citizen's pages on it (Nation Media Group) | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | not read: closed by `robots.txt` | allowed | a refusal of training refuses no reading; facts only | 2027-01-02 |
| `monkeyforestubud.com` | Monkey Forest Ubud | open | [bar copying](https://monkeyforestubud.com/term-conditions/) but for personal, non-commercial use; silent on robots, mining and AI | allowed | a bar on copying is no bar on reading; facts, not text | 2026-12-22 |
| `www.monkeyisland.com.cn` | Nanwan Monkey Island | answers every address with a page of its name only | not read | not read | https has another host's certificate; over http a page of four characters, nothing to read | 2027-01-02 |
| `www.monkeypark.jp` | Arashiyama Monkey Park Iwatayama | none (an HTML page answers) | not read | allowed | no robots.txt; the park's own page, read once over http | 2026-12-21 |
| `www.mont-nomsod.com` | Mont Nomsod | the certificate does not match the name | not read | refused | not worked around | 2026-12-24 |
| `monumentaustralia.org.au` | Monument Australia | not reached | not read | refused | no answer | 2026-12-22 |
| `monumentenregister.cultureelerfgoed.nl` | Rijksdienst voor het Cultureel Erfgoed | `anthropic-ai`, `ClaudeBot` under `Disallow: /`; `*` open | no terms page linked from the register | allowed | a refusal of training refuses no reading (#2012) | 2026-10-25 |
| `monumentos.cultura.gob.ar` | Secretaría de Cultura de la Nación (Argentina) | open to `*`, with `Content-Signal: search=yes, ai-train=no`; a `ClaudeBot` group under `Disallow: /`, a refusal of training | not read | refused | the pages answer 403 | 2026-12-13 |
| `www.monumentos.gob.cl` | Consejo de Monumentos Nacionales de Chile | some paths closed (Drupal's default) | links to the terms of `www.patrimoniocultural.gob.cl` | allowed | closed paths not read | 2026-12-13 |
| `www.monumentos.gov.pt` | SIPA, monuments register | no answer | not read | refused | it did not answer | 2026-12-24 |
| `monuraf.net` | none: a lapsed domain | some paths closed | not read | refused | the domain now holds a gambling site | 2026-12-24 |
| `www.moon.com` | not Moon Travel Guides: moon.com is a betting-markets site ("Moon.com: Betting Markets") | open | no terms page linked | allowed | — | 2026-10-02 |
| `www.moontravelguides.com` | Hachette Book Group, Inc. (Moon Travel Guides) | open | [bar automated access](https://www.hachettebookgroup.com/terms-and-policies/terms-of-use/) | refused | terms bar robots, automated access or mining, with no leave for an AI agent | 2026-10-02 |
| `mooreparkgolf.com.au` | Moore Park Golf | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `www.morningcalm.co.kr` | Garden of Morning Calm | none | privacy only | allowed | - | 2026-12-24 |
| `www.morrisandjames.co.nz` | former staff of Morris & James | open, welcomes AI reading | personal use, no commercial copying; silent on programs | allowed | facts only, no text copied | 2026-12-24 |
| `www.mos.ru` | Government of Moscow (mos.ru) | `anthropic-ai` under `Disallow: /`; `*` open | no terms page linked from the home page | allowed | a refusal of training refuses no reading (#2012) | 2026-10-25 |
| `www.mosconsv.ru` | Moscow Conservatory | `/english`, `/sveden` and other paths closed | none linked | allowed | closed paths not read | 2026-12-23 |
| `moscow-leningradskaya.ru` | Hotel Leningradskaya, Moscow | some page builder paths closed | a privacy policy only | allowed | closed paths not read | 2026-12-23 |
| `moscowcinema.com` | Moscow Cinema, Yerevan | redirects to `kinomoscow.am` | not read | refused | moved; the new address is not judged | 2026-12-24 |
| `moscowseasons.com` | Moscow Seasons, city festivals | `Disallow: /` | not read | refused | robots.txt | 2026-12-23 |
| `moscowzoo.ru` | Moscow Zoo | not reached | not read | refused | unreachable: its certificate cannot be verified | 2026-12-23 |
| `mosgorpark.ru` | not known | not reached | not read | refused | the certificate does not match the name; not worked around | 2026-12-23 |
| `mosgorsad.ru` | Hermitage Garden | no answer | not read | refused | unreachable: timed out | 2026-12-23 |
| `moskultura.ru` | Moscow culture guide | open | [terms of use](https://moskultura.ru/terms-of-use) read, no bar on automated reading | allowed | nothing taken from it | 2026-12-23 |
| `moskvarium.ru` | Moskvarium | not judged | 4.4.1 bars automatic devices and programs | refused | the terms | 2026-12-23 |
| `moskvichmag.ru` | Moskvich Mag | some paths closed | silent on programs | allowed | read, not cited | 2026-12-23 |
| `mosman.nsw.gov.au` | Mosman Council | some paths closed | no terms found, a privacy page only | allowed | closed paths not read | 2026-12-22 |
| `mosmetro.ru` | Moscow city bodies | no answer | not read | refused | unreachable: timed out or refused the connection | 2026-12-23 |
| `mosmuseum-transport.ru` | Moscow city bodies | no answer | not read | refused | unreachable: timed out or refused the connection | 2026-12-23 |
| `mosmuseum.ru` | Museum of Moscow | some paths closed | `/polzovatelskoe-soglashenie/`, silent on programs | allowed | closed paths not read | 2026-12-23 |
| `mosqpedia.org` | Abdullatif Al Fozan Award for Mosque Architecture | open; bots that gather training data refused | named in the footer, with no address | allowed | facts only | 2026-12-24 |
| `www.mosqueedeladivinite.org` | Mosquée de la Divinité | some paths closed | none found | allowed | nothing refuses | 2026-12-24 |
| `mossuriloficial.com` | a guide to Mossuril for visitors | open | none found at the usual addresses | allowed | facts only | 2026-12-24 |
| `mosteiroalcobaca.gov.pt` | Monastery of Alcobaça | none | the privacy policy of Museus e Monumentos only | allowed | read as facts | 2026-12-24 |
| `mosteirodesaovicentedefora.com` | Monastery of São Vicente de Fora | one WordPress path closed | none linked | allowed | closed path not read | 2026-12-24 |
| `mosteirojeronimos.torrebelem.gov.pt` | Jerónimos Monastery and Belém Tower (Museus e Monumentos de Portugal) | `/api/` closed | none found | allowed | — | 2026-12-24 |
| `www.mosturflot.ru` | Mosturflot, river cruises | `/en/`, `/about/` and every `?` closed | not read | not read | terms still owed; no page read | 2026-12-23 |
| `www.mota-engil.com` | Mota-Engil, the builder | service paths closed | none at the usual address | allowed | nothing refuses; facts only | 2026-12-24 |
| `www.motat.nz` | Museum of Transport and Technology | open | silent on robots | allowed | nothing refuses | 2026-12-23 |
| `www.motcmpb.gov.tw` | Maritime and Port Bureau, Taiwan, keeper of the lighthouses | no answer within 25 s, twice (2 January 2027) | not read | refused | unreachable | 2027-01-02 |
| `mothercityskydiving.co.za` | Mother City Skydiving | open | none found | allowed | robots.txt | 2026-12-23 |
| `motimahal.in` | Moti Mahal Delux, the chain's own site | open | silent | allowed | nothing bars reading; facts only; its history of the dishes is one side of a lawsuit | 2026-12-23 |
| `moto-made-in-zanzibar.pages.dev` | Moto, a craft cooperative | the name does not resolve | not read | refused | no answer | 2027-01-02 |
| `motozanzibar.wordpress.com` | the women's cooperative Moto at Pete | WordPress's default, service paths closed | none of its own | allowed | closed paths not read | 2027-01-02 |
| `motuihe.org.nz` | Motuihe Trust | `*` open, `ai-train=no`; training agents under `Disallow: /` | none linked | allowed | judged on robots.txt | 2026-12-23 |
| `www.motutapu.org.nz` | Motutapu Restoration Trust | empty file (fetched twice) | none linked | allowed | home page only, not cited | 2026-12-23 |
| `mountainfyi.com` | MountainFYI | open | none found | allowed | — | 2026-12-23 |
| `www.mountainpassessouthafrica.co.za` | Mountain Passes South Africa | signals as cabriere.co.za | a disclaimer only | not used | the articles are behind a subscription | 2026-12-23 |
| `mountstbenedictabbey.org` | Mount Saint Benedict Abbey | open (names no closed path) | none found (404) | allowed | nothing bars reading; facts only | 2027-01-02 |
| `mowt.gov.tt` | Ministry of Works and Transport | none (404) | none found (404) | allowed | facts only | 2027-01-02 |
| `www.mozambiquehighcommission.org.uk` | High Commission of the Republic of Mozambique in London | none (404, to an ordinary client and to the fetch tool) | no terms page linked (a privacy policy and a site map only) | allowed | — | 2026-12-18 |
| `www.mozambiquetravel.com` | Mozambique Travel, a travel agent | `Content-Signal: search=yes, ai-input=yes, ai-train=yes` | none found | allowed | its `robots.txt` opens it to readers of every kind | 2026-12-24 |
| `mozindico.blogspot.com` | a blog on Mozambique | `/search` closed | none | allowed | closed paths not read | 2026-12-24 |
| `www.mrm.mx` | Monumento a la Revolución (operator OEEM) | closes `*?lightbox=` | none found | allowed | closed addresses not read | 2026-12-23 |
| `msdm.ru` | Danilov Monastery | some paths closed | none linked | allowed | — | 2026-12-23 |
| `msip.krakow.pl` | City of Kraków, spatial information system | only `AhrefsBot` closed | [terms](https://msip.krakow.pl/?dok_id=228972): WMS and WFS open to all, free; source named; no paid redistribution; continuous use in another system for passing on needs written consent | allowed | to read and check; outlines not passed on without consent | 2026-12-24 |
| `msip3.um.krakow.pl` | City of Kraków, map server (`msip.um.krakow.pl` too) | none (404) | none of its own; [those of MSIP](https://msip.krakow.pl/?dok_id=228972) | allowed | as `msip.krakow.pl`; its WFS gives buildings | 2026-12-24 |
| `msk.guide` | Moscow guide | open | bar copying or saving a page without permission | refused | the terms | 2026-12-23 |
| `msk.sanduny.ru` | Sanduny baths, Moscow | a few pages closed | a privacy policy only | allowed | `sanduny.ru` leads to it | 2026-12-23 |
| `msk1.ru` | МСК1.РУ, a news site | search, profiles and some queries closed | [bar any use of materials without written permission](https://msk1.ru/usloviya-ispolzovaniya-veb-portala-i-politiku-konfidencialnosti-personalnyh-dannyh/); silent on automated reading | allowed | a bar on copying; closed paths not read | 2026-12-23 |
| `msu.ru` | Moscow State University | some paths closed | none linked | allowed | closed paths not read | 2026-12-23 |
| `www.mt.co.kr` | Money Today | open to us | terms bar automated reading | refused | no page read | 2026-12-24 |
| `mtca.gov.tt` | a ministry of Trinidad and Tobago (the name is the old one of tourism and culture; its links are now of transport, and its pages on the museum, the NAPA and events answer 404) | `*` open; `ClaudeBot`, `anthropic-ai` and `Claude-Web` closed; Content-Signal search=yes, ai-train=no, use=reference | none found (404) | allowed | a refusal of training refuses no reading; facts only | 2027-01-02 |
| `mtmuseum.com` | Moscow city bodies | no answer | not read | refused | unreachable: timed out or refused the connection | 2026-12-23 |
| `muac.unam.mx` | MUAC (UNAM) | open | none found | allowed | | 2026-12-23 |
| `www.muangboranmuseum.com` | Muang Boran (the Ancient City) | `/wp-admin/` and shop paths closed | [rules for visitors](https://www.muangboranmuseum.com/terms-of-service), silent on programs | allowed | facts only | 2026-12-24 |
| `www.muansinghp.com` | Mueang Sing Historical Park | the name does not resolve | not read | not read | no site | 2026-12-24 |
| `muar.ru` | Shchusev Museum of Architecture | `Crawl-delay: 3` | silent on programs | allowed | three seconds between pages | 2026-12-23 |
| `www.mucho.org.mx` | MUCHO Mundo Chocolate | closes /ajax/ and /apps/ | none found | allowed | | 2026-12-23 |
| `www.muchogroup.com.au` | Mucho Group | some paths closed | [bar any robot, spider or automatic device](https://www.muchogroup.com.au/privacy-terms) | refused | its terms; pages were read before them, nothing is cited | 2026-12-22 |
| `mudbrick.co.nz` | Mudbrick Vineyard | shop paths closed | silent on automated reading | allowed | closed paths not read | 2026-12-23 |
| `www.mude.pt` | MUDE | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference` | on lisboa.pt, which answers 403 | refused | its terms cannot be read | 2026-12-24 |
| `mueggelturm.berlin` | Müggelturm Berlin | not reached: the certificate is another site's | not reached | not read | no answer our client accepts | 2026-12-22 |
| `www.mufem.org` | Musée de la Femme Henriette-Bathily | some paths closed | not read | refused | answers 502 | 2026-12-24 |
| `www.multiplex.global` | Multiplex | open | none on reading | allowed | nothing bars a reader | 2026-12-22 |
| `www.mun-setubal.pt` | Municipality of Setúbal | open | copyright kept, silent on reading | allowed | facts only | 2026-12-24 |
| `muna.culturaypatrimonio.gob.ec` | Museo Nacional del Ecuador | the same Cloudflare file | not read | refused | the home page answers 403 | 2027-01-02 |
| `munal.mx` | Museo Nacional de Arte (INBAL) | none (404) | none found | allowed | | 2026-12-23 |
| `munchies.vice.com` | Vice | no such host | not read | refused | no answer | 2026-12-23 |
| `mundoejecutivocdmx.com` | Mundo Ejecutivo CDMX | open | silent on automated reading | allowed | facts only | 2026-12-23 |
| `www.muriwaibeachhorsetreks.co.nz` | Muriwai Beach Horse Treks | some paths closed | booking terms, silent on automated reading | allowed | closed paths not read | 2026-12-23 |
| `www.muriwaisurfschool.co.nz` | Muriwai Surf School | open; `Content-Signal: search=yes, ai-input=yes, ai-train=yes` | no terms page found | allowed | the signal allows it | 2026-12-23 |
| `mus.am` | the ticket office of Armenia's museums, by its name | open | privacy page: silent on automated reading | allowed | facts only | 2026-12-24 |
| `musee-delamer.sn` | Musée de la Mer, IFAN | Drupal's standard file | [silent](https://musee-delamer.sn/mentions-legales) | allowed | nothing refuses | 2026-12-24 |
| `musee-historiquedusenegal.sn` | Musée historique du Sénégal, IFAN | Drupal's standard file | [silent](https://musee-historiquedusenegal.sn/mentions-legales) | allowed | nothing refuses | 2026-12-24 |
| `musee-monod.sn` | Musée Théodore Monod, IFAN | Drupal's standard file | [silent](https://musee-monod.sn/mentions-legales) | allowed | nothing refuses | 2026-12-24 |
| `www.museivaticani.va` | Governorate of Vatican City State, Directorate of the Museums and Cultural Heritage | open (`Allow: *`); `Crawl-delay: 2` | [bar copying](https://www.museivaticani.va/content/museivaticani/en/copyright.html): "it is forbidden to reproduce and distribute, even in part, in any form and by any means … the photographs, images, texts" | allowed | crawl delay of 2 s kept; a bar on copying is no bar on reading | 2026-10-25 |
| `www.musement.com` | Musement | answers 503 | not read | refused | its robots file could not be read | 2026-12-24 |
| `museoalbertomenacaamano.wordpress.com` | Museo Alberto Mena Caamaño, Quito | WordPress.com's default, service paths closed | none of its own | allowed | closed paths not read | 2027-01-02 |
| `museoanahuacalli.org.mx` | Museo Anahuacalli | closes /wp-admin/ | only a privacy notice | allowed | closed path not read | 2026-12-23 |
| `museocasadeleontrotsky.blogspot.com` (also `.blogspot.mx`) | Museo Casa de León Trotsky | closes /search and /share-widget | CC BY-NC-ND 2.5 MX | allowed | facts only | 2026-12-23 |
| `museocasakahlo.org` | Museo Casa Kahlo | closes /wp-admin/ | on tickets, silent on automated reading | allowed | closed path not read | 2026-12-23 |
| `museodecera.com.mx` | Museo de Cera | closes admin and cart | personal, non-commercial use; no copying without written leave | not used | home page and terms read, no fact taken; its address stands as `website` | 2026-12-23 |
| `museodoloresolmedo.org.mx` | Museo Dolores Olmedo | some paths closed (/wp-admin/, logs, add-to-cart) | [bar reproducing or extracting its contents](https://museodoloresolmedo.org.mx/terminos-y-condiciones/); silent on robots | allowed | facts only, no text or picture copied; closed paths not read | 2026-12-23 |
| `www.museofridakahlo.org.mx` | Museo Frida Kahlo | open to `*`, closed to ClaudeBot as a training crawler; `Content-Signal: search=yes, ai-train=no, use=reference` | only a privacy notice | allowed | read for facts, named as the source | 2026-12-23 |
| `museogarcilaso.culturacusco.gob.pe` | Ministerio de Cultura del Perú (Museo Histórico Regional de Cusco) | none (404) | no terms page linked | allowed | — | 2026-12-21 |
| `museoinka.unsaac.edu.pe` | Universidad Nacional de San Antonio Abad del Cusco (Museo Inka) | none (404) | no terms page linked | allowed | — | 2026-12-21 |
| `museoinkariy.com` | Museo Inkariy | some paths closed | no terms page linked | allowed | only `/wp-admin/` is closed | 2026-12-21 |
| `www.museointinan.com.ec` | Museo de Sitio Intiñán, San Antonio de Pichincha | the name does not resolve | not read | refused | its robots file cannot be reached | 2027-01-02 |
| `www.museomachupicchu.com` | Museo Machu Picchu, Casa Concha | some paths closed; `Content-Signal: search=yes, ai-input=yes, ai-train=yes` | no terms page linked | allowed | closed paths not read | 2026-12-21 |
| `www.museonoelkempff.org` | Museo de Historia Natural Noel Kempff Mercado | none (404) | a copyright line | allowed | nothing refuses | 2026-12-24 |
| `museos.cultura.pe` | Ministerio de Cultura del Perú (Dirección General de Museos) | some paths closed | no terms page linked | allowed | the museum pages and the published PDF guide are open; closed paths not read | 2026-12-21 |
| `www.museosoumaya.org` | Fundación Carlos Slim | empty | the legal notice is on privacy only | allowed | | 2026-12-23 |
| `museosquito.gob.ec` | Fundación Museos de la Ciudad, Quito, the earlier address | some paths closed (`/wp-admin/`) | a data protection policy only | allowed | closed paths not read | 2027-01-02 |
| `www.museotamayo.org` | Museo Tamayo | empty | none found | allowed | | 2026-12-23 |
| `www.museuarqueologicodocarmo.pt` | Associação dos Arqueólogos Portugueses | none (404) | [privacy policy](https://www.museuarqueologicodocarmo.pt/privacidade.html) only | allowed | — | 2026-12-24 |
| `museuartecontemporanea.gov.pt` | MNAC (Museus e Monumentos de Portugal) | WordPress admin closed | privacy policy only | allowed | closed paths not read | 2026-12-24 |
| `www.museudamarioneta.pt` | Museu da Marioneta (EGEAC) | `/wp-admin/` and query paths closed | [privacy policy](https://www.museudamarioneta.pt/politica-privacidade/) only | allowed | closed paths not read | 2026-12-24 |
| `www.museudearteantiga.pt` | National Museum of Ancient Art | certificate fails | not read | refused | not worked around | 2026-12-24 |
| `museudelisboa.pt` | Museu de Lisboa (EGEAC) | open | none found | allowed | pages drawn by a script, little text | 2026-12-24 |
| `www.museudofado.pt` | Museu do Fado (EGEAC) | open | [silent on reading](https://www.museudofado.pt/termos-e-condicoes) | allowed | — | 2026-12-24 |
| `www.museudoscoches.gov.pt` | Portugal's heritage directorate, pages held under the Coach Museum's address | sends every address on to `www.mncoches.gov.pt` | not read | refused | the pages are no longer there | 2026-12-24 |
| `www.museudoscoches.pt` | a former address of the Coach Museum | certificate fails | not read | refused | not worked around | 2026-12-24 |
| `www.museum-pasifika.com` (and `museum-pasifika.com`) | Museum Pasifika | open; `Content-Signal: search=yes, ai-input=yes, ai-train=yes` | [bar copying](https://www.museum-pasifika.com/terms-conditions) without permission; silent on robots, mining and AI | allowed | a bar on copying is no bar on reading; facts, not text | 2026-12-22 |
| `www.museum-karlshorst.de` | Museum Berlin-Karlshorst | open to `*` | [silent on automated reading](https://www.museum-karlshorst.de/impressum/) | allowed | nothing bars reading | 2026-12-22 |
| `museum-tropinina.ru` | Tropinin Museum | answers 403 | not read | refused | — | 2026-12-23 |
| `museum-tula.ru` | Tula museum union | the same script | not reachable | refused | the same | 2026-12-23 |
| `museum.co.za` | Huguenot Memorial Museum | open | none linked | allowed | robots.txt | 2026-12-23 |
| `www.museum.go.kr` | National Museum of Korea | some paths closed (`/search/`) | not read | allowed | judged on `robots.txt` alone; read, nothing counted | 2026-10-25 |
| `museum.gwu.edu` | The George Washington University Museum | answers, its pages do not (403) | not read | refused | the site refuses programs | 2027-01-02 |
| `www.museum.ie` | National Museum of Ireland | open to `*` (only `facebookexternalhit` closed) | not read | allowed | judged on `robots.txt` alone; read, nothing counted | 2026-10-25 |
| `museum.imli.ru` | Gorky House-Museum, of the Gorky Institute | system paths closed | none linked | allowed | the price list is a picture | 2026-12-23 |
| `museum.nintendo.com` | Nintendo Co., Ltd. (Nintendo Museum) | open; `Claude-Web` and `Claudebot` under `Disallow: /`, a refusal of training | only the ticket terms are linked (`museum-tickets.nintendo.com`), not read | allowed | the refusal names no agent that reads; the page is drawn by script and was read through the fetch tool | 2026-12-21 |
| `www.museum.org.tw` | Shung Ye Museum of Formosan Aborigines | some paths closed | none found at the usual addresses | allowed | nothing refuses | 2027-01-02 |
| `museum.ryukoku.ac.jp` | Ryukoku University (Ryukoku Museum) | none (404) | no terms page linked from the home page (the university's privacy policy only) | allowed | only the home page read | 2026-12-21 |
| `museum.sac.or.th` | the same Centre | open | pages answer 403 | refused | the site refuses programs | 2026-12-24 |
| `museum.seoul.go.kr` | Seoul Museum of History | closed but for `/www/`, `/eng/`, `/scwm/` and seven more | none linked on the English home page, © | allowed | only the folders its robots file opens | 2026-12-24 |
| `www.museumfuernaturkunde.berlin` | Museum für Naturkunde | `/*?` closed, `Crawl-delay: 30` | [silent on automated reading](https://www.museumfuernaturkunde.berlin/en/legal-notice/); copies "exclusively for private, non-commercial use" | allowed | one page in 30 seconds, no address with a query | 2026-12-22 |
| `www.museumoffire.net` | Museum of Fire, Penrith | open, `Crawl-delay: 10` | [of visits and sales only](https://www.museumoffire.net/visitorandshoppolicy) | allowed | one page in 10 seconds | 2026-12-22 |
| `www.museumpurilukisan.com` | Museum Puri Lukisan | unreachable (a certificate of another host) | not read | refused | `robots.txt` cannot be reached | 2026-12-22 |
| `www.museumrudana.com` | Museum Rudana | unreachable (the connection is reset) | not read | refused | `robots.txt` cannot be reached | 2026-12-22 |
| `museums.or.ke` | National Museums of Kenya | open | not read | allowed | judged on `robots.txt` | 2026-12-13 |
| `www.museumsiam.org` | Museum Siam | some folders closed, open to `*` | the pages are empty | refused | every page answers a program with a block of Incapsula; not worked around | 2026-12-24 |
| `museumsofindia.gov.in` | Museums of India, Ministry of Culture | closes everything | not read | refused | robots.txt | 2026-12-23 |
| `www.museumthailand.com` | Museum Siam | no answer | not read | not read | timed out | 2026-12-24 |
| `www.museus.ulisboa.pt` | Museus da Universidade de Lisboa | Drupal's default | none found | allowed | closed paths not read | 2026-12-24 |
| `museusaoroque.scml.pt` | Santa Casa da Misericórdia de Lisboa | open | a cookies page only | allowed | — | 2026-12-24 |
| `www.museusemonumentos.pt` | Museus e Monumentos de Portugal | open | [privacy policy](https://www.museusemonumentos.pt/pt/pagina/politica-de-privacidade); CC BY-NC | allowed | facts only | 2026-12-24 |
| `musicfeeds.com.au` | Music Feeds | some paths closed | [limit the rate of requests](https://musicfeeds.com.au/tos/): no automated system that "sends more request messages to the Company servers than a human can" send | allowed | a few pages, one at a time; closed paths not read | 2026-12-22 |
| `musicinafrica.net` | Music In Africa Foundation | `/wp-admin/` closed | [silent on automated reading](https://musicinafrica.net/fr/legal_page/terms-use/) | allowed | one page read, on the music museum of Bobo-Dioulasso | 2026-12-22 |
| `mustaphasplace.com` | Mustapha's Place, a hotel at Bwejuu | open, `Crawl-delay: 20` | none found at the usual addresses | allowed | twenty seconds between pages; facts only | 2027-01-02 |
| `www.mutianyugreatwall.com` | Mutianyu Great Wall Tourism Service Co. | none (404) | none found | allowed | facts only | 2026-12-24 |
| `muummaam.com.au` | Muum Maam | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `muze.gen.tr` | a private guide to museums, not the ministry | open | none linked, only a privacy page | allowed | nothing bars reading | 2026-12-22 |
| `muze.gov.tr` | Ministry of Culture and Tourism | open | none linked, only a cookie page | allowed | nothing bars reading | 2026-12-22 |
| `muze.tcdd.gov.tr` | Turkish State Railways, museums | unreachable (no answer) | not read | refused | unreachable; to be read again | 2026-12-22 |
| `www.muze500.com` | the Quincentennial Foundation Museum of Turkish Jews | none (the address answers with a page) | none linked | allowed | no rules, nothing bars reading | 2026-12-22 |
| `muzeum-ak.pl` | Home Army Museum | no rules in the file | [legal page](https://muzeum-ak.pl/informacje-prawne/) and [privacy page](https://muzeum-ak.pl/polityka-prywatnosci/), silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.muzeum.niepolomice.pl` | Niepołomice Museum | Joomla system paths closed | [privacy page](https://www.muzeum.niepolomice.pl/polityka-prywatnosci), silent on automated reading; no terms of use found | allowed | closed paths not read | 2026-12-24 |
| `muzeum.wieliczka.pl` | Cracow Saltworks Museum, Wieliczka | none (404) | [data protection page](https://muzeum.wieliczka.pl/ochrona-danych-osobowych), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `muzeumcystersow.pl` | Museum of Cistercian Spirituality and Culture, Mogiła | nothing closed (`Disallow:` empty) | none found: `/regulamin/` and `/polityka-prywatnosci/` answer 404 | allowed | facts only | 2026-12-24 |
| `muzeumdominikanow.pl` | Fundacja Muzeum Dominikanów w Krakowie | open (`Disallow:` empty) | visiting rules and privacy policy (both PDF) read to the end: silent on automated reading; the site has no terms of use | allowed | facts only | 2026-12-24 |
| `muzeumkrakowa.pl` | Museum of Kraków | nothing closed | [privacy page](https://muzeumkrakowa.pl/polityka-prywatnosci), silent on automated reading; no terms of use found | allowed | facts only; the Rynek Underground is read here | 2026-12-24 |
| `muzeumlotnictwa.pl` | Polish Aviation Museum | only `/wp-admin/` closed | [statute and rules](https://muzeumlotnictwa.pl/statut-regulaminy/) and [privacy page](https://muzeumlotnictwa.pl/polityka-prywatnosci/), silent on automated reading; all rights reserved | allowed | facts only | 2026-12-24 |
| `muzik.iksv.org` | İKSV | open | none linked | allowed | nothing bars reading | 2026-12-23 |
| `www.mvrdv.com` | MVRDV | open | none that could be read without scripts | allowed | nothing readable | 2026-12-24 |
| `mwanizanzibar.com` | Mwani Zanzibar, maker of seaweed goods at Paje (Shopify) | cart, account and admin paths closed; its comments ask assistants to have their user install a shopping skill of `shop.com`, which is not followed | [silent on automated reading](https://mwanizanzibar.com/policies/terms-of-service) | allowed | closed paths not read; facts only, one page | 2027-01-02 |
| `mwg.aaa.com` | AAA Mountain West Group (Via) | unreachable (a challenge page) | not read | refused | answers a challenge page to `robots.txt`; nothing of it read | 2026-10-24 |
| `www.my-gambia.com` | My Gambia (travel magazine) | open (closes only `/wp-admin/`) | no terms page (the "Terms & conditions" link opens the privacy policy) | allowed | — | 2026-10-26 |
| `myarmenia.si.edu` | Smithsonian Institution, My Armenia | not read: the certificate has expired | not read | refused | a certificate that fails is not worked around | 2026-12-24 |
| `myartguides.com` | My Art Guides | open | only a privacy policy found | allowed | no page of its content read | 2026-12-24 |
| `mybalitrips.com` | PT Bali Indah Aktivitas (My Bali Trips) | some paths closed (`/ui/`, `/home/`, search) | [not read](https://mybalitrips.com/en/terms-and-conditions/) | allowed | judged on `robots.txt`; a tour seller's blog, read, nothing counted | 2026-11-03 |
| `www.myguidebali.com` | MyGuide Bali | answers 403 | not read | refused | `robots.txt` answers 403 to an ordinary client; no page read | 2026-11-03 |
| `myguideecuador.com` | My Guide Ecuador | answers 403 | not read | refused | 403 | 2027-01-02 |
| `www.myjoyonline.com` | MyJoyOnline | `ClaudeBot`, `GPTBot` and others under `Disallow: /`; `*` some paths closed | no terms page linked | allowed | a refusal of training refuses no reading | 2026-12-23 |
| `mymodernmet.com` | My Modern Met | open (`Crawl-delay: 5`, `/search/` closed) | [bar use for AI](https://mymodernmet.com/terms-conditions/): does "not consent to the content on this website being used or downloaded by any third parties for the purposes of developing, training or operating artificial intelligence or other machine learning systems" | refused | terms bar use by or for AI (judged by the parent; recorded here) | 2026-10-24 |
| `www.myriad.pt` | Hotel Myriad | no answer | not read | refused | it did not answer | 2026-12-24 |
| `www.myt.org.mx` | Museo Memoria y Tolerancia | open | none found | allowed | | 2026-12-23 |
| `myyerevan.am` | My Yerevan, by its name | not read: the certificate is of another name, with `www.` as without | not read | refused | a certificate that fails is not worked around | 2026-12-24 |
| `mzzjw.beijing.gov.cn` | Beijing commission for ethnic and religious affairs | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `n-jerusalem.ru` | New Jerusalem Monastery | two pages closed | none linked | allowed | — | 2026-12-23 |
| `www.n-s.cn` | National Stadium | none (answers with the home page) | none linked; the guessed addresses answer with the home page | allowed | facts only | 2026-12-24 |
| `n.com.do` | N Digital | search and reference allowed, training refused | none found | allowed | facts only | 2026-12-24 |
| `n.yam.com` | yam News (蕃新聞), Taiwan | open, a crawl delay for some bots | [terms of service](https://policies.yam.com/duty): bar unlawful copying and disruptive scanning, silent on reading by programs | allowed | facts only | 2027-01-02 |
| `www.naewna.com` | Naewna (newspaper) | a few named bots closed, open otherwise | silent on programs | allowed | facts only | 2026-12-24 |
| `www.nalis.gov.tt` | National Library and Information System Authority | the certificate fails | not reached | refused | a failing certificate | 2027-01-02 |
| `www.namdaemunmarket.co.kr` | Namdaemun Market | none | none linked | allowed | home page read, no fact taken | 2026-12-24 |
| `www.namisum.com` | Nami Island Inc. | closes shop and join | privacy only | allowed | - | 2026-12-24 |
| `www.namoc.cn` | National Art Museum of China | answers with the home page, no rules | [bar commercial use, ask for the source to be named, silent on automated reading](https://www.namoc.cn/namoc/bqsm/lmtt.shtml) | allowed | facts only | 2026-12-24 |
| `nampula.visitmozambique.gov.mz` | the state's tourist site for Nampula Province | no answer in time, twice | not reached | refused | the site did not answer | 2026-12-24 |
| `nanaplazabkk.com` | Nana Plaza | WordPress admin closed | privacy only | allowed | facts only | 2026-12-24 |
| `www.nanshanski.com` | Nanshan Ski Village | open to all | none linked, and none at the usual addresses; one line of copyright | allowed | facts only | 2026-12-24 |
| `www.naracoortecaves.sa.gov.au` | Department for Environment and Water, Government of South Australia | some paths closed (system paths) | [silent on automated reading](https://www.environment.sa.gov.au/copyright) (CC BY 3.0 AU; bars altering material) | allowed | closed paths not read | 2026-10-26 |
| `naradeer.com` | Nara Deer Preservation Foundation | none (404) | the footer bars reproduction, not reading | allowed | no robots.txt | 2026-12-21 |
| `www.narahaku.go.jp` | Nara National Museum (National Institutes for Cultural Heritage) | answers 403, to an ordinary client and to the fetch tool | not read | refused | `robots.txt` answers 403; nothing of it read | 2026-12-21 |
| `nas.edu.au` | National Art School | a `Content-Signal` text, no path closed | no terms found, a privacy page only | allowed | — | 2026-12-22 |
| `nashaplaneta.net` | Nasha Planeta | some named bots closed, open otherwise | none found | allowed | facts only | 2026-12-24 |
| `naszemiasto.pl` | Nasze Miasto (Polska Press) | `ai-train=no`; `ClaudeBot` closed, a refusal of training | [reservation](https://prywatnosc.polskapress.pl/eksploracja-tresci): "nie wyraża zgody na dokonywanie zwielokrotnień w celu eksploracji tekstu i danych, w tym na systematyczne pobieranie treści" | refused | a reservation of text and data mining; `krakow.naszemiasto.pl` answers its pages with 403 | 2026-12-24 |
| `nation.africa` | Nation Media Group, Kenya | `*` open, but agents that read for a person closed by name | not read: closed by `robots.txt` | refused | `robots.txt` | 2027-01-02 |
| `national-parks.org` | National Parks Association | closes `Claude-User` | not read | refused | its `robots.txt` | 2026-12-24 |
| `nationalcraftsmuseum.nic.in` | National Crafts Museum | no answer | not read | refused | did not answer on this day | 2026-12-23 |
| `www.nationalgeographic.com` | National Geographic Partners (The Walt Disney Company) | some paths closed | [bar automated access, bar mining, bar AI use](https://disneytermsofuse.com/english/) | refused | terms bar use by or for AI | 2026-10-02 |
| `nationalmuseumindia.gov.in` | National Museum | no answer | not read | refused | timed out; named as a website only | 2026-12-23 |
| `www.nationalparks.nsw.gov.au` | State of New South Wales, Department of Climate Change, Energy, the Environment and Water | some paths closed | [allow](https://www.nationalparks.nsw.gov.au/copyright-disclaimer) | allowed | closed paths not read | 2026-10-02 |
| `www.nationalpolicememorial.gov.in` | National Police Memorial | no answer | not read | refused | timed out | 2026-12-23 |
| `www.nationaltraveller.com` | National Traveller | some paths closed (`/wp-admin/`) | [bar copying](https://www.nationaltraveller.com/terms-and-conditions-for-national-traveller/): "You must not: Republish material … Reproduce, duplicate or copy material from nationaltraveller.com". Silent on robots, scraping and AI | allowed | a bar on copying is no bar on reading; names only recorded | 2026-10-24 |
| `www.nationaltrust.org.au` | National Trusts of Australia | open | [silent on automated reading](https://www.nationaltrust.org.au/disclaimer/) | allowed | — | 2026-12-22 |
| `nationaltrust.tt` | National Trust of Trinidad and Tobago | answers 403 | not read | refused | `robots.txt` answers 403; nothing of it read | 2026-12-13 |
| `nationalwarmemorial.gov.in` | National War Memorial | no answer | not read | refused | timed out; named as a website only | 2026-12-23 |
| `nationalzoo.in` | Delhi Zoo tickets | no answer | not read | refused | did not answer on this day | 2026-12-23 |
| `www.nationpress.com` | Nation Press | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.nationsonline.org` | Nations Online Project | some paths closed (`User-agent: *` closes `/com/` and a few map pages; no Anthropic agent named) | not read | refused | the page sought (`/oneworld/most_famous_landmarks.htm`) answered 403 to the fetch tool; nothing of it read | 2026-10-24 |
| `www.nationthailand.com` | The Nation (Nation Group) | `/search`, `/*.php`, `/*.htm*` closed | [bar robots, spiders and crawlers](https://www.nationthailand.com/privacy-policy) (the terms stand on the page of the privacy policy) | refused | terms; four articles were fetched before the terms had been read, were deleted and are cited nowhere | 2026-12-24 |
| `www.nativeplanet.com` | Native Planet | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `natmus.dk` (and `en.natmus.dk`) | Nationalmuseet (National Museum of Denmark) | disallows every agent | not read | refused | `robots.txt` disallows every agent; nothing of it read | 2026-10-25 |
| `www.natur-park-suedgelaende.de` | Grün Berlin GmbH | open to `*` | [silent on automated reading](https://www.natur-park-suedgelaende.de/impressum/) | allowed | nothing bars reading | 2026-12-22 |
| `naturavive.com` | Natura Vive (via ferrata and Skylodge) | none (404) | no terms page linked (a data-protection policy only) | allowed | — | 2026-12-21 |
| `www.nature.com` | Springer Nature | some paths closed; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | not read | allowed | judged on `robots.txt` alone; no page read | 2026-12-22 |
| `naucnechodniky.eu` | Náučné chodníky (educational trails register) | some paths closed | no terms page; copyright notice only | allowed | closed paths not read | 2026-10-26 |
| `www.naughtynuris.com` | Naughty Nuri's | unreachable (no answer) | not read | refused | unreachable; to be read again | 2026-12-22 |
| `www.navy.gov.au` | Royal Australian Navy | 403 | not read | refused | `robots.txt` itself answers 403 or a challenge | 2026-12-22 |
| `navymuseum.co.nz` | National Museum of the Royal New Zealand Navy | open | shop and website terms, silent on programs | allowed | nothing refuses | 2026-12-24 |
| `nawart-eg.com` | Nawart | `Claude-User` allowed | no terms page linked | allowed | one page read | 2026-12-22 |
| `www.nawy.com` | Nawy | answered 403 | not read | refused | — | 2026-12-22 |
| `www.nbtindia.gov.in` | National Book Trust, India | no robots.txt, a page answers in its place | [silent on automated reading](https://www.nbtindia.gov.in/aboutus__22__disclaimer.nbt) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `ncctt.org` | National Carnival Commission of Trinidad and Tobago | `/wp-admin/` closed | none found (`/terms` and `/terms-and-conditions/` answer 404); privacy policy silent on automated reading | allowed | facts only | 2027-01-02 |
| `nchdb.boch.gov.tw` | Bureau of Cultural Heritage, Ministry of Culture, Taiwan: the register of cultural heritage (國家文化資產網) | none (404) | its footer links the bureau's open data declaration and privacy pages on `www.boch.gov.tw`, which a script draws: the saved pages hold no text | allowed | nothing refuses; facts only | 2027-01-02 |
| `ncmm.gov.ng` | National Commission for Museums and Monuments (Nigeria) | open | not read | allowed | judged on `robots.txt` | 2026-12-13 |
| `www.ndarinfo.com` | Ndarinfo | closes `ClaudeBot`, `anthropic-ai` and `Claude-Web`; `ai-train=no` | [bar reproduction](https://www.ndarinfo.com/Conditions-d-utilisation-du-site-Ndarinfo-com_a10840.html) | allowed | training only; links and short quotations with the credit "Source : Ndarinfo" are free | 2026-12-24 |
| `www.ndmc.gov.in` | New Delhi Municipal Council | no answer | not read | refused | timed out | 2026-12-23 |
| `www.ndtv.com` | NDTV | 403 | not read | refused | answers 403 to programs | 2026-12-23 |
| `www.necoast-nsa.gov.tw` | Northeast and Yilan Coast National Scenic Area, Tourism Administration, Taiwan | none (404) | none linked on the home page | allowed | nothing refuses; facts only | 2027-01-02 |
| `nehruplanetarium.org` | Nehru Planetarium, New Delhi | open but for the contact page | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.neighbourgoodsmarket.co.za` | Neighbourgoods Market | open | none linked | allowed | robots.txt; nothing used | 2026-12-23 |
| `www.neighbourhoodmedia.com.au` | Neighbourhood Media | some paths closed; content signals `search=yes, ai-input=yes, ai-train=yes` | none on reading | allowed | closed paths not read | 2026-12-22 |
| `www.neiliansheng.com` | not known | no such host | not read | refused | there is no such host | 2026-12-24 |
| `neilsonhayslibrary.org` | Neilson Hays Library | none (404) | none found; a photography policy for visitors | allowed | facts only | 2026-12-24 |
| `nekaartmuseum.com` | Neka Art Museum | some paths closed (the shop's and WordPress's own) | none linked | allowed | closed paths not read | 2026-12-22 |
| `www.nelsonmandela.org` | Nelson Mandela Foundation | open; Content-Signal search=yes, ai-train=no | none found | allowed | robots.txt; read, not trained on | 2026-12-23 |
| `nelsonmeersfoundation.org.au` | Nelson Meers Foundation | open | none on reading | allowed | nothing bars a reader | 2026-12-22 |
| `nenbutsuji.jp` | Adashino Nenbutsu-ji | some paths closed (`/official/wp-admin/`) | no terms page found | allowed | closed paths not read | 2026-12-21 |
| `neofeed.com.br` | NeoFeed, news site | read | bar automated access and data mining | refused | the terms | 2026-12-24 |
| `www.neonmarketplace.nsw.gov.au` | the state's register of night districts | open | for users; bar reproduction, not reading | allowed | nothing bars a reader | 2026-12-22 |
| `www.nevesalom.org` | the site of that name (Neve Shalom Synagogue) | unreachable (no answer) | not read | refused | unreachable; to be read again | 2026-12-22 |
| `newdailycompass.com` | Daily Compass | training crawlers closed, `Crawl-delay: 10` | only a privacy policy | allowed | facts only | 2026-12-23 |
| `www.newindianexpress.com` | The New Indian Express | open | not read | not read | its terms are owed before a page is opened | 2026-12-23 |
| `www.newkerala.com` | New Kerala, news agency copy | open, a request each 10 s | [silent on automated reading](https://www.newkerala.com/support/tos.php) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `news.am` | NEWS.am | open | terms: short excerpts for information or reference allowed with a link; silent on automated reading | allowed | facts only | 2026-12-24 |
| `news.artnet.com` | Artnet News | answers 403 | not read | refused | `robots.txt` and the article page answer 403 | 2026-10-24 |
| `news.bjd.com.cn` | Beijing Daily | none (404) | [bar reprinting and copying without leave, silent on automated reading](https://www.bjd.com.cn/common/about.html?name=版权声明) | allowed | facts only | 2026-12-24 |
| `news.cgtn.com` | CGTN | read | bar robots | refused | its terms | 2026-12-24 |
| `news.cityofsydney.nsw.gov.au` | The Council of the City of Sydney | open | [bar automated access](https://www.cityofsydney.nsw.gov.au/terms-conditions) | refused | terms bar robots, automated access or mining, with no leave for an AI agent | 2026-10-02 |
| `www.news.cn` | Xinhua | open | [bar reprinting without leave, silent on automated reading](https://www.news.cn/company/copyright.htm) | allowed | facts only | 2026-12-24 |
| `news.detik.com` | detikcom | some paths closed to Googlebot; no group for `*` | [allow](https://www.detik.com/copyright) (the table's detik terms) | allowed | — | 2026-12-22 |
| `news.enorth.com.cn` | 北方网 (Enorth) | 403 | not read | refused | answers 403 to our agent | 2027-01-02 |
| `www.news.gov.tt` | Government news service | the certificate names another host | not reached | refused | a failing certificate | 2027-01-02 |
| `news.krakow.pl` | a private news site, not the city's | nothing closed | its privacy page speaks of cookies only; all rights reserved | allowed | facts only | 2026-12-24 |
| `news.ltn.com.tw` | Liberty Times Net, Taiwan (自由時報) | open to every agent, `Claude-User` by name; `ClaudeBot` and `anthropic-ai` under `Disallow: /`, a refusal of training | [copyright statement](https://service.ltn.com.tw/copyright): bars copying and commercial use, silent on programs | allowed | facts only | 2027-01-02 |
| `news.mongabay.com` | Mongabay | open, `Crawl-delay: 10` | silent on automated reading; bar harvesting personal data | allowed | facts only | 2026-12-23 |
| `news.pts.org.tw` | Public Television Service, Taiwan (公視新聞網) | open, some paths closed | [terms of service](https://news.pts.org.tw/service/2025-07-29): bar copying without leave, silent on programs | allowed | closed paths not read; facts only | 2027-01-02 |
| `news.seoul.go.kr` | Seoul Metropolitan Government, department news | files and search closed | KOGL marks | allowed | closed paths not read | 2026-12-24 |
| `news.tvbs.com.tw` | TVBS News, Taiwan | open to this reader | `/terms` broke off | allowed | nothing refuses; facts only | 2027-01-02 |
| `www.news1.kr` | News1 | 403 | not readable | refused | - | 2026-12-24 |
| `www.news18.com` | News18 | answers 403 | not read | refused | the site turns robots away | 2026-12-23 |
| `www.news24.com` | News24 | Disallow: / for Claude-User | none found | refused | robots.txt | 2026-12-23 |
| `news24online.com` | News24 | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `newsarmenia.am` | Novosti Armenia, news, by its name | no answer in 25 seconds, with `www.` as without | not read | refused | did not answer on this day | 2026-12-24 |
| `newsday.co.tt` | Trinidad and Tobago Newsday | the name does not resolve | not reached | refused | the site did not answer | 2027-01-02 |
| `newsinamerica.com` | News in America, news of Cuba and the Caribbean | open to `*`; `Content-Signal` closes training only | none linked | allowed | two articles read; its pages on the fishing tournament answer 410 | 2026-12-24 |
| `www.newsis.com` | Newsis | `/common/` and `/search/` closed | opened by a script only, not read | allowed | closed paths not read; one page was fetched before its terms were looked for, by mistake, and not used | 2026-12-24 |
| `newsonair.gov.in` | Akashvani News, the same site as www.newsonair.gov.in | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.newsonair.gov.in` | Akashvani News, state radio | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.newsweek.com` | Newsweek | `anthropic-ai`, `ClaudeBot`, `Claude-Web` under `Disallow: /`, a refusal of training | [bar automated access, bar AI use](https://www.newsweek.com/terms-service): "not to use any manual or automated means, including … robots, spiders, scripts, artificial intelligence, machine learning … scraping, accessing, or collecting the site's content for any purpose" | refused | terms bar robots and use by AI; nothing of it read | 2026-10-25 |
| `newswire.co.nz` | Newswire | open | no terms page found | refused | its articles say that they are written by AI | 2026-12-23 |
| `www.newsx.com` | NewsX, news | open, for `ClaudeBot` too | [silent on automated reading](https://www.newsx.com/terms-and-conditions/) | allowed | facts only | 2026-12-23 |
| `newtaipei.travel` | Tourism and Travel Department, New Taipei City Government (新北市觀光旅遊網) | none (`/robots.txt` answers the home page) | [open data declaration](https://newtaipei.travel/zh-tw/siteinformation/gwoia): text may be used and passed on with its source named, photographs excepted | allowed | nothing refuses | 2027-01-02 |
| `newtalk.tw` | Newtalk, Taiwan | open to this reader; training programs, `ClaudeBot` among them, refused | `/terms` read: of uploads, no clause against programs | allowed | facts only | 2027-01-02 |
| `newtheatre.org.au` | New Theatre | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `www.newtimes.co.rw` | The New Times Publications (Rwanda) | some paths closed (AJAX, print, RSS, `*.php`) | [bar systematic copying into a database](https://www.newtimes.co.rw/terms-and-conditions); silent on robots, mining and AI | allowed | a bar on copying is no bar on reading; closed paths not read | 2026-10-26 |
| `newtowncentre.org` | Newtown Neighbourhood Centre | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `www.newtownfestival.org` | Newtown Festival | see the reason | not read | refused | 403 | 2026-12-22 |
| `www.newzealand.com` | Tourism New Zealand | answers 403 (to the fetch tool and to an ordinary client) | not read | refused | every page tried answers 403 to the fetch tool (`/nz/gardens/`), so no page of it can be read | 2026-11-03 |
| `www.nfm.go.kr` | National Folk Museum of Korea | open | [copyright policy, KOGL](https://www.nfm.go.kr/home/subIndex/726.do); silent on automated reading | allowed | — | 2026-12-24 |
| `ngbb.org.tr` | Nezahat Gökyiğit Botanical Garden, ANG Foundation | open (only the explanation of content signals) | none linked | allowed | nothing bars reading | 2026-12-23 |
| `ngmaindia.gov.in` | National Gallery of Modern Art | none (404) | no terms page found | allowed | its home is a frame without text, moved to sites.google.com, which was not read | 2026-12-23 |
| `nhc-nam.org` | National Heritage Council of Namibia | open | "Copyright © NHC 2024"; silent on automated reading | allowed | a bar on copying is no bar on reading; its list of sites answers 404 | 2026-12-13 |
| `nicola.pt` | Café Nicola | the certificate fails | not read | refused | not worked round | 2026-12-24 |
| `www.nicos.mx` | Nicos | closes `?lightbox=`; `ai-input=yes` | none found | allowed | closed addresses not read | 2026-12-23 |
| `nid.pl` | National Institute of Cultural Heritage | nothing closed | [rules](https://nid.pl/regulamin/) and [privacy page](https://nid.pl/polityka-prywatnosci/), silent on automated reading | allowed | this site only, not `zabytek.pl` | 2026-12-24 |
| `nijo-jocastle.city.kyoto.lg.jp` | City of Kyoto (Nijō Castle) | some paths closed (`/wp-admin/`) | [bars copying beyond private use and quotation, silent on automated reading](https://nijo-jocastle.city.kyoto.lg.jp/site_policy/) | allowed | the Exhibition and Storage Hall and Ninomaru Palace pages read | 2026-12-21 |
| `nijyojinya.net` | Ogawa family (Nijō Jinya) | some paths closed (`/wp-admin/`) | no terms page linked | allowed | the English page read | 2026-12-21 |
| `www.nintendo.co.jp` | Nintendo Co., Ltd. | some paths closed; `Claude-Web` and `Claudebot` under `Disallow: /`, a refusal of training | no terms page linked from the pages read | allowed | closed paths not read; the refusal names no agent that reads | 2026-12-21 |
| `nishijin.or.jp` | Nishijin Textile Industry Association (西陣織工業組合) | only `/wp-admin/` closed | not read | allowed | closed paths not read | 2026-12-21 |
| `nit.com.au` | National Indigenous Times | see the reason | not needed | not used | its robots notice bars automated collection but for search and AI retrieval; only the home and privacy pages were fetched, nothing is cited | 2026-12-22 |
| `www.nit.pt` | NiT | a delay of 120 s | restrict use | not used | the terms and the delay | 2026-12-24 |
| `www.nitasrattanakosin.com` | Rattanakosin Exhibition Hall (Crown Property Bureau) | WordPress admin closed | privacy policy only | allowed | facts only | 2026-12-24 |
| `www.nizamuddinaulia.org` | a site for the Nizamuddin Dargah | administration paths closed | [silent on automated reading](https://www.nizamuddinaulia.org/terms-and-conditions/) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `nizamuddinauliya.com` | Nizamuddin Dargah | no answer | not read | refused | did not answer on this day; Wikivoyage marks the link dead | 2026-12-23 |
| `www.nizamuddinrenewal.org` | Aga Khan Trust, Nizamuddin renewal | no robots.txt | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `njerusalem.ru` | New Jerusalem Museum, Istra | some paths closed | rules of a visit only | allowed | the home page only; nothing taken from it | 2026-12-23 |
| `nl.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `id.wikipedia.org` | 2026-12-22 |
| `www.nlc.cn` | National Library of China | none (404) | copyright notice `/web/dsb_footer/bqsm/index.shtml`, § 二, forbids gathering data, crawlers and extracting data | refused | the notice; only the home page and two notices were fetched, nothing used | 2026-12-24 |
| `nlftp.mlit.go.jp` | Ministry of Land, Infrastructure, Transport and Tourism, Japan (National Land Numerical Information) | none (404) | [allow reuse with the source named](https://nlftp.mlit.go.jp/ksj/other/agreement.html), PDL 1.0; each dataset states CC BY 4.0 or non-commercial (非商用) | allowed | documented downloads; the licence is read per dataset: A42, A43, A44 are CC BY 4.0, A34, A35 and P12 non-commercial | 2026-12-23 |
| `nmec.gov.eg` | National Museum of Egyptian Civilization | `/wp-admin/` closed | no terms page linked | allowed | — | 2026-12-22 |
| `www.nmh.gov.tw` | National Museum of History, Taipei | none (404) | [open data declaration](https://www.nmh.gov.tw/cp.aspx?n=7124), as above | allowed | its declaration | 2027-01-02 |
| `www.nnhm.org.cn` | National Natural History Museum of China | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `www.noidaauthorityonline.in` | Noida Authority | no answer | not read | refused | did not answer on this day | 2026-12-23 |
| `nomadicboys.com` | Nomadic Boys | some named bots closed, not ours | bar copying, silent on programs | allowed | facts only | 2026-12-24 |
| `nomadicniko.com` | Nomadic Niko, travel guide | answers a challenge | not read | refused | a challenge | 2026-12-22 |
| `www.nomadotravel.app` | Nomado | some paths closed | [bar scraping the site at scale](https://www.nomadotravel.app/en/terms) | allowed | a bar on bulk scripts is no bar on reading; a few pages, one at a time | 2026-12-22 |
| `nominatim.openstreetmap.org` | OpenStreetMap Foundation | `/search`, `/reverse`, `/lookup` and `/details` closed to every agent | not read | refused | the paths that answer a lookup are closed; nothing of it read | 2026-10-26 |
| `www.noonsite.com` | Noonsite, a guide for sailors | `/wp-admin/` closed | [forbid to "spider" or "crawl" a page and to scrape](https://www.noonsite.com/terms) | refused | the terms | 2027-01-02 |
| `www.northernbeaches.nsw.gov.au` | Northern Beaches Council | some paths closed | [bars reproduction, silent on automated reading](https://www.northernbeaches.nsw.gov.au/disclaimer) | allowed | closed paths not read | 2026-12-22 |
| `www.northguan-nsa.gov.tw` | North Coast and Guanyinshan National Scenic Area, Tourism Administration, Taiwan | none (404) | [privacy page](https://www.northguan-nsa.gov.tw/user/article.aspx?Lang=1&SNo=03000054), silent on programs | allowed | slow to answer; facts only | 2027-01-02 |
| `www.northlandnz.com` | Northland Inc | admin paths closed | privacy policy only, silent | allowed | nothing refuses | 2026-12-24 |
| `www.northsydney.nsw.gov.au` | North Sydney Council | none (404) | [silent on automated reading](https://www.northsydney.nsw.gov.au/council/copyright) | allowed | — | 2026-12-22 |
| `northsydneyolympicpool.com.au` | North Sydney Council | `/wp-admin` closed | [reproduction by permission, silent on automated reading](https://northsydneyolympicpool.com.au/terms-of-use/) | allowed | a fact is read, no text is copied | 2026-12-22 |
| `notesfrompoland.com` | Notes from Poland Foundation | `/wp-admin/` and three search-marketing robots closed | none linked from the home or the "About us" page | allowed | facts only | 2026-12-24 |
| `www.noticiasaominuto.com` | Notícias ao Minuto | open to this reader | [terms](https://www.noticiasaominuto.com/termos-e-condicoes), silent on a single reading | allowed | facts only | 2026-12-24 |
| `www.notquitenigella.com` | Not Quite Nigella, a food blog | open | none linked from the pages read | allowed | — | 2026-12-22 |
| `novanews.co.za` | Novus Media, People's Post | content signal ai-input=yes | none found | allowed | robots.txt | 2026-12-23 |
| `novayagazeta.eu` | Novaya Gazeta Europe | open | forbids collection by programs, in words that name robots | refused | the terms | 2026-12-23 |
| `novodev.msk.ru` | Novodevichy Convent | some paths closed | none linked | allowed | — | 2026-12-23 |
| `novodev.shm.ru` | not known | not reached | not read | refused | the name does not resolve | 2026-12-23 |
| `novodevichye.com` | a site on the Novodevichy Cemetery | open | none linked | allowed | — | 2026-12-23 |
| `novospasskymon.ru` | not known | not reached | not read | refused | the name does not resolve | 2026-12-23 |
| `novostroikino.ru` | Novostroikino, news of new housing | every `?` and `&` closed | not read | not read | terms still owed; nothing is taken from it | 2026-12-23 |
| `nowareforma.pl` | Nowa Reforma restaurant | system paths and some bots closed | none found | allowed | facts only | 2026-12-24 |
| `www.nowbali.co.id` | Phoenix Communications, the magazine NOW! Bali | open: `*` with an empty `Disallow` | none linked; "All Rights Reserved" | allowed | robots.txt is open to every program, and the site states no terms of use | 2026-12-22 |
| `www.nownews.com` | NOWnews (今日傳媒), Taiwan | some paths closed, `/post/*` among them | [copyright statement](https://www.nownews.com/copyright): fair personal, non-commercial use; silent on programs | allowed | closed paths not read; facts only | 2027-01-02 |
| `npac-ntch.org` | National Theater and Concert Hall, Taipei (國家兩廳院) | none (`/robots.txt` answers the home page) | none linked in the page as it is served | allowed | nothing refuses; facts only | 2027-01-02 |
| `www.npm.gov.tw` | National Palace Museum, Taipei | answers 403 | not read | refused | the site turns programs away; its address only | 2027-01-02 |
| `nps.dnp.go.th` | Department of National Parks, Thailand | no answer | not read | not read | timed out | 2026-12-24 |
| `www.nps.gov` | U.S. National Park Service | some paths closed (`/search/`, `/ns/`, loader) | US federal government site, public domain; no terms bar found | allowed | closed paths not read | 2026-10-26 |
| `www.nps.gov.tw` | National Park Service, Ministry of the Interior, Taiwan | `/robots.txt` answers the home page, a maintenance picture | not read | not read | nothing to read there; `www.taiwan.nps.gov.tw` used | 2027-01-02 |
| `www.nrl.com` | NRL | does not bar `Claude-User` from what was read | bar copying, not reading | allowed | nothing is cited | 2026-12-22 |
| `www.nrmindia.org` | National Rail Museum | no answer | not read | refused | its certificate failed; named as a website only | 2026-12-23 |
| `nscd.gov.in` | National Science Centre, Delhi | open, crawl-delay 10 | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `nscdelhi.org` | once the National Science Centre, now a gambling page | open | not read | not to use | the domain was taken over: never to be a website value | 2026-12-23 |
| `nsd.gov.in` | National School of Drama | none (404) | [silent on automated reading](https://nsd.gov.in/delhi/index.php/terms-conditions/) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.nseoultower.co.kr` | N Seoul Tower | time out | not read | refused | unreachable | 2026-12-24 |
| `nspd.gov.ru` | not read | unreachable (no answer in 30 s) | not read | refused | unreachable on 2026-12-06 and on this date; to be read again | 2026-12-13 |
| `www.nsw.gov.au` | New South Wales government | some paths closed | [silent on automated reading](https://www.nsw.gov.au/nsw-government/about-website/copyright) | allowed | some of its pages answer 403 and count as not read | 2026-12-22 |
| `www.nswoysters.com.au` | NSW Oysters | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `nswrailmuseum.com.au` | Transport Heritage NSW | `ClaudeBot` closed; `Content-Signal: search=yes, ai-train=no, use=reference`, with no `ai-input` | no terms of its own; its owner's are silent | allowed | a refusal of training refuses no reading | 2026-12-22 |
| `www.ntm.gov.tw` | National Taiwan Museum, Taipei | none (404) | [open data declaration](https://www.ntm.gov.tw/cp.aspx?n=5656), as above | allowed | its declaration | 2027-01-02 |
| `www.ntsec.gov.tw` | National Taiwan Science Education Center | open | [open data declaration](https://www.ntsec.gov.tw/article/detail.aspx?a=39) | allowed | nothing refuses | 2027-01-02 |
| `www.ntu.edu.tw` | National Taiwan University | none (404) | [privacy page](https://www.ntu.edu.tw/copyright.html): passing on needs leave; silent on programs | allowed | facts only | 2027-01-02 |
| `www.ntv.com.tr` | NTV, broadcaster | some paths closed; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | [silent on automated reading](https://www.ntv.com.tr/kurumsal/izinli-veri) | allowed | a refusal of training only; closed paths not read | 2026-12-23 |
| `nuevecuatrouno.com` | Nuevecuatrouno (La Rioja news) | open (only `/wp-admin/` closed) | not read | refused | the article page answers 403 to the fetch tool; nothing of it read | 2026-10-26 |
| `www.nur.kz` | nur.kz | open | [bar automated access](https://www.nur.kz/usage-agreement.html), § 6.1: «не будете получать доступ к Сервису с помощью автоматизированных или нечеловеческих средств»; § 6.3 bars spiders, robots and scrapers | refused | terms bar automated access, robots and scrapers, with no leave for an AI agent | 2026-10-24 |
| `www.nusabali.com` | NusaBali, a daily | open to `*`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` closed; `Content-Signal: ai-train=no, use=reference` | none seen; the footer has a copyright line | allowed | refuses training, not reading | 2026-12-22 |
| `www.nytimes.com` | The New York Times | `Claude-User` under `Disallow: /` | not read | refused | `robots.txt` | 2026-12-24 |
| `nz.trip.com` | Trip.com | not judged | not read | not read | terms still owed; no page read | 2026-12-23 |
| `www.nzherald.co.nz` | NZME | bars use by AI models | not read | refused | its robots file | 2026-12-23 |
| `nzhistory.govt.nz` | Ministry for Culture and Heritage | not read: 403 | not read | refused | a challenge page | 2026-12-23 |
| `www.nzia.co.nz` | Te Kāhui Whaihanga New Zealand Institute of Architects | open | silent on programs | allowed | nothing refuses; not used | 2026-12-23 |
| `www.nziff.co.nz` | New Zealand Film Festival Trust | none | silent on automated reading | allowed | nothing refuses | 2026-12-24 |
| `nzila.co.nz` | New Zealand Institute of Landscape Architects | none (404) | no terms page | allowed | nothing refuses; read, not cited | 2026-12-23 |
| `nzpnewdelhi.gov.in` | National Zoological Park | an empty robots.txt | [allow free reproduction with the source named](https://nzpnewdelhi.gov.in/copyright_policy?ln=en) | allowed | nothing bars reading | 2026-12-23 |
| `www.nzsugar.co.nz` | New Zealand Sugar Company | open | terms forbid "any automated scripting tools or software" | refused | terms; nothing else asked | 2026-12-24 |
| `www.nzta.govt.nz` | NZ Transport Agency Waka Kotahi | open | pages come empty to a program | refused | terms that cannot be read | 2026-12-23 |
| `www.nzwine.com` | New Zealand Winegrowers | open but for `/zh-cn/` | a disclaimer only | allowed | hours of wineries whose own site refuses | 2026-12-23 |
| `oakshotel.com.au` | The Oaks Hotel | open; a delay of 60 s | none linked from the pages read | allowed | — | 2026-12-22 |
| `oaq.epn.edu.ec` | Observatorio Astronómico de Quito, Escuela Politécnica Nacional | `Content-Signal: search=yes, ai-train=no, use=reference`; `ClaudeBot` closed, a refusal of training | no terms page linked | allowed | — | 2027-01-02 |
| `oazis.app` | Oazis, travel app | open | not read | not read | its terms are owed before a page is opened | 2026-12-23 |
| `www.oberoihotels.com` | Oberoi Hotels | 403 | not read | refused | answers 403 to programs | 2026-12-23 |
| `observador.pt` | Observador, newspaper | WordPress paths closed | [terms](https://observador.pt/termos-e-condicoes), silent on a single reading | allowed | facts only | 2026-12-24 |
| `oceanario.pt` | Oceanário de Lisboa | open; names Anthropic's readers as welcome | bar copying, silent on programs | allowed | facts only | 2026-12-24 |
| `oceanpoolsnsw.net.au` | Simon Duffin (a private person's reviews, 2015 to 2017) | open | no terms found | allowed | old: for a pool's history, never for its state today | 2026-12-22 |
| `www.ocesa.com.mx` | OCESA | read | personal use only, no copying | not used | | 2026-12-23 |
| `www.oclarim.com.mo` | O Clarim, the Catholic weekly of Macau | open | none at the usual addresses | allowed | nothing refuses; facts only | 2026-12-24 |
| `www.octopusfoundation.org` | the Octopus Foundation, underwater archaeology | ten seconds between requests | none found | allowed | nothing refuses; facts only | 2026-12-24 |
| `www.odehotels.com` | Ode Hotels | some paths closed | [bar any robot or other process to monitor, scrape or copy](https://www.odehotels.com/terms-of-use/) | refused | its terms; pages were read before them, nothing is cited | 2026-12-22 |
| `odp-cctegis.opendata.arcgis.com` | City of Cape Town, open data portal | open, a request a minute | [state no licence of the data](https://www.capetown.gov.za/general/city-of-cape-town-open-data-terms-of-use/), no ban on programs | allowed | its catalogue is read; a shape found on it is named with `licence: not stated` and not kept; it offers no download of the map layers itself | 2026-12-23 |
| `www.oeiras.pt` | Câmara Municipal de Oeiras | connection reset | not read | not used | no answer | 2026-12-24 |
| `www.officeholidays.com` | Office Holidays | open | bar scraping and any automated data collection | refused | not read beyond the terms | 2026-12-22 |
| `official.smuc.edu.et` | not known | the name does not resolve | not read | refused | no answer | 2026-12-23 |
| `ogis.sn` | OGIS | no answer | not read | refused | the address does not resolve | 2026-12-24 |
| `www.ohc.cu` | Oficina del Historiador de La Habana | not read | not read | refused | its certificate cannot be verified, and that is not worked around | 2026-12-24 |
| `oikos.pt` | Oikos, a Portuguese aid organisation | service paths closed | a privacy page with no rule for readers | allowed | nothing refuses; facts only | 2026-12-24 |
| `ojcowskiparknarodowy.pl` | Ojców National Park, by its name | certificate for another name | *not read* | refused | failing certificate; use `opn.gov.pl` | 2026-12-24 |
| `okmoscow.ru` | OK Moscow, a guide | `/404/`, `/contact/`, `/confidential/` closed | none linked but the closed privacy page | allowed | one page read | 2026-12-23 |
| `www.okvoyage.com` | OK Voyage | open | no terms page linked | allowed | — | 2026-12-16 |
| `old.bigenc.ru` | Great Russian Encyclopaedia, the old edition | no answer | not read | refused | not reachable | 2026-12-24 |
| `olympiastadion.berlin` | Olympiastadion Berlin GmbH | shop paths closed | [silent on automated reading](https://olympiastadion.berlin/en/legal-notice/) | allowed | closed paths not read | 2026-12-22 |
| `www.oma.com` | OMA | closes the whole site | not read | refused | robots | 2026-12-24 |
| `www.omanobserver.om` | Oman Daily Observer (Ministry of Information, Oman) | some paths closed (search, ajax, `article.php`) | [bar copying](https://www.omanobserver.om/terms-and-conditions): "You agree not to copy, reproduce, modify … or store any content"; silent on robots, mining and AI | allowed | a bar on copying is no bar on reading; closed paths not read | 2026-10-26 |
| `ominho.pt` | O Minho, a regional newspaper of Portugal | service paths closed | none at the usual address | allowed | nothing refuses; facts only | 2026-12-24 |
| `oncubanews.com` | OnCuba News (OnCuba Fuego Enterprises) | `/tmp/` closed; `ClaudeBot` and `Claude-SearchBot` let in by name | [silent on automated reading](https://oncubanews.com/terminos-de-uso/); reuse with credit | allowed | credit the source | 2026-12-24 |
| `www.onefc.com` | ONE Championship | WordPress admin closed | allow personal copies, bar republication; silent on programs | allowed | facts only | 2026-12-24 |
| `onehunga.net.nz` | Onehunga Business Association | open, a delay of 10 seconds | no terms page | allowed | nothing refuses | 2026-12-23 |
| `www.oneindia.com` | OneIndia | allows ClaudeBot | not found (404) | allowed | robots.txt; one page | 2026-12-23 |
| `onep.gdcatalog.go.th` | Office of Natural Resources and Environmental Policy, data catalogue | no answer in 40 s | not read | not read | the office's own page of open data answers | 2026-12-24 |
| `www.onep.go.th` | Office of Natural Resources and Environmental Policy | WordPress admin closed | policies on privacy; its page of open data lets anybody use and build on the data, and names no licence | allowed | facts only; its shapes are named, not kept | 2026-12-24 |
| `www.oneroof.co.nz` | OneRoof | open | bar scraping by software | refused | the terms | 2026-12-23 |
| `www.onet.pl` | Ringier Axel Springer Polska (Onet) | 14 robots closed, none of Anthropic's | the footer of its pages: systematic fetching and text and data mining are forbidden without express prior consent | refused | the reservation against text and data mining; nothing of it used | 2026-12-24 |
| `www.onetwotrip.com` | OneTwoTrip, its travel blog | some paths closed | none linked from the blog | allowed | one article read, on the food of Tashkent and Samarkand | 2026-12-22 |
| `www.onmanorama.com` | Onmanorama | open | [silent on automated reading](https://www.onmanorama.com/terms-of-use.html) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `oomsamiesewinkel.co.za` | Oom Samie se Winkel | open | read: no ban on programs | allowed | terms | 2026-12-23 |
| `opactwotynieckie.pl` | Benedictine Abbey, Tyniec | only `/wp-admin/` closed | [privacy page](https://opactwotynieckie.pl/polityka-prywatnosci/), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `opais.co.mz` | SOICO (O País, Maputo) | some paths closed (`/wp-admin/`); the same file through the fetch tool | [bar copying](https://opais.co.mz/termos-e-condicoes/): 4.2 "sendo expressamente interdita qualquer cópia, reprodução, difusão ou transmissão, utilização, modificação"; silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; names only recorded | 2026-12-18 |
| `www.open.edu` | The Open University | answers 403 | not read | refused | the site refuses programs | 2026-12-23 |
| `openafrica.org` | Open Africa, rural tourism routes | open | none found; privacy page read | allowed | facts only | 2026-12-24 |
| `openarchive.icomos.org` | ICOMOS (Open Archive) | some paths closed | not read | allowed | `/cgi/` closed to every agent; a record page redirects with 301 to publ.icomos.org, where it is read; closed paths not read | 2026-10-24 |
| `www.opencheongwadae.kr` | Cheong Wa Dae | no answer in 40 s | not read | refused | unreachable | 2026-12-24 |
| `opendata-historicengland.hub.arcgis.com` | Historic England (open-data hub on ArcGIS Hub) | some paths closed (crawl delay 60 s) | [not read](https://historicengland.org.uk/terms/website-terms-conditions/open-data-hub/) | allowed | a few pages, one at a time, 60 s apart; the datasets' terms are on `historicengland.org.uk`, which is refused, so the data's licence is not counted on | 2026-10-25 |
| `opendata.geoportal.gov.pl` | Head Office of Geodesy and Cartography, downloads | none (404) | [those of the geoportal](https://www.geoportal.gov.pl/pl/o-geoportalu/regulamin/); its own page is nearly empty | allowed | source named | 2026-12-24 |
| `opendata.mkrf.ru` | not read | unreachable (no answer in 30 s) | not read | refused | unreachable on 2026-12-06 and on this date; to be read again | 2026-12-13 |
| `opendata.paris.fr` | City of Paris | `/api/`, `/explore/download` and other paths closed | not read | allowed | closed paths not read; nothing read | 2026-12-23 |
| `opendata.potsdam.de` | Landeshauptstadt Potsdam | `/api/` and `/explore/dataset/*/download` closed to `*` | its terms page is empty; licence stated per dataset | allowed | dataset pages only; data not downloaded | 2026-12-23 |
| `openjicareport.jica.go.jp` | the report library of Japan's cooperation agency | only `/Weblog/` closed | not found at the usual addresses | allowed | nothing refuses; facts only | 2026-12-24 |
| `openresearch-repository.anu.edu.au` | Australian National University, open research repository | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.openstreetmap.org` | OpenStreetMap Foundation | some paths closed: `/node/`, `/way/`, `/relation/` and `/api/` to every agent | not read | allowed | closed paths not read, so no object page is read; map data comes from the planet extract instead | 2026-10-26 |
| `openthemagazine.com` | Open Magazine | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `opera.am` | Armenian National Opera and Ballet Theatre | none | privacy page empty to a plain reader; no terms found | allowed | facts only | 2026-12-24 |
| `opera.org.au` | Opera Australia | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `operabar.com.au` | Opera Bar | some paths closed; a delay of 3 s | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.opinion.com.bo` | Opinión, a newspaper of Cochabamba | service paths closed | read: nothing on programs | allowed | nothing refuses | 2026-12-24 |
| `opn.gov.pl` | Ojców National Park | nothing closed | [rules of the park](https://opn.gov.pl/zasady-udostepniania) and [privacy page](https://opn.gov.pl/polityka-prywatnosci), silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.optionstheedge.com` | Options, The Edge Malaysia's magazine | open, `Crawl-delay: 10` | none that bars a reading | allowed | facts, not text; ten seconds between pages | 2026-12-22 |
| `www.opushabana.cu` | Opus Habana, magazine of the Oficina del Historiador | unreachable: the host does not resolve | not read | refused | — | 2026-12-24 |
| `www.orami.co.id` | Orami, a parents' magazine | service paths closed | all rights reserved and no terms | allowed | nothing refuses | 2026-12-24 |
| `www.orangesmile.com` | OrangeSmile | unreachable (an expired certificate) | not read | refused | `robots.txt` unreachable, read as a complete disallow (RFC 9309 § 2.3.1.4) | 2026-10-24 |
| `www.orexca.com` | OrexCA (Tashkent) | allows Anthropic agents by name (`ClaudeBot`, `Claude-SearchBot`: `Allow: /`) | no terms page linked (booking conditions only) | allowed | — | 2026-10-24 |
| `organiser.org` | Organiser, weekly | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `oromiatourism.gov.et` | Oromia tourism bureau | redirects to a block page | not read | refused | the site refuses programs | 2026-12-23 |
| `www.orthodoxcuba.com` | the Russian Orthodox cathedral of Havana | unreachable: the host does not resolve | not read | refused | — | 2026-12-24 |
| `orthodoxtimes.com` | Orthodox Times | open | [personal use, bar reuse without permission; silent on automated reading](https://orthodoxtimes.com/terms-of-use/) | allowed | a bar on copying is no bar on reading; facts only | 2026-12-23 |
| `ostankino-museum.ru` | Ostankino and Kuskovo Museum-Reserve | open to `*` | none linked | allowed | — | 2026-12-23 |
| `www.otaramarkets.co.nz` | Ōtara Markets | open | no terms page found | allowed | nothing refuses | 2026-12-24 |
| `www.otavalo.gob.ec` | GAD Municipal de Otavalo | some paths closed (Joomla's service paths), `Crawl-delay: 10` | no terms page found | allowed | one page every ten seconds | 2027-01-02 |
| `oteats.outlooktraveller.com` | OT Eats, Outlook Traveller's food pages | search closed | no terms page found, only privacy | allowed | nothing bars reading; facts only | 2026-12-23 |
| `otello.ru` | Otello, hotels | `/search`, `/booking/`, `/hotels/*?*` closed | not reached | not used | the home page leads a visitor to a sign-in at `id.sber.ru`; no article read | 2026-12-23 |
| `otp.tt` | Office of the President of Trinidad and Tobago | `/wp-admin/` closed | none found (404) | allowed | closed paths not read | 2027-01-02 |
| `ottawatourism.ca` | Ottawa Tourism | some paths closed | [bar robots](https://ottawatourism.ca/en/terms-use): "(f) using any robot, spider, or other automatic device, process, or means to access the Site for any purpose, including monitoring or copying any of the material on the Site" | refused | terms bar robots; nothing of it read | 2026-10-24 |
| `otwartedane.krakow.pl` | City of Kraków, open data | no such host | *not read* | refused | not reachable | 2026-12-24 |
| `www.ouestinfo.bf` | Ouest Info, a news site of Bobo-Dioulasso | open | [personal use, not transferable](https://www.ouestinfo.bf/conditions-generales-dutilisation/); silent on automated reading | allowed | — | 2026-12-22 |
| `ourauckland.aucklandcouncil.govt.nz` | Auckland Council | not read: 403 | not read | refused | answers 403 to a program | 2026-12-23 |
| `www.ourchinastory.com` | The Academy of Chinese Studies Limited (中國文化研究院) | some paths closed | [bar copying](https://www.ourchinastory.com/zh/aboutus/copyright): "任何人不能通過任何手段複製、改編、分發、發布及提供此等版權作品作任何目的". Silent on robots and AI | allowed | names only recorded | 2026-10-24 |
| `www.ourgoldenage.com.au` | Golden Age Cinema | open | bar automated reading | refused | the terms | 2026-12-22 |
| `ourstory.randwick.nsw.gov.au` | Randwick City Library, Our Story | some paths closed | [silent on automated reading; copying needs leave](https://ourstory.randwick.nsw.gov.au/pages/terms) | allowed | closed paths not read | 2026-12-22 |
| `www.outlookindia.com` | Outlook, magazine | search and some sponsored paths closed | none found | allowed | facts only | 2026-12-23 |
| `www.outlooktraveller.com` | Outlook Publishing (India) Private Limited | allows Anthropic agents by name (`User-agent: Claude-Web` / `Allow: /`) | [bar copying](https://www.outlooktraveller.com/terms-and-conditions): "The visitor shall not alter, modify, de-compile, dis-assemble, copy, reproduce, republish". Silent on robots and AI | allowed | names only recorded | 2026-10-24 |
| `outrageousfishing.co.za` | Outrageous Fishing | open | none found | allowed | robots.txt | 2026-12-23 |
| `ovalordotempo.pt` | Grupo O Valor do Tempo; `abrasileira.pt` leads to it | not decisive | bar any automatic means | refused | the terms | 2026-12-24 |
| `overpass-api.de` | FOSSGIS e.V. (Overpass API) | `/api/` and `/munin/` closed to every agent | not read | refused | `robots.txt` closes `/api/`, the only path that answers with data; nothing of it read | 2026-10-26 |
| `owen.org` | Owen Barder's blog | open | none found | allowed | — | 2026-12-23 |
| `oxfordartfactory.com` | Oxford Art Factory | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `ozcf.co.za` | Oranjezicht City Farm | open | none found | allowed | no terms found | 2026-12-23 |
| `ozjetboating.com.au` | Oz Jet Boating | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `www.paarlwine.co.za` | Paarl Wine Route | open | only a privacy page | allowed | robots.txt; nothing used | 2026-12-23 |
| `pack-lightly.com` | Pack Lightly, a travel guide | service paths closed | a privacy page with no rule for readers | allowed | nothing refuses; facts only | 2026-12-24 |
| `www.paddingtonmarkets.com.au` | Paddington Markets | some paths closed; content signals `search=yes, ai-input=yes, ai-train=yes` | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.paddysmarkets.com.au` | Paddy's Markets | open | none on reading | allowed | nothing bars a reader | 2026-12-22 |
| `padraodosdescobrimentos.pt` | Monument to the Discoveries (EGEAC) | WordPress paths closed | [privacy and use](https://padraodosdescobrimentos.pt/termos), silent on reading | allowed | — | 2026-12-24 |
| `www.paju.go.kr` | City of Paju | closes listed folders | copyright policy, KOGL | allowed | pages outside the closed folders | 2026-12-24 |
| `www.palac-sztuki.krakow.pl` | Society of Friends of Fine Arts (Palace of Art, Matejko's manor) | everything closed to every agent but Googlebot | *not read* | refused | slip: five guessed terms addresses were asked for in the same loop as `robots.txt`, all 404, nothing used | 2026-12-24 |
| `palacemuseum.gov.et` | National Palace Museum | none (answers with an app page) | none linked | allowed | the page shows its text only by script; not a source | 2026-12-23 |
| `palacio.inba.gob.mx`, `museomuraldiegorivera.inba.gob.mx`, `mnsancarlos.inba.gob.mx` | INBAL | 403 | not read | refused | no page read | 2026-12-23 |
| `www.palaciomafra.gov.pt` | Palace of Mafra | not read | not read | refused | the TLS connection breaks; not worked around | 2026-12-24 |
| `www.palast.berlin` | Friedrichstadt-Palast | open to `*` | [silent on automated reading](https://www.palast.berlin/en/imprint/) | allowed | nothing bars reading | 2026-12-22 |
| `www.paleo.ru` | Paleontological Institute | some paths closed | silent on programs | allowed | — | 2026-12-23 |
| `palmbeachnews.com.au` | Palm Beach News | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `pan-african-music.com` | PAM | leads to `pam-magazine.com` | not read | not read | no page of it was needed | 2027-01-02 |
| `panarmenian.net` | PanARMENIAN.Net | redirects to `pan.am` | not read | refused | moved; the new address is not judged | 2026-12-24 |
| `www.pandeli.com.tr` | Pandeli, restaurant | none (404) | none linked | allowed | no robots file, nothing bars reading | 2026-12-23 |
| `pandokyerevan.com` | Pandok Yerevan, by its name | no answer in 25 seconds, with `www.` as without | not read | refused | did not answer on this day | 2026-12-24 |
| `www.panmuntour.go.kr` | Ministry of Unification | open | none found | allowed | a stub without content; not used | 2026-12-24 |
| `www.panonthenet.com` | When Steel Talks, Basement Recordings | none (404) | none found (404) | allowed | nothing bars reading; facts only | 2027-01-02 |
| `panorama.am` | Panorama.am | open | a line under its pages: no use without a link | allowed | facts only | 2026-12-24 |
| `www.panorama.it` | Panorama (Mondadori) | open | [Note legali](https://www.panorama.it/note-legali): reserves text-and-data mining ("È vietata qualsiasi attività di TDM non espressamente autorizzata") | refused | reserves text-and-data mining. The page was fetched BEFORE the terms were checked (a procedural error), then refused on its terms; nothing of it is counted | 2026-12-16 |
| `panoramapunkt.de` | Panorama Punkt GmbH | open to `*` | [bar copying of its contents](https://panoramapunkt.de/en/imprint/), silent on automated reading | allowed | facts are taken, no text or picture | 2026-12-22 |
| `www.panoramikmuze.com` | Kültür AŞ, the municipality of Istanbul | open | none linked | allowed | nothing bars reading | 2026-12-23 |
| `www.panteaonacional.gov.pt` | National Pantheon (Museus e Monumentos de Portugal) | open | none found | allowed | — | 2026-12-24 |
| `www.pantrinbago.co.tt` | Pan Trinbago | system paths and `/images/` closed | none found (404) | allowed | closed paths not read | 2027-01-02 |
| `www.pap.pl` | Polish Press Agency | `Claude-User` closed save `/mediaroom`; headers `tdm-reservation: 1`, `noai` | *not read* | refused | its `robots.txt` and its reservation of text and data mining | 2026-12-24 |
| `www.papalote.org.mx` | Papalote Museo del Niño | empty | bar copying, silent on automated reading | allowed | facts only | 2026-12-23 |
| `papwildfowltrust.org` | Pointe-à-Pierre Wild Fowl Trust | 403, a check for a browser | not read | refused | `robots.txt` answers 403 | 2027-01-02 |
| `www.paradergi.com.tr` | Para, magazine | some paths closed | [bar copying](https://www.paradergi.com.tr/kunye) | allowed | a bar on copying is no bar on reading; facts only; closed paths not read | 2026-12-23 |
| `parajanovmuseum.am` | Sergei Parajanov Museum | open | terms of the shop: no reproduction without permission; silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.paramountcoffeeproject.com.au` | Paramount Coffee Project | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.parapax.co.za` | Parapax Paragliding | names many AI crawlers in the group that closes only technical paths | none found | allowed | the home page is open | 2026-12-23 |
| `park.sokolniki.com` | Sokolniki Park | not reached | not read | refused | unreachable: its certificate is another host's | 2026-12-23 |
| `parkgorkogo.ru` | Gorky Park, Moscow | `/wp-admin/` closed (the file is served with status 404) | none on programs | allowed | `www.park-gorkogo.ru` leads to it | 2026-12-23 |
| `parks.qld.gov.au` | Queensland Department of Environment (Queensland National Parks) | answers a challenge page | not read | refused | `robots.txt` answers a Cloudflare challenge (403); nothing of it read | 2026-10-26 |
| `parks.seoul.go.kr` | Seoul Metropolitan Government, parks | read | no term against programs | allowed | news pages are readable, most others need scripts | 2026-12-24 |
| `parksokolniki.mos.ru` | Moscow city bodies | no answer | not read | refused | unreachable: timed out or refused the connection | 2026-12-23 |
| `www.parlamento.pt` | Assembly of the Republic | 403 | not read | refused | its door | 2026-12-24 |
| `www.parliament.gov.za` | Parliament of the Republic of South Africa | open | [Disclaimer](https://www.parliament.gov.za/disclaimer) | allowed | copying for non-commercial reference is allowed | 2026-12-23 |
| `www.parliamentmuseum.org` | Parliament Museum | no answer | not read | refused | the name does not resolve | 2026-12-23 |
| `www.parnell.net.nz` | Parnell Business Association | some paths closed | a privacy policy only | allowed | nothing refuses | 2026-12-23 |
| `www.parquecondor.com` | Parque Cóndor, Otavalo | some paths closed (WordPress service paths) | [privacy policy only, silent on automated reading](https://www.parquecondor.com/politica-de-privacidad/) | allowed | closed paths not read | 2027-01-02 |
| `parquelamexicana.mx` | Parque La Mexicana | open | silent on automated reading | allowed | | 2026-12-23 |
| `www.parquesdesintra.pt` | Parques de Sintra – Monte da Lua | only `?page=2` to `6` closed | privacy policy and conditions of sale, silent on programs | allowed | open to agents | 2026-12-24 |
| `www.parramattahistorical.org.au` | Parramatta and District Historical Society | none (404) | no terms found | allowed | — | 2026-12-22 |
| `www.parreirinhadealfama.com` | Parreirinha de Alfama | none (404) | none linked | allowed | the home page was opened once to look for terms | 2026-12-24 |
| `partcours.art` | Partcours | `/wp-admin/` closed | none found; `/charte/` is empty | allowed | nothing refuses | 2026-12-24 |
| `www.partir.com` | Dreamware SAS, Lyon (Partir.com) | some paths closed (search, booking, photo and several destination and `que-voir-que-faire` paths); no Anthropic agent named | [bar copying](https://www.partir.com/mention/): "toute utilisation, reproduction partielle ou intégrale, représentation, modification, distribution de ces éléments" for non-private ends "est interdite sans l'accord préalable exprès de son propriétaire"; silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; closed paths not read | 2026-12-18 |
| `www.pasarsukawati.com` | the Sukawati art market | unreachable (no answer) | not read | refused | unreachable; to be read again | 2026-12-22 |
| `passagerock.co.nz` | Passage Rock Wines | shop paths closed | silent on automated reading | allowed | closed paths not read | 2026-12-23 |
| `pasteisdebelem.pt` | Pastéis de Belém | open; a delay of 20 s | [privacy policy](https://pasteisdebelem.pt/politica-de-privacidade) only | allowed | one request in 20 s | 2026-12-24 |
| `www.pastemagazine.com` | Paste Media Group | some paths closed (`/wp-content/uploads/wpforms/`) | [copyright notice](https://www.pastemagazine.com/copyright) and [AI policy](https://www.pastemagazine.com/ai-policy) (on its own authorship only); silent on robots, scraping and AI reading | allowed | — | 2026-10-24 |
| `www.patrimoniocultural.gob.cl` | Servicio Nacional del Patrimonio Cultural (Chile) | some paths closed (Drupal's default, `/search`) | bar commercial copying: "se prohíbe su uso indebido y reproducción con fines comerciales sin previa autorización"; silent on robots, mining and AI | allowed | closed paths not read: a bar on copying is no bar on reading | 2026-12-13 |
| `www.patrimoniocultural.gob.ec` | Instituto Nacional de Patrimonio Cultural, Ecuador | some paths closed (`/wp-admin/`) | no terms page linked | allowed | closed paths not read | 2027-01-02 |
| `www.patrimoniocultural.gov.pt` | Património Cultural, state institute | WordPress paths closed | not read | refused | its pages answer 403 | 2026-12-24 |
| `www.pattayamail.com` | Pattaya Mail | open | no terms linked from the home page | allowed | facts only | 2026-12-24 |
| `www.pavconhecimento.pt` | Pavilhão do Conhecimento, Ciência Viva | open | [Ciência Viva's terms](https://www.cienciaviva.pt/sobre/termos-de-utilizacao), no bar | allowed | facts only | 2026-12-24 |
| `www.pbs.org` | PBS (American Experience) | some paths closed, `Crawl-delay: 1`; no Anthropic group | [terms](https://www.pbs.org/about/about-pbs/terms-of-use/): no clause found | allowed | closed paths not read | 2026-12-16 |
| `pe.usembassy.gov` | US Embassy in Peru | 403 | — | refused | not read | 2026-12-21 |
| `www.peakbagger.com` | Peakbagger.com | answers 403 (an unavailable file) | not read | refused | every page fetched answers 403: `robots.txt` and the home page | 2026-10-25 |
| `pearlingpath.bh` | Bahrain Authority for Culture and Antiquities (Pearling Path site administration) | open, `Crawl-Delay: 20` | no terms page linked (cookie notice links a plugin's default legal page) | allowed | one page at a time, at least 20 seconds apart | 2026-10-26 |
| `www.pedromoncayo.gob.ec` | GAD Municipal de Pedro Moncayo | refuses the connection | not read | refused | its robots file cannot be reached | 2027-01-02 |
| `peking.bjd.com.cn` | Beijing Daily | none (404) | [as `news.bjd.com.cn`](https://www.bjd.com.cn/common/about.html?name=版权声明) | allowed | facts only | 2026-12-24 |
| `www.penang-traveltips.com` | Timothy Tye | open | [allow citing with a link, bar copying word for word](https://www.penang-traveltips.com/terms-and-condition.htm) | allowed | facts only; one page read | 2026-12-24 |
| `penglipuran.com` | the tourist village of Penglipuran | open to `*`, `Content-Signal: ai-train=no`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` closed | none seen | allowed | refuses training, not reading; the home page read | 2026-12-22 |
| `www.peninsula.com` | The Peninsula Hotels (HSH) | some paths closed | [bar reproduction](https://www.peninsula.com/en/global-pages/website-conditions-of-use), silent on programs | allowed | facts only | 2026-12-24 |
| `www.penn.museum` | Penn Museum | `ClaudeBot`, `Claude-Web`, `anthropic-ai` under `Disallow: /`; `*` open | [silent on automated reading](https://www.penn.museum/about/statements-and-policies/terms-and-conditions); restricts commercial use of collection images | allowed | a refusal of training refuses no reading (#2012) | 2026-10-25 |
| `www.penrithcity.nsw.gov.au` | Penrith City Council | some paths closed | [no commercial reproduction, silent on automated reading](https://www.penrithcity.nsw.gov.au/disclaimer) | allowed | closed paths not read | 2026-12-22 |
| `www.peoplenews.tw` | People News (民報), Taiwan | open; `ClaudeBot` slowed, not barred | [copyright statement](https://www.peoplenews.tw/%e7%89%88%e6%ac%8a%e8%81%b2%e6%98%8e): bars copying, silent on programs | allowed | facts only | 2027-01-02 |
| `www.peramuseum.org` | Pera Museum | some paths closed; `Content-Signal: ai-train=no, use=reference`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | not read (the Terms of Use link answers 404) | allowed | judged on `robots.txt`, which refuses only training; closed paths not read | 2026-12-22 |
| `perapalace.com` | Pera Palace Hotel | some paths closed | [silent on automated reading](https://perapalace.com/en/terms-and-conditions-of-use/) | allowed | closed paths not read | 2026-12-22 |
| `perch-proshyan.mus.am` | Perch Proshyan House-Museum | not read: the certificate has expired | not read | refused | a certificate that fails is not worked around | 2026-12-24 |
| `www.periodicocubano.com` | Periódico Cubano | `ClaudeBot` let in by name | [bar scraping, bar automated copying](https://www.periodicocubano.com/terminos-y-condiciones/) | refused | the terms | 2026-12-24 |
| `perraultarchitecture.com` | Dominique Perrault Architecture | 403 | not readable | refused | - | 2026-12-24 |
| `www.persee.fr` | Persée | closed to `*` | not read | refused | its `robots.txt` | 2026-12-24 |
| `peru.info` | PromPerú (Marca Perú) | open | [silent on automated reading](https://peru.info/es-pe/terminos-y-condiciones) | allowed | — | 2026-10-02 |
| `www.peru.travel` | PromPerú (Comisión de Promoción del Perú para la Exportación y el Turismo) | open | [silent on automated reading](https://www.peru.travel/en/terms-and-conditions) | allowed | — | 2026-10-02 |
| `www.perurail.com` | PeruRail S.A. | some paths closed (`/wp-admin/`, `/feed/`, `/author/` and others) | [silent on automated reading](https://www.perurail.com/terms-of-use/); the content is PeruRail's property | allowed | facts, not text; closed paths not read | 2026-12-21 |
| `www.peterfraenkel.co.uk` | Peter Fraenkel, a traveller's memoirs | only `/wp-admin/` closed | none found | allowed | facts only | 2026-12-24 |
| `peterhofmuseum.ru` | ГМЗ «Петергоф» (State Museum-Reserve Peterhof) | open, `Crawl-delay: 5` | no terms page; the footer bars copying: «Использование материалов ГМЗ «Петергоф» разрешено только с предварительного согласия правообладателей» | allowed | a few pages, one at a time, one per 5 s: a bar on copying is no bar on reading | 2026-12-13 |
| `www.petitfute.co.uk` | Petit Futé, a guide in English | 403 | not reached | refused | the site turns the request away | 2026-12-24 |
| `www.petitfute.com` | — | some paths closed | no terms page linked | refused | pages answer 403 to the fetch tool | 2026-10-02 |
| `www.pfcamp.com` | Petite France | - | - | refused | the certificate does not match the host | 2026-12-24 |
| `www.pgm.org.cn` | Prince Kung's Palace Museum | none (answers with the home page) | [ask for author and source to be named, bar altering, silent on automated reading](https://www.pgm.org.cn/pgm/bottom/201912/c3fb4047864a4dc885ed7dc9f300dfe7.shtml) | allowed | facts only | 2026-12-24 |
| `www.phaidon.com` | Phaidon Press | open | [bar mining](https://www.phaidon.com/en-us/policies/terms-of-service): prohibited is "any use of data mining, robots, or similar data gathering and extraction tools" | refused | terms bar robots and mining; nothing of it read | 2026-10-24 |
| `www.pharaonicvillage.com` | Pharaonic Village | answered 403 with a challenge | not read | refused | — | 2026-12-22 |
| `www.pharedesmamelles.com` | Phare des Mamelles | some paths closed | none found | allowed | nothing refuses | 2026-12-24 |
| `www.pharedesmamelles.sn` | Phare des Mamelles | some paths closed | none found | allowed | nothing refuses | 2026-12-24 |
| `www.phetchaburicity.go.th` | Phetchaburi town | 404 | not read | not used | no page was read | 2026-12-24 |
| `www.phuket101.net` | Phuket 101 | open to `*` | [bar automated scripts and scraping](https://www.phuket101.net/terms-and-conditions/) | refused | terms; nothing read | 2026-12-24 |
| `www.phyathaipalace.org` | - | - | - | refused | the certificate is for another name | 2026-12-24 |
| `pib.gov.in` | Press Information Bureau, India | answers 403 | not read | refused | turns programs away | 2026-12-23 |
| `www.pichincha.gob.ec` | Prefectura de Pichincha | times out | not read | refused | its robots file cannot be reached | 2027-01-02 |
| `pichinchaesturismo.com` | Prefectura de Pichincha, tourism guide | `Content-Signal: search=yes, ai-train=no, ai-input=yes`; names `Claude-User` and lets it in; service paths closed | no terms page linked | allowed | closed paths not read | 2027-01-02 |
| `www.pieskowaskala.eu` | Pieskowa Skała Castle (Wawel Royal Castle) | certificate not verifiable | *not read* | refused | failing certificate; use `wawel.krakow.pl` and `opn.gov.pl` | 2026-12-24 |
| `www.piha.co.nz` | the site of the village of Piha | open | no terms page found | allowed | old posts, each with its date | 2026-12-23 |
| `pihasurfacademy.com` | Piha Surf Academy | some paths closed | booking terms, silent on automated reading | allowed | closed paths not read | 2026-12-23 |
| `pinotage.co.za` | Pinotage Association | open | only a privacy page | allowed | robots.txt | 2026-12-23 |
| `piriquita.pt` | Casa Piriquita | the shop's system paths closed; its comments ask an assistant to have its user install a file of shop.com | silent on programs | allowed | the comment not followed | 2026-12-24 |
| `piscesdivers.co.za` | Pisces Divers | open | [Disclaimer](https://piscesdivers.co.za/website-disclaimer/) | allowed | read: no ban on programs | 2026-12-23 |
| `www.pittwateronlinenews.com` | Pittwater Online News | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `piwnicapodbaranami.pl` | Piwnica pod Baranami | a few query addresses closed | *not read*: the linked terms page answers 404 | allowed | judged on `robots.txt`; a slow, unsteady site | 2026-12-24 |
| `pixels-memories.blogspot.com` | Pixelated Memories, a blog | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `pkl.gov.taipei` | Parks and Street Lights Office, Taipei City Government | none (404) | open data declaration, linked in its footer, as above | allowed | its declaration | 2027-01-02 |
| `www.pku.edu.cn` | Peking University | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `pl.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open; a few pages, one at a time; closed paths not read | 2026-10-26 |
| `place.qyer.com` | Qyer (穷游) | unreachable (503) | not read | refused | `robots.txt` unreachable, read as a complete disallow (RFC 9309 § 2.3.1.4) | 2026-10-24 |
| `placedusouvenir.sn` | Place du Souvenir Africain | some paths closed | none found | allowed | nothing refuses | 2026-12-24 |
| `www.planalto.gov.br` | Presidência da República | none (404) | not read | allowed | — | 2026-12-13 |
| `www.planetarium-moscow.ru` | Moscow Planetarium | every `?`, `/en` and `.pdf` closed | none on programs | allowed | closed paths not read | 2026-12-23 |
| `planetariumcusco.com` | Planetarium Cusco | open | no terms page linked | allowed | — | 2026-12-21 |
| `www.planetware.com` | Static Media (PlanetWare) | open (`User-agent: *` closes `/wp-admin/`, `/wp-includes/`, `/*?*ajax=`) | [silent on automated reading](https://www.static.com/terms) | allowed | the terms its pages link to (Static Media's) contain no clause on robots, scraping, crawling, mining or AI | 2026-10-24 |
| `www.planning.data.gov.uk` | Ministry of Housing, Communities and Local Government | some paths closed (`/fact`); a `GPTBot`/`ClaudeBot` group also closes `/entity/?`, a refusal of training | [silent on automated reading](https://www.planning.data.gov.uk/terms-and-conditions); content under the Open Government Licence | allowed | closed paths not read | 2026-12-13 |
| `plaszow.org` | KL Plaszow Museum | none (404) | [visiting rules](https://plaszow.org/dla-zwiedzajacych/zasady-zwiedzania), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `www.platinumfashionmall.com` | The Platinum Group | open, delay 10 s | privacy only | allowed | facts only, at its pace | 2026-12-24 |
| `platinumlist.net` | Platinumlist | redirects without end | not read | refused | — | 2026-12-22 |
| `playbillvenues.com.au` | Playbill Venues | some paths closed; a delay of 10 s | none on reading | allowed | closed paths not read | 2026-12-22 |
| `www.pleasureethiopia.com` | Pleasure Ethiopia Tours | some paths closed | only a privacy policy | allowed | — | 2026-12-23 |
| `www.plenglish.com` | Prensa Latina, the English edition | none (404) | none linked from the home page | allowed | replaces the register's line of 2026-12-23, which has the terms as still owed | 2026-12-24 |
| `pmc.ncbi.nlm.nih.gov` | US National Library of Medicine | `/articles/` open, `Crawl-delay: 1` | the articles used are CC BY | allowed | two open-access articles, one request a second | 2026-12-23 |
| `pmg.org.za` | Parliamentary Monitoring Group | open | [Disclaimer and copyright](https://pmg.org.za/page/disclaimer-copyright) | allowed | read: no ban on programs, content under CC BY 3.0 ZA | 2026-12-23 |
| `www.pmindia.gov.in` | Prime Minister's Office, India | answers 403 | not read | refused | turns programs away | 2026-12-23 |
| `pmml.nic.in` | Prime Ministers' Museum and Library | no answer | not read | refused | timed out | 2026-12-23 |
| `pmn.co.nz` | Pacific Media Network | none (404) | not looked for | not read | nothing refuses | 2026-12-24 |
| `www.pmq.com` | PMQ Pizza Magazine | open | did not answer in time | not read | slow, and not needed | 2027-01-02 |
| `pmsangrahalaya.gov.in` | Prime Ministers' Museum | refuses (403) | not read | refused | refuses programs; named as a website only | 2026-12-23 |
| `podmosk50.info` | Podmosk50, news | open | not read | not read | terms still owed; no page read | 2026-12-23 |
| `www.podziemiarynku.com` | Museum of Kraków (Rynek Underground) | no answer over https | no site of its own: http leads to `www.muzeumkrakowa.pl` | refused | https connection refused; use `muzeumkrakowa.pl` | 2026-12-24 |
| `pokrov-monastir.ru` | Intercession Convent | open | none linked | allowed | — | 2026-12-23 |
| `www.poland.travel` | Polish Tourism Organisation (Polska Organizacja Turystyczna; footer: "Copyright © 2023 Polish Tourism Organisation") | open (`User-agent: *` / `Disallow:`), to the fetch tool and to an ordinary client alike; no usage signal; `/.well-known/tdmrep.json` answers 500 | [silent on automated reading](https://www.poland.travel/en/rules-regulations/): nothing on robots, automated access, scraping, mining, AI or copying | allowed | — | 2026-11-04 |
| `policies.google.com` | Google, its terms | none (404) | the terms themselves | allowed | read for the line above | 2026-12-24 |
| `politica.expansion.mx` | Expansión | open | the same terms | refused | nothing read | 2026-12-23 |
| `polymus.ru` | Polytechnic Museum | some paths closed | silent on programs | allowed | — | 2026-12-23 |
| `www.polymuseum.com` | Poly Art Museum | no answer | not read | refused | its robots file could not be read | 2026-12-24 |
| `polytech.one` | Polytechnic Museum, its other site | no answer | not read | refused | — | 2026-12-23 |
| `pompeiisites.org` | Parco Archeologico di Pompei (Ministero della Cultura) | some paths closed (`/wp-json/`, a plugin file) | no terms page; [privacy policy](https://pompeiisites.org/en/privacy-policy/) only, silent on automated reading | allowed | closed paths not read | 2026-12-13 |
| `pontianak.go.id` | the city of Pontianak | none (404) | a copyright line and no terms | allowed | nothing refuses | 2026-12-24 |
| `pontianak.tribunnews.com` | Tribun Pontianak, a newspaper | allows `Claude-User` outside service paths | the home page answers 403 | refused | the site turns the request away | 2026-12-24 |
| `pontianakpost.jawapos.com` | Pontianak Post, a newspaper | service paths closed | a copyright line and no terms | allowed | nothing refuses | 2026-12-24 |
| `pontosj.pt` | Ponto SJ, the Portuguese Jesuits' magazine | open | a privacy page with no rule for readers | allowed | nothing refuses; facts only | 2026-12-24 |
| `portal.data.nsw.gov.au` | Government of New South Wales, map services | none (404) | not read | allowed | only the list of services read | 2026-12-23 |
| `portal.iphan.gov.br` | IPHAN | unreachable (the name does not resolve) | not read | refused | unreachable; to be read again | 2026-12-13 |
| `portal.spatial.nsw.gov.au` | NSW Spatial Services | none (404) | [CC BY 4.0 unless stated otherwise](https://portal.spatial.nsw.gov.au/portal/sharing/rest/content/items/10de9a9d0fa14463af77b4f3e18279a9/data) | allowed | documented map services | 2026-12-23 |
| `www.portalsaofrancisco.com.br` | Portal São Francisco | `ClaudeBot`, `anthropic-ai`, `Claude-Web` under `Disallow: /`, a refusal of training; `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`, a second `*` group closing WordPress paths; the same file through the fetch tool | no terms page linked (the privacy link points nowhere) | allowed | a refusal of training refuses no reading (#2012); its Ilha de Moçambique page repeats texts credited to almadeviajante.com and janelanaweb.com, and is counted once | 2026-12-18 |
| `www.portdakar.sn` |  | no answer | not read | refused | the host does not answer | 2026-12-24 |
| `www.porteno.com.au` | Porteno | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `portfoliocollection.com` | Portfolio Collection, a list of places to stay | open | read | allowed | facts only | 2026-12-24 |
| `www.portodelisboa.pt` | Port of Lisbon Authority | open | [privacy policy](https://www.portodelisboa.pt/politica-de-privacidade) only | allowed | — | 2026-12-24 |
| `portugal.gov.pt` | Government of Portugal | open | none answered at the usual addresses | allowed | one press release read | 2026-12-24 |
| `www.portugalresident.com` | Portugal Resident, newspaper | closes `Claude-User` | [terms](https://www.portugalresident.com/terms-conditions) | refused | its `robots.txt`; one page was read before this was seen, and is no source of any file | 2026-12-24 |
| `postal.pt` | Postal do Algarve, newspaper | open | [legal page](https://postal.pt/legal), silent on programs | allowed | facts only | 2026-12-24 |
| `www.posttoday.com` | Post Today (Thai daily) | open | none found from the front page | not used | no article read | 2026-12-24 |
| `www.potsdam.de` | Landeshauptstadt Potsdam | some paths closed | [silent on automated reading](https://www.potsdam.de/de/impressum) | allowed | closed paths not read | 2026-12-22 |
| `www.potsdamerplatz.de` | IMPPV Immobilien und Mobilien Potsdamer Platz Verwaltungs GmbH | open to `*` | [silent on automated reading](https://www.potsdamerplatz.de/en/imprint/) | allowed | nothing bars reading | 2026-12-22 |
| `powerhouse.com.au` | Powerhouse Museum | only `/studio/` closed | no terms page answers | allowed | — | 2026-12-22 |
| `www.prachachat.net` | Prachachat (Matichon) | WordPress admin closed | the group's privacy policy only | allowed | nothing read beyond it | 2026-12-24 |
| `prasartmuseum.org` | - | - | - | refused | the names do not resolve | 2026-12-24 |
| `www.pratergarten.de` | Prater Garten | open to `*` | [silent on automated reading](https://www.pratergarten.de/impressum) | allowed | nothing bars reading | 2026-12-22 |
| `pravenc.ru` | Orthodox Encyclopaedia | some paths closed | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `www.pref.kyoto.jp` | Kyoto Prefecture | none (404) | [silent on automated reading](https://www.pref.kyoto.jp/copyright.html) | allowed | no robots.txt; the copyright page bars reproduction beyond private use and quotation and says nothing of reading; three pages read once each | 2026-12-21 |
| `www.pref.nara.lg.jp` | Nara Prefecture | some paths closed (`/documents/22137/*`) | the link and copyright page bars copying, not reading | allowed | closed paths not read | 2026-12-21 |
| `www.pref.niigata.lg.jp` | Niigata Prefectural Government | none (the address answers an HTML page) | no terms page linked from the page read (copyright line and a user guide only) | allowed | — | 2026-10-26 |
| `www.prehistour.eu` | Prehistoric Rock Art Trails (CARP) | open (closes only `/wp-admin/`) | [bar copying](https://www.prehistour.eu/legal-notice/): reproduction or storage "requires the express consent of Prehistoric Rock Art Trails"; silent on robots, mining and AI | allowed | a bar on copying is no bar on reading | 2026-10-26 |
| `www.prensa-latina.cu` | Prensa Latina, news agency | some paths closed | none linked from the home page | allowed | closed paths not read | 2026-12-24 |
| `www.prensa.com` | Corporación La Prensa, S.A. (La Prensa, Panamá) | some paths closed (`/m/`, `/preview/`, `/pf/api/v3/*`, search); no Anthropic agent named; no usage signal | [not read](https://www.prensa.com/terminos_y_condiciones/): the page shows its heading and draws no text to the fetch tool | allowed | judged on `robots.txt` alone; closed paths not read | 2026-12-17 |
| `www.presidence.sn` | Présidence de la République | open | none found | allowed | its history page holds no text; nothing used but its address | 2026-12-24 |
| `presidencia.gob.do` | Presidency of the Dominican Republic | Drupal's system paths closed | none linked from the home page | allowed | facts only | 2026-12-24 |
| `www.presidencia.pt` | Presidency of the Republic | none (a page is served in its place) | [privacy policy](https://www.presidencia.pt/politica-de-privacidade) only | allowed | no fact taken | 2026-12-24 |
| `president.am` | Office of the President of Armenia | open | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `www.president.gov.tw` | Office of the President, Taiwan | open | [site policy](https://www.president.gov.tw/Page/744), with the government's open data announcement | allowed | its announcement | 2027-01-02 |
| `president.uz` | President of Uzbekistan | refused (403) | not read | refused | the site refuses programs | 2026-12-22 |
| `www.presidentofindia.gov.in` | President of India | refuses (403) | not read | refused | refuses programs, as does presidentofindia.nic.in | 2026-12-23 |
| `presovregion.travel` | Prešov Region (regional tourism portal) | some paths closed (`/wp-json/`, form uploads) | [silent on automated reading](https://presovregion.travel/en/mandatory-disclosure/) (imprint only) | allowed | closed paths not read | 2026-10-26 |
| `www.press.et` | Ethiopian Press Agency | none (empty) | not read | not read | its pages answer 404 | 2026-12-23 |
| `www.pressafrik.com` |  | read | not read | not read | only robots.txt read; no page opened | 2026-12-24 |
| `primeminister.am` | Office of the Prime Minister of Armenia | open | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `www.primicias.ec` | Primicias, Ecuador | open, save for a list of download tools | [privacy notice only, silent on automated reading](https://www.primicias.ec/usuario/aviso-de-privacidad/) | allowed | — | 2027-01-02 |
| `privatetourscapetown.com` | Private Tours Cape Town, a tour firm | open; AI search agents allowed by name | read: of bookings | allowed | facts only | 2026-12-24 |
| `prorus.ru` | news; a guide | a web page in place of the file | not read | refused | — | 2026-12-23 |
| `www.protectedplanet.net` | UNEP-WCMC and IUCN (Protected Planet) | some paths closed | [silent on automated reading](https://www.protectedplanet.net/en/legal) | allowed | closed paths not read; the terms limit what may be done with the data (no redistribution, no sub-licensing), which `docs/sources/global/wdpa-protected-planet.md` records | 2026-10-25 |
| `pt.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open; a few pages, one at a time; closed paths not read | 2026-10-26 |
| `publ.icomos.org` | International Council on Monuments and Sites (ICOMOS), PUBLICOMOS | none | [silent on automated reading](https://publ.icomos.org/publicomos/jlbSai?html=Pag&page=Cgu/Aff&title=Conditions%20d'utilisation) | allowed | the record page states the file's licence, CC BY-NC-ND | 2026-10-24 |
| `publicdelivery.org` | Public Delivery | `ClaudeBot`, `GPTBot` and others under `Disallow: /`; `*` some paths closed; Content-Signal search=yes, ai-train=no | no terms page found | allowed | a refusal of training refuses no reading | 2026-12-23 |
| `www.publico.pt` | Público (Lisbon daily) | answers 403 to an ordinary client and to the fetch tool | not read | refused | the article page tried answers 403 to the fetch tool, as does `robots.txt`; nothing of it read | 2026-12-18 |
| `www.publimetro.com.mx` | Publimetro | `Claude-User` open; closed to ClaudeBot, GPTBot and others, "sin acuerdo comercial" | not found | refused | it closes AI and dataset use without an agreement; one page was read before this was seen and is no source | 2026-12-23 |
| `pubtic.com.au` | PubTIC | open | [silent on automated reading](https://pubtic.com.au/category/legal/) | allowed | — | 2026-12-22 |
| `puhoiheritagemuseum.co.nz` | Puhoi Heritage Museum | one technical path closed | none on the site | allowed | home page opened for the footer | 2026-12-24 |
| `pujol.com.mx`, `www.pujol.com.mx` | Pujol | answers 429 | not read | refused | the address stands in the file as the house's own; no page read | 2026-12-23 |
| `pumas.mx` | Club Universidad Nacional | none (404) | only a privacy notice | allowed | | 2026-12-23 |
| `pumphouse-sydney.com.au` | Pumphouse Sydney | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.pumphousesydney.com.au` | the business of that name | no answer | not read | not read | the address does not answer | 2026-12-22 |
| `puntacanatravelblog.com` | Punta Cana Travel Blog | only `/wp-admin/` closed | only a [privacy policy](https://www.puntacanatravelblog.com/privacy-policy/) | allowed | facts only | 2026-12-24 |
| `www.puppetchina.com` | China Puppet Art Theatre | no answer | not read | refused | its robots file could not be read | 2026-12-24 |
| `pureniletours.com` | Pure Nile Tours | open, `ClaudeBot` and `Claude-SearchBot` allowed by name | [silent on automated reading](https://pureniletours.com/terms-and-conditions/) | allowed | a tour seller's guide, dated pages of 2026 | 2026-12-22 |
| `purl.stanford.edu` | Stanford University | open | per record; the three read are CC BY-NC-ND | allowed | three records read | 2026-12-23 |
| `pushkinmuseum.art` | Pushkin Museum of Fine Arts | some paths closed | `/usage_policy/`: up to 500 characters of text with a link | allowed | facts only, no text taken over | 2026-12-23 |
| `www.pushkinmuseum.ru` | State Pushkin Museum | some paths closed | `/polzovatelskoe-soglashenie/`, silent on programs | allowed | closed paths not read | 2026-12-23 |
| `www.pwpla.com` | PWP Landscape Architecture | closed to `ClaudeBot` and `anthropic-ai`, open to others | none found | allowed | the robots refused are those of training | 2026-12-22 |
| `www.pylonlookout.com.au` | the old address of the Pylon Lookout | open to programs that read; those that train models are refused | those of `www.bridgemuseum.com.au`, where every page leads | allowed | only the redirect is there | 2026-12-22 |
| `qahana.am` | Araratian Pontifical Diocese (qahana.am) | reading open; `Content-Signal: ai-train=no`; closed to training robots | the terms link in its footer answers 404 | allowed | facts only | 2026-12-24 |
| `www.qingdongling.com` | Eastern Qing Tombs | no answer | not read | refused | its robots file could not be read | 2026-12-24 |
| `qpcc.com` | Queen's Park Cricket Club | `/wp-admin/` closed | none found: the footer's links lead nowhere | allowed | closed paths not read | 2027-01-02 |
| `www.qstation.com.au` | Q Station | some paths closed; a delay of 3 s | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `qstation.com.au` | Q Station | the calendar and `?` paths closed; `Crawl-delay: 3` | no terms found | allowed | closed paths not read; one page in three seconds | 2026-12-22 |
| `www.quanjude.com.cn` | Quanjude | answers with the home page, no rules | none linked | allowed | facts only | 2026-12-24 |
| `quantocustaviajar.com` | Quanto Custa Viajar | open (`Disallow:` empty) | [silent on automated reading](https://quantocustaviajar.com/termos-de-servico/) (a joining term and privacy notice only) | allowed | — | 2026-10-24 |
| `www.queengallery.org` | not read | leads to a site of football streams | not read | refused | no longer the Queen's Gallery's; never to be linked | 2026-12-24 |
| `quintonil.com` | Quintonil | open; `Content-Signal: search=yes, ai-train=no, use=reference` | only a privacy notice | allowed | read for facts, named as the source | 2026-12-23 |
| `www.quito-turismo.gob.ec` | Quito Turismo (the city's tourism company, institutional site) | open (`Allow: /`) | not read | allowed | nothing of it counted: the one page read (`/news/los-10-lugares-que-tienes-que-visitar-en-quito/`) served a gambling advertisement instead of the article | 2026-11-04 |
| `www.quito.gob.ec` | Municipio de Quito | its address answers with the home page, a file with no rules | not read | refused | the bare address fails its certificate, and no terms page was reached | 2027-01-02 |
| `quitocultura.info` | not the city's any more | sends robots.txt to another host | not read | refused | in January 2027 the address leads to a sushi restaurant's site; visitquito.ec still names it | 2027-01-02 |
| `www.quitoinforma.gob.ec` | Municipio de Quito, news service | some paths closed, `Crawl-delay: 10` | no terms page linked | allowed | one page every ten seconds | 2027-01-02 |
| `quitotourbus.com` | Quito Tour Bus | `anthropic-ai` and `Claude-Web` named with other AI crawlers; `*` has `Allow: /`, a delay of 2 seconds | [silent on automated reading](https://quitotourbus.com/terminos-y-condiciones) | allowed | the delay is kept | 2027-01-02 |
| `quitozoo.org` | Fundación Zoológica del Ecuador, the zoo's earlier site | open | not read | not read | the newer site is used in its place | 2027-01-02 |
| `www.qvb.com.au` | Queen Victoria Building | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `r.visitbeijing.com.cn` | Beijing Municipal Bureau of Culture and Tourism | open | no terms page linked | allowed | its certificate expired in December 2026: not read again until it is renewed | 2026-12-24 |
| `www.racingnsw.com.au` | Racing NSW | does not bar `Claude-User` from what was read | bar copying, not reading | allowed | — | 2026-12-22 |
| `www.radarturkiye.com` | Kültür AŞ, the municipality of Istanbul | some paths closed | [bar copying](https://www.radarturkiye.com/uyelik-sozlesmesi) | allowed | a bar on copying is no bar on reading; facts only; closed paths not read | 2026-12-23 |
| `www.radio26.cu` | Radio 26, station of Matanzas | `/wp-admin/` closed | none linked from the home page | allowed | closed path not read | 2026-12-24 |
| `radiokrakow.pl` | Radio Kraków | admin and sign-in paths closed | [privacy page](https://radiokrakow.pl/polityka-prywatnosci), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `www.radiorebelde.cu` | Radio Rebelde | some paths closed | none linked from the home page | allowed | closed paths not read | 2026-12-24 |
| `www.radioreloj.cu` | Radio Reloj | open | none linked from the home page | allowed | — | 2026-12-24 |
| `www.radisson-cruise.ru` | Radisson Royal river fleet, Moscow | some paths closed | `/rules/` read: none on programs | allowed | addresses need the last slash | 2026-12-23 |
| `www.radissonhotels.com` | Radisson | answers 403 | not read | refused | the site refuses programs | 2026-12-23 |
| `www.ragtrader.com.au` | Ragtrader | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `rah.ru` | Russian Academy of Arts | some paths closed | silent on programs | allowed | `www.rah.ru` does not resolve | 2026-12-23 |
| `www.railway.co.th` | State Railway of Thailand | times out | not read | refused | cannot be read | 2026-12-24 |
| `rainbowsend.co.nz` | Rainbow's End | only `/craft/` closed | conditions of entry, silent on automated reading | allowed | nothing refuses | 2026-12-24 |
| `www.rainbowtours.co.uk` | Rainbow Tours | some paths closed | only booking conditions (PDF), not read | allowed | facts only | 2026-12-23 |
| `rajadamnern.com` | Rajadamnern Stadium | open, delay of 10 seconds | privacy notice only | allowed | facts only | 2026-12-24 |
| `rajghat.gov.in` | Raj Ghat Samadhi Committee | open | no terms page found | allowed | one page, "Coming Soon" | 2026-12-23 |
| `ramaarya.blog` | a traveller's blog | open (WordPress default) | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.ramadaaddis.com` | Ramada Addis | open | none linked | allowed | — | 2026-12-23 |
| `ranasafvi.com` | Rana Safvi, blog | open but for the admin | none linked | allowed | one page read, on Shirin Bika Aga's mausoleum | 2026-12-22 |
| `www.randwick.nsw.gov.au` | Randwick City Council | 403 | not read | refused | `robots.txt` itself answers 403 or a challenge | 2026-12-22 |
| `www.rangitoto.org` | Rangitoto Island Historic Conservation Trust | the admin path only is closed | none linked | allowed | judged on robots.txt | 2026-12-23 |
| `www.ranker.com` | Ranker, Inc. | a `Claude-User` group leaves `/` open; `anthropic-ai`, `ClaudeBot` under `Disallow: /` | not read | refused | the home page and the terms answer 401 to the fetch tool; nothing of it read | 2026-10-25 |
| `rashtraparv.mod.gov.in` | national festivals, Ministry of Defence | refuses (403) | not read | refused | answers 403 to programs | 2026-12-23 |
| `rashtrapatibhavan.gov.in` | President's Secretariat, main site | refuses (403) | not read | refused | answers 403 to programs; `visit.rashtrapatibhavan.gov.in` is open | 2026-12-23 |
| `raw.githubusercontent.com` | GitHub | none (404) | not read | allowed | files of the repositories read | 2026-12-23 |
| `www.razon.com.mx` | La Razón de México | closes /pf/api/v3/ and /buscador/ | privacy notice only | allowed | facts only | 2026-12-23 |
| `www.rbb24.de` | Rundfunk Berlin-Brandenburg | closed to `claudebot` by name; system paths closed to `*` | [silent on automated reading](https://www.rbb-online.de/impressum/) | allowed | a group naming only `claudebot` refuses training, no reading; used in no file | 2026-12-22 |
| `rcdb.com` | Roller Coaster DataBase (Duane Marden) | open | [bar using the content to build other databases without written permission](https://rcdb.com/tou.htm) | refused | the terms; one page, of Yoshlik park, was opened before they were read, nothing of it is counted and the copy is deleted | 2026-12-22 |
| `rci.fm` | RCI, the radio of Guadeloupe and Martinique | open to `ClaudeBot`, delay of 30; paging paths closed | [privacy page only](https://rci.fm/politique-de-confidentialite) | allowed | no terms of use found; no article read | 2026-12-24 |
| `www.re-thinkingthefuture.com` | Rethinking The Future | a page answers 403 | not read | refused | the site refuses programs | 2026-12-23 |
| `www.readersdigest.com.au` | Reader's Digest (Australia) | open (`Disallow:` empty) | [bar copying](https://www.readersdigest.com.au/terms-of-use): "You must not modify, copy, reproduce, republish, frame, upload to a third party, communicate to the public, transmit or distribute in any way any of the Content". Silent on robots, scraping and AI | allowed | a bar on copying is no bar on reading; names only recorded | 2026-10-24 |
| `www.realestatesource.com.au` | Realestatesource | some paths closed; a delay of 10 s | [personal use; no copying](https://www.realestatesource.com.au/terms-and-conditions/) | allowed | closed paths not read | 2026-12-22 |
| `recreation.forest.gov.tw` | Forestry and Nature Conservation Agency, Taiwan: recreation | open (one rule, for `facebookexternalhit`, allows all) | [privacy notice](https://recreation.forest.gov.tw/Index/Privacy), silent on programs; the declaration of `www.forest.gov.tw` | allowed | facts only | 2027-01-02 |
| `recreational-agriculture.gov.taipei` | Taipei City agriculture pages, Department of Economic Development | none (an error page) | the city's open data declaration, as `www.gov.taipei` | allowed | nothing refuses; facts only | 2027-01-02 |
| `www.redgategallery.com` | Red Gate Gallery | not read | not read | refused | the certificate is of another name | 2026-12-24 |
| `www.redhouse.taipei` | The Red House, of the Taipei Culture Foundation | none (404) | none linked on the home page | allowed | nothing refuses; facts only | 2027-01-02 |
| `www.redoct.msk.ru` | a site on Krasny Oktyabr | content signals of Cloudflare | not read | not read | terms still owed; no page read | 2026-12-23 |
| `redok.ru` | Krasny Oktyabr business centre, Moscow | several `?` addresses closed | a footer lets its material be published with an active link | allowed | facts only, linked | 2026-12-23 |
| `www.regaleira.pt` | Quinta da Regaleira (Fundação Cultursintra) | no rules set | none found | allowed | facts only; the home page was opened to look for terms | 2026-12-24 |
| `regatta.org.nz` | Auckland Anniversary Regatta | open | no terms page found | allowed | nothing refuses | 2026-12-24 |
| `registon.uz` | Directorate of the Registan Ensemble, Samarkand | system directories closed | none linked | allowed | closed paths not read | 2026-12-22 |
| `www.reise-know-how.de` | Reise Know-How Verlag Peter Rump GmbH | open | [silent on automated reading](https://www.reise-know-how.de/de/impressum) | allowed | — | 2026-10-02 |
| `religionfacts.com` | ReligionFacts | `ClaudeBot`, `anthropic-ai` under `Disallow: /`; `*` open | no terms page linked (a privacy policy only) | allowed | a refusal of training refuses no reading (#2012) | 2026-10-25 |
| `religions.am` | religions.am | `*` under `Disallow: /` | not read | refused | closed to every agent not named | 2026-12-24 |
| `www.renown-travel.com` | Renown Travel | open | bar saving and copying | refused | terms | 2026-12-24 |
| `repatarmenia.org` | Repat Armenia Foundation | open | privacy page: silent on automated reading | allowed | facts only | 2026-12-24 |
| `reporterre.net` | Reporterre | answers 403 | not read | refused | a challenge to programs | 2026-12-24 |
| `repositorio-aberto.up.pt` | the open repository of the University of Porto | service paths closed | not found at the usual addresses | allowed | nothing refuses; facts only | 2026-12-24 |
| `repositorio.ulisboa.pt` | the repository of the University of Lisbon | `Claude-User` and `Claude-Code` in a group of AI fetchers under `Disallow: /` | not read | refused | its `robots.txt` closes the reading agent by name | 2026-12-24 |
| `repositorio.upt.pt` | the repository of Universidade Portucalense | service paths closed | not found at the usual addresses | allowed | nothing refuses; facts only | 2026-12-24 |
| `repositorioaberto.uab.pt` | the repository of Universidade Aberta | `Claude-User` and `Claude-Code` in a group of AI fetchers under `Disallow: /` | not read | refused | its `robots.txt` closes the reading agent by name | 2026-12-24 |
| `repositoriodigital.ohc.cu` | Oficina del Historiador de la Ciudad de La Habana, its digital repository | `/admin` and the search of items closed | none linked from the home page | allowed | closed paths not read | 2026-12-24 |
| `repository.essex.ac.uk` | University of Essex | `/cgi/` closed | none linked | allowed | closed path not read | 2026-12-23 |
| `repository.tudelft.nl` | TU Delft | some paths closed, `Crawl-delay: 20` | not read | not read | terms still owed; no page read | 2026-12-23 |
| `www.reptilepark.co.nz` | Ti Point Reptile Park | open | silent on programs | allowed | nothing refuses | 2026-12-24 |
| `www.reptilepark.com.au` | Australian Reptile Park | open | none found, a privacy page only | allowed | — | 2026-12-22 |
| `www.republicworld.com` | Republic World | open, ClaudeBot allowed | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `rescue.mia.gov.am` | Rescue Service, Ministry of Internal Affairs of Armenia | open | none found, in the usual addresses | allowed | facts only | 2026-12-24 |
| `research.unl.pt` | the research portal of Universidade Nova de Lisboa | 403, a challenge page | not reached | refused | the site turns the request away | 2026-12-24 |
| `www.reservedebandia.com` | Réserve de Bandia | delay of 60 seconds | not read | not read | only robots.txt read; its address only | 2026-12-24 |
| `resource.capetown.gov.za` | City of Cape Town, documents | timed out | not read | not read | no answer | 2026-12-23 |
| `www.responsibletravel.com` | Responsible Travel | open | bar scraping | refused | the terms | 2026-12-23 |
| `www.restauranteelcardenal.com` | El Cardenal | closes `?lightbox=`; `ai-input=yes` | none found | allowed | closed addresses not read | 2026-12-23 |
| `restoration.kuskovo.ru` | Ostankino and Kuskovo Museum-Reserve | open to `*` | none linked | allowed | the restoration site is drawn by script and gives no text | 2026-12-23 |
| `retreat.guru` | Retreat Guru, a booking site | search, login and booking paths closed; `ClaudeBot` allowed, `Crawl-delay: 30` | bar systems that send more requests than a person could | allowed | one page read | 2026-12-22 |
| `www.reubenhills.com.au` | Reuben Hills | some paths closed | [personal, non-commercial use](https://www.reubenhills.com.au/pages/terms-and-conditions) | allowed | closed paths not read | 2026-12-22 |
| `www.reuters.com` | Reuters | closes the whole site to `*` | not read | refused | robots.txt | 2027-01-02 |
| `revistas.ulusofona.pt` | the journals of Universidade Lusófona | 503 | not reached | refused | the site did not answer | 2026-12-24 |
| `revues.acaref.net` | journals of the African Academy of Research and Studies in French | open | none found | allowed | nothing refuses; facts only | 2026-12-24 |
| `www.rferl.org` | Radio Free Europe/Radio Liberty | some paths closed | [bar training AI systems only](https://about.rferl.org/use-our-content/) | allowed | one article read, on Shahrisabz | 2026-12-22 |
| `www.rfi.fr` | RFI | closes `Claude-User` | not read | refused | its `robots.txt`; items republished on allAfrica are read there | 2026-12-24 |
| `rfm.pt` | — | training groups only | not read | allowed | its list ranks places by Instagram mentions, a popularity measure, not an editorial pick: not counted as a calibration source | 2026-12-16 |
| `rg.ru` | news | no answer | not reached | refused | no answer to the request for the name | 2026-12-23 |
| `rgis.spb.ru` | not read | unreachable (no answer in 30 s) | not read | refused | unreachable on 2026-12-06 and on this date; to be read again | 2026-12-13 |
| `rhodescottage.co.za` | Rhodes Cottage Museum | closes `/wp-admin/` | none found | allowed | robots.txt | 2026-12-23 |
| `www.rhodogarden.org.au` | Rhododendron Society, Campbell Rhododendron Gardens | content signals | [bar any robot, spider or automatic device](https://www.rhodogarden.org.au/terms-of-use-policy) | refused | its terms; read before them, nothing is cited | 2026-12-22 |
| `ria.ru` | news | no answer | not reached | refused | no answer to the request for the name | 2026-12-23 |
| `riamo.ru` | RIAMO | `/search` closed; `anthropic-ai`, `ClaudeBot`, `claude-web`, `GPTBot` named | not read | not read | terms still owed; no page read | 2026-12-23 |
| `www.ricksteves.com` | Rick Steves' Europe, Inc. | some paths closed | [bar automated access](https://www.ricksteves.com/about-us/terms-of-service) | refused | terms bar robots, automated access or mining, with no leave for an AI agent | 2026-10-02 |
| `www.riotimesonline.com` | The Rio Times | open to Claude-Web and Claude-SearchBot | none found | allowed | robots.txt | 2026-12-23 |
| `ritual.mos.ru` | GBU Ritual, City of Moscow | some paths closed | none linked | allowed | one page | 2026-12-23 |
| `rivercitybangkok.com` | River City Bangkok | 403 | not read | refused | answers programs with 403 | 2026-12-24 |
| `riversideparramatta.com.au` | Riverside Theatres | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `rm.coe.int` | Council of Europe | coe.int answers robots.txt with a challenge (403); rm.coe.int has none | behind the same challenge | not read | the terms cannot be read; the 2026 report on the Khosrov reserve was not opened | 24 December 2026 |
| `www.rmf24.pl` | RMF24 (Grupa RMF) | nothing closed | [terms](https://www.rmf24.pl/regulamin): permitted use only, no commercial copying; silent on automated reading | allowed | facts only | 2026-12-24 |
| `rmk-museum.org.tr` | Rahmi M. Koç Museum | open | none linked, only a privacy page | allowed | nothing bars reading | 2026-12-22 |
| `www.rms.nsw.gov.au` | Transport for New South Wales, old address | refused (403) | not read | not read | the site refuses programs | 2026-12-22 |
| `rn.co.mz` | Radar Nacional, a Mozambican news site | the host answers "Account Suspended" | not reached | refused | the site did not answer for itself | 2026-12-24 |
| `www.rnz.co.nz` | Radio New Zealand | `ClaudeBot`, `Claude-SearchBot`, `anthropic-ai` under `Disallow: /`; Crawl-delay 7 | bar crawling | refused | its `/about` page was fetched in search of the terms; nothing used | 2026-12-23 |
| `ro.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open; a few pages, one at a time; closed paths not read | 2026-10-26 |
| `roadsandkingdoms.com` | Roads & Kingdoms | some paths closed (`/wp-admin/`) | not read | allowed | judged on `robots.txt` alone; the gold of Addis Ababa reads its guide to the city's food | 2026-12-18 |
| `www.roadscholar.org` | Road Scholar | open | [bar automated access](https://www.roadscholar.org/terms-of-use/) | refused | terms bar users to "Monitor, gather or copy any Content on the Websites by using any robot, “bot,” spider, crawler, …" | 2026-10-24 |
| `www.robben-island.org.za` | Robben Island Museum | 403 | not read | refused | the site refuses programs | 2026-12-23 |
| `www.rockinriolisboa.pt` | Rock in Rio Lisboa | admin paths closed | none found | allowed | closed paths not read | 2026-12-24 |
| `www.rockswalkingtours.com.au` | The Rocks Walking Tours | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `rokaroundtheworld.com` | Rok Around the World, a travel blog | open | none found at the usual addresses | allowed | facts only | 2026-12-24 |
| `www.rolexsydneyhobart.com` | Rolex Sydney Hobart Yacht Race | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `www.ronfanfair.com` | Ron Fanfair, journalist | paths of search, account and tag closed; AI crawlers named with the same closed paths, not the pages | none found (404) | allowed | closed paths not read | 2027-01-02 |
| `ropeway.am` | Tsaghkadzor ropeway | none | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `rosetta.com.mx` | Rosetta | closes /wp-admin/ | none found | allowed | closed path not read | 2026-12-23 |
| `www.rostmuseum.ru` | Rostov Kremlin museum-reserve | queries, `/publication`, `/News/`, `/exhibition/`, `/Page`, `/Calendar` closed | visiting rules and a privacy policy only | allowed | closed paths not read | 2026-12-23 |
| `www.rotasturisticas.com` | Rotas Turísticas, a directory of sights in Portuguese | opens the public pages to `Claude-User` by name; closes searches and the training crawlers | none found | allowed | its `robots.txt` lets the reading agent in | 2026-12-24 |
| `rotoroa.org.nz` | Rotoroa Island Trust | shop paths closed (Shopify) | forbid to "spider, crawl, or scrape" | refused | nothing used; the same request in robots.txt: not followed | 2026-12-23 |
| `www.roughguides.com` | Apa Digital AG (Rough Guides) | some paths closed | [limit the rate](https://www.roughguides.com/terms-conditions/) | allowed | a few pages, one at a time; closed paths not read | 2026-10-02 |
| `www.roundthebays.co.nz` | Stuff Events | empty | none at the usual addresses (404); conditions for participants only | allowed | `results.roundthebays.co.nz` did not answer and was not read | 2026-12-24 |
| `www.routard.com` | Cyberterre SCS (Hachette), Le Routard | allows Anthropic agents by name | [bar automated access, bar mining](https://www.routard.com/fr/pages/cgu) | allowed | terms bar extraction "sauf autorisation de l'Editeur"; `robots.txt` names `anthropic-ai` and `ClaudeBot` with `Allow: /` under "Allow AI search and agent use", which is that leave. Its CDN at times serves an empty `robots.txt` from cache (HTTP 200, `content-length: 0`, `cf-cache-status: HIT`); read uncached, the file is whole and the leave stands (2026-10-24) | 2026-10-02 |
| `royal.khs.go.kr` | Royal Palaces and Tombs Center (Korea Heritage Service) | `/_mngr_/`, `/search/` and `/bbs/` closed | [open licence for its own works](https://royal.khs.go.kr/ROYAL/contents/R802000000.do) (KOGL type 1, source named); silent on automated reading | allowed | closed paths not read | 2026-12-24 |
| `www.royalgrandpalace.th` | Bureau of the Royal Household, the Grand Palace | none (404) | [bar copying for commercial purposes](https://www.royalgrandpalace.th/en/term), silent on programs | allowed | facts only | 2026-12-24 |
| `royalguard.kr` | Royal Guard Changing Ceremony of Seoul (Seoul Metropolitan Government; run by EMK Culture) | none (404) | none linked; a notice refusing the harvest of e-mail addresses only | allowed | — | 2026-12-24 |
| `www.royaloffice.th` | Bureau of the Royal Household | 403 | not read | refused | the server refuses programs | 2026-12-24 |
| `www.rozellecollectorsmarket.com.au` | Rozelle Collectors Market | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `rr.pt` | Rádio Renascença | answered 403 | not read | refused | the site refuses programs (403) | 2026-12-24 |
| `rri.co.id` | Radio Republik Indonesia, the public radio | open: `*` may read all but `/ads/`, `/search` and the like | a privacy policy only | allowed | robots.txt is open to articles, and no page says anything of programs | 2026-12-22 |
| `rsis.ramsar.org` | Ramsar Convention, sites information service | some paths closed | not linked from the home page | allowed | home page only; no site page read | 2026-12-22 |
| `www.rsl.ru` | Russian State Library | every `?` closed | asks for a direct link to its page | allowed | closed paths not read | 2026-12-23 |
| `www.rtbf.be` | RTBF | `anthropic-ai`, `Claude-Web`, `ClaudeBot` under `Disallow: /`; `*` open | [bar reproduction](https://www.rtbf.be/cgu): "toute reproduction (y compris par téléchargement, impression,…)" needs written leave; silent on robots, mining and AI | allowed | a refusal of training refuses no reading (#2012); a bar on reproducing is no bar on reading: a few pages, one at a time | 2026-10-25 |
| `rtmmm.org` | no publisher named | some named programs closed, no Anthropic group | none linked | allowed | the Red Terror museum's lapsed domain, now a site of articles on business and beauty; no source | 2026-12-23 |
| `www.rtp.pt` | RTP, public broadcaster | `/play/pesquisa` closed | [terms](https://media.rtp.pt/rgpd/termos-e-condicoes/), silent on a single reading | allowed | facts only | 2026-12-24 |
| `rtvi.com` | RTVI, news | some paths closed | silent on programs | allowed | closed paths not read | 2026-12-23 |
| `ru.armeniasputnik.am` | Sputnik Armenia | redirects to `am.sputniknews.ru` | not read | refused | moved; the new address is not judged | 2026-12-24 |
| `ru.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open; a few pages, one at a time; closed paths not read | 2026-10-26 |
| `ru.wikivoyage.org` | Wikimedia Foundation (Wikivoyage, content under CC BY-SA 4.0) | some paths closed | [allow, limit the rate](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | through the Action API, one request at a time, under Wikimedia's API rules (`/w/` is closed to crawlers, not to that API, ADR-0148); other closed paths not read | 2026-10-02 |
| `www.rublev-museum.ru` | Andrei Rublev Museum | some paths closed | none linked | allowed | — | 2026-12-23 |
| `www.rufford.org` | The Rufford Foundation | open | disclaimer silent on automated reading | allowed | — | 2026-12-23 |
| `www.rufisque.org` |  | allows | not read | not read | only robots.txt read | 2026-12-24 |
| `www.ruifuxiang.cn` | Ruifuxiang | not read | not read | refused | its certificate is of another host | 2026-12-24 |
| `www.rumbosdelperu.com` | Rumbos de Sol & Piedra | open | no terms page linked | allowed | — | 2026-10-02 |
| `www.rumelihisari.info` | an independent guide to Rumeli Hisarı | some paths closed | none linked, only a privacy page | allowed | closed paths not read | 2026-12-23 |
| `www.ruminahui.gob.ec` | GAD Municipal de Rumiñahui (Sangolquí) | some paths closed (`/wp-admin/`) | no terms page linked | allowed | closed paths not read | 2027-01-02 |
| `run.unl.pt` | Repository of the Universidade NOVA | AI agents closed, `Claude-User` among them | not read | refused | the robots file | 2026-12-24 |
| `rupertmuseum.org` | Rupert Museum | open | only a privacy page | allowed | robots.txt | 2026-12-23 |
| `russia.travel` | National tourist portal of Russia | unreachable | not read | refused | `robots.txt` unreachable (connection timed out), read as a complete disallow (RFC 9309 § 2.3.1.4) | 2026-10-16 |
| `russpass.ru` | Russpass, the tourism platform of the Moscow City Tourism Committee | `anthropic-ai` under `Disallow: /`; `*` open | no terms page linked from the home page | allowed | a refusal of training refuses no reading (#2012) | 2026-10-25 |
| `www.rustenberg.co.za` | Rustenberg | open, crawl-delay 10 | read: silent on programs | allowed | robots.txt; the delay was kept | 2026-12-23 |
| `rustenvrede.com` | Rust en Vrede | open | read: silent on programs | allowed | terms | 2026-12-23 |
| `www.rwandair.com` | RwandAir, an airline | open | [silent on automated reading](https://www.rwandair.com/terms-and-conditions) | allowed | facts only | 2027-01-02 |
| `www.ryoanji.jp` | Ryōan-ji | unreachable (TLS failed: wrong version number) | not read | refused | unreachable; to be read again | 2026-12-21 |
| `www.sa-venues.com` | SA-Venues.com | some paths closed | [Copyright](https://www.sa-venues.com/no/copyright.htm) | allowed | terms read: personal and non-commercial use, texts with their source named; no ban on programs | 2026-12-23 |
| `www.saao.ac.za` | South African Astronomical Observatory | open | none linked | allowed | robots.txt | 2026-12-23 |
| `www.sabado.pt` | Sábado, Correio da Manhã | the connection breaks | not read | refused | the server | 2026-12-24 |
| `www.sac.or.kr` | Seoul Arts Center | `/search`, `/site/main/file`, `/upload` closed | bar copying; KOGL | allowed | closed paths not read | 2026-12-24 |
| `www.sachsenhausen-sbg.de` | Stiftung Brandenburgische Gedenkstätten | system paths closed | [silent on automated reading](https://www.sachsenhausen-sbg.de/en/footer/impressum/) | allowed | closed paths not read | 2026-12-22 |
| `sacredheartcathedraldelhi.org` | Sacred Heart Cathedral | closes `ClaudeBot` only | no terms page found | allowed | a refusal of training bars no reading; facts only | 2026-12-23 |
| `sacredsites.com` | Martin Gray | some bots closed | [terms](https://sacredsites.com/terms_of_use.html) forbid data mining and robots | refused | — | 2026-12-24 |
| `www.sacrimonti.org` | Ente di gestione dei Sacri Monti | open | no terms page linked (credits, privacy only) | allowed | — | 2026-10-26 |
| `www.sadberkhanimmuzesi.org.tr` | Sadberk Hanım Museum | some paths closed | none linked | allowed | closed paths not read | 2026-12-23 |
| `www.safariblue.net` | Safari Blue, a dhow excursion | open | [give its information to travel guides only "after permission has been granted"](https://www.safariblue.net/terms) | refused | the terms ask leave before its information is used | 2027-01-02 |
| `safaribookings.com` | SafariBookings | some paths closed | [bar any use of its content without written permission](https://www.safaribookings.com/terms-of-use) | refused | the terms | 2026-12-24 |
| `safarifind.com` | SafariFind | destinations open | [bar automated systems without permission](https://safarifind.com/terms) | refused | terms bar programs | 2026-12-23 |
| `safarijunkie.com` | Safari Junkie | answers 403 | not read | refused | a 403 to the fetch | 2026-12-22 |
| `safeswim.org.nz` | Auckland Council, Safeswim | `/api/` closed; `ClaudeBot`, `GPTBot`, `CCBot` under `Disallow: /`; reading at a user's request is let in by name | read; no bar on reading by a program | allowed | `/api/` not read | 2026-12-23 |
| `www.sah.org` | Society of Architectural Historians | as `sah.org` | as `sah.org` | allowed | the same site as `sah.org`; facts only | 2026-12-23 |
| `sah.org` | Society of Architectural Historians | `ClaudeBot` and others closed; `*` open; Content-Signal ai-train=no, use=reference | none that speaks of programs found | allowed | `www.sah.org` leads to it; a refusal of training refuses no reading; facts only | 2026-12-23 |
| `www.sahapedia.org` | Sahapedia | open | § Spiders, bots and scripts: "You must not collect or attempt to collect any Content" by them | refused | the terms | 2026-12-23 |
| `www.saheldecouverte.com` |  | allows | not read | not read | only robots.txt read | 2026-12-24 |
| `sahistory.org.za` | South African History Online | open, crawl delay 1 s, a group for `ClaudeBot` too | [Policy](https://sahistory.org.za/policy), CC BY-NC-SA | allowed | its llm.txt welcomes AI readers | 2026-12-23 |
| `www.sahra.org.za` | South African Heritage Resources Agency | open | not read | allowed | judged on `robots.txt` | 2026-12-13 |
| `sahris.org.za` | SAHRIS, the heritage register | answers 403 | not read | refused | the site refuses programs | 2026-12-23 |
| `sahris.sahra.org.za` | South African Heritage Resources Agency (SAHRIS) | a challenge (Cloudflare), then a timeout | not read | refused | no page reaches the fetch tool | 2026-12-13 |
| `www.sajewishmuseum.co.za` | South African Jewish Museum | open | none linked | allowed | robots.txt | 2026-12-23 |
| `www.sakipsabancimuzesi.org` | Sakıp Sabancı Museum, Sabancı University | open | none linked, only a privacy page | allowed | nothing bars reading | 2026-12-23 |
| `www.salachalermkrung.com` | Sala Chalermkrung | open | none found | allowed | facts only | 2026-12-24 |
| `www.salesian.online` | the Salesians' historical library | service paths closed | none found | allowed | nothing refuses; facts only | 2026-12-24 |
| `www.salsavida.com` | Salsa Vida | open | bar scraping and copying at scale | allowed | one page, facts only | 2026-12-23 |
| `saltonline.org` | SALT | some paths closed | none linked, only a privacy page | allowed | closed paths not read | 2026-12-22 |
| `www.salvadordabahia.com` | Prefeitura de Salvador (portal oficial de turismo) | open | [not read](https://www.salvadordabahia.com/wp-content/uploads/2019/02/termo-de-uso_salvadordabahia.pdf) | allowed | — | 2026-10-02 |
| `www.salvationarmy.org.au` | The Salvation Army | does not bar `Claude-User` from what was read | bar copying without leave, not reading | allowed | /ui/cms/ closed | 2026-12-22 |
| `samarkandmuseum.uz` | Samarkand State Museum-Reserve | open | none linked | allowed | — | 2026-12-22 |
| `www.samarkandsilkcarpets.com` | Samarkand-Bukhara Silk Carpets | none | none linked | allowed | one page read | 2026-12-22 |
| `samilitaryhistory.org` | South African Military History Society | answers 403 | not read | refused | the site refuses programs | 2026-12-23 |
| `samokatus.ru` | ООО «Самокатус» | some paths closed | [silent on automated reading](https://samokatus.ru/policy) | allowed | closed paths not read | 2026-10-02 |
| `www.sampiyonkokorec.com.tr` | Şampiyon Kokoreç, restaurant | open to `*`; `Content-Signal: ai-train=no, use=reference`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | none linked | allowed | a refusal of training only | 2026-12-23 |
| `www.sanangelinn.com` | San Ángel Inn | open | none found | allowed | | 2026-12-23 |
| `sanavymuseum.co.za` | lapsed domain | leads to m.tubidy.world | not read | not to use | a stranger's site: never to be a website value | 2026-12-23 |
| `www.sanbi.org` | South African National Biodiversity Institute | crawl delay 10 s, pages open | [Terms](https://www.sanbi.org/about-us/terms-and-conditions/) | allowed | terms read: no ban on programs | 2026-12-23 |
| `sandbeds.com` | Sandbeds, a guide to beach clubs | open; `Crawl-delay: 3` | [silent on automated reading](https://sandbeds.com/terms) | allowed | three seconds between pages; facts only | 2027-01-02 |
| `www.sanews.gov.za` | South African Government News Agency | open | [Terms](https://www.sanews.gov.za/content/user-policy) | allowed | policy read: no ban on programs | 2026-12-23 |
| `www.sanford.co.nz` | Sanford | open | bar a robot, spider or scraper | refused | the terms; `www.afm.co.nz`, the Fish Market's address, leads there | 2026-12-23 |
| `sangeetnatak.gov.in` | Sangeet Natak Akademi | none (404) | [silent on automated reading](https://sangeetnatak.gov.in/terms-of-use) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.sanildefonso.org.mx` | Antiguo Colegio de San Ildefonso | open | none found | allowed | | 2026-12-23 |
| `www.sanjusangendo.jp` | Myōhō-in (Sanjūsangen-dō) | open | [bars copying, reproducing, reprinting and "making data files" of its pages (データファイル化)](https://www.sanjusangendo.jp/privacy/) | refused | the bar on making data files of its pages is read as a bar on scraping; two statue pages were fetched before the terms were read, and nothing of them is used | 2026-12-21 |
| `sanktuariumjp2.pl` | Sanctuary of St John Paul II | no answer | *not read* | refused | its robots file could not be read; use `janpawel2.pl` | 2026-12-24 |
| `www.sanparks.org` | South African National Parks | 403 | none found | refused | robots.txt itself answers 403 | 2026-12-23 |
| `sansad.in` | Parliament of India | open | not read | refused | a JavaScript page without text | 2026-12-23 |
| `www.sanskritifoundation.org` | Sanskriti Foundation | no answer | not read | refused | did not answer on this day (certificate expired) | 2026-12-23 |
| `www.santacruz.gob.bo` | the department of Santa Cruz | none (404) | none found | allowed | nothing refuses | 2026-12-24 |
| `www.sanya.gov.cn` | not read | unreachable (502 Bad Gateway) | not read | refused | `robots.txt` unreachable (a server error), read as a complete disallow (RFC 9309 § 2.3.1.4); to be read again | 2026-12-18 |
| `www.saocarlos.pt` | Teatro Nacional de São Carlos (OPART) | archive bots only closed | none found | allowed | — | 2026-12-24 |
| `saopaulosecreto.com` | São Paulo Secreto (Fever) | some paths closed | [Fever terms](https://feverup.com/legal/terms_pt.html): no clause found | allowed | closed paths not read | 2026-12-16 |
| `www.saovabha.org` | - | - | not read | refused | they answer programs with 403 or with a check against robots | 2026-12-24 |
| `sapientia.ualg.pt` | the repository of the University of Algarve | `Claude-User` and `Claude-Code` in a group of AI agents | not read | refused | its `robots.txt` names the reading agent | 2026-12-24 |
| `www.sapphobooks.com.au` | Sappho Books | a web page, no rules | not read | refused | answers 429 | 2026-12-22 |
| `sardarapat.mus.am` | Sardarapat museum of ethnography | not read: the certificate has expired | not read | refused | a certificate that fails is not worked around | 2026-12-24 |
| `www.sardegnaturismo.it` | Regione Autonoma della Sardegna (Sardegna Turismo) | Drupal default, core/admin paths closed | [silent on automated reading](https://www.sardegnaturismo.it/en/node/12589); personal, non-commercial use only | allowed | closed paths not read | 2026-10-26 |
| `sarian.am` | Martiros Sarian House-Museum, by the name asked for | the name does not exist, with `www.` as without | not read | refused | no site at this address; the address of today not found | 2026-12-24 |
| `www.sasaki.com` | Sasaki | `/wp-admin/` closed; 10 s between requests | not read | not used | no page read | 2026-12-24 |
| `satudata.denpasarkota.go.id` | City of Denpasar, open data | `*` open but `/api/` and some paths closed, `Crawl-Delay: 10`; `Content-Signal: ai-train=no`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` closed, a refusal of training | a licence per dataset | allowed | closed paths not read; one page every 10 seconds | 2026-12-23 |
| `saudademozambique.com` | Saudade Mozambique, a tour firm; its copy of an article of Travel Southern Africa | open | privacy page read; silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.savethewaves.org` | Save the Waves Coalition | open | bar robots | refused | the terms | 2026-12-24 |
| `www.savvastor.ru` | not known | not reached | not read | refused | the certificate does not match the name; not worked around | 2026-12-23 |
| `savvastor.ru` | Savvino-Storozhevsky Monastery | some paths closed | none linked | allowed | without `www.`: the certificate of `www.savvastor.ru` does not match | 2026-12-23 |
| `sawasdee.thaiairways.com` | Sawasdee, the magazine of Thai Airways | `/search` closed, `Crawl-delay: 10` | a privacy policy, silent on programs | allowed | facts only; recorded in b5 too. One page read in b6, its terms only after it | 2026-12-24 |
| `www.sawis.co.za` | SAWIS, the wine industry's statistics | not reached | not reached | refused | its certificate fails | 2026-12-23 |
| `www.saxophonepub.com` | - | - | - | refused | the certificate is for another name | 2026-12-24 |
| `says.com` | SAYS (Malaysia) | search closed | not readable | refused | the terms cannot be read | 2026-12-24 |
| `sbahn.berlin` | S-Bahn Berlin GmbH | addresses with queries closed | [silent on automated reading](https://sbahn.berlin/impressum/) | allowed | closed addresses not read; used in no file | 2026-12-22 |
| `www.sbs.com.au` | SBS | does not bar `Claude-User` from what was read | personal, non-commercial use | allowed | — | 2026-12-22 |
| `scandasia.com` | ScandAsia, a magazine | open but for `/wp-admin/` | none that bars a reading | allowed | one page read | 2026-12-22 |
| `sceneeats.com` | Scene Eats (MO4 Network) | `/Admin/` and `/Demo/` closed | no terms page linked, a privacy page only | allowed | — | 2026-12-22 |
| `scenenow.com` | Scene Now (MO4 Network) | `/Admin/` and `/Demo/` closed | no terms page linked, a privacy page only | allowed | — | 2026-12-22 |
| `scenicsouth.co.za` | Scenic South | open | none found | allowed | no terms found | 2026-12-23 |
| `www.scenicworld.com.au` | Scenic World | open | [bar scraping and storing](https://www.scenicworld.com.au/terms-conditions) | refused | its terms; read before them, nothing is cited | 2026-12-22 |
| `www.scio.gov.cn` | State Council Information Office | 521 with a script | not read | refused | a browser check | 2027-01-02 |
| `scoopempire.com` | Scoop Empire | open, one request in 2 s | [4(c) bars scraping and robots](https://scoopempire.com/terms-conditions/) | refused | — | 2026-12-22 |
| `scroll.in` | Scroll, news site | print pages closed | silent on automated reading | allowed | facts only | 2026-12-23 |
| `sculpturebythesea.com` | Sculpture by the Sea | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `www.sculptureum.nz` | Sculptureum | some paths closed (Squarespace list) | silent on programs | allowed | closed paths not read | 2026-12-24 |
| `www.sea.museum` | Australian National Maritime Museum | some paths closed | no terms found | allowed | closed paths not read | 2026-12-22 |
| `www.seabookings.com` | SeaBookings | `search=yes, ai-input=yes, ai-train=no`; admin and photo paths closed | [terms](https://www.seabookings.com/tos/), silent on programs | allowed | facts only, two pages read | 2026-12-24 |
| `www.sealink.co.nz` | SeaLink | open | conditions of carriage, silent on automated reading | allowed | nothing closed | 2026-12-23 |
| `seansbondi.com` | Sean's | open | none linked from the pages read | allowed | — | 2026-12-22 |
| `www.seanspanorama.co` | formerly Sean's Panorama | — | — | not to use | the address lapsed and leads to another business | 2026-12-22 |
| `www.seaplanes.com.au` | Sydney Seaplanes | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `www.seat61.com` | The Man in Seat 61 | open | disclaimer read, silent on programs | allowed | one guessed address was a 404; nothing used | 2026-12-24 |
| `www.sedelisboa.pt` | Lisbon Cathedral | shop paths closed | [bar copying](https://www.sedelisboa.pt/termos), silent on reading | allowed | facts only; closed paths not read | 2026-12-24 |
| `sedema.cdmx.gob.mx` | SEDEMA, Ciudad de México | not reached: timed out twice | not reached | not read | no answer | 2026-12-23 |
| `www.seed.nsw.gov.au` | NSW SEED environmental data portal | some paths closed | not read | allowed | judged on `robots.txt` alone; nothing further read | 2026-12-23 |
| `sehirharitasi.ibb.gov.tr` | İstanbul Büyükşehir Belediyesi | not reached: timed out | not reached | not read | one try of 12 s | 2026-12-23 |
| `sehirhatlari.istanbul` | Şehir Hatları, the city's ferry line | answers a challenge | not read | refused | a challenge | 2026-12-22 |
| `www.sejongpac.or.kr` | Sejong Center for the Performing Arts | open but for four paths of `Yeti` | [members' terms: nothing copied or passed on without leave](https://www.sejongpac.or.kr/portal/main/contents.do?menuNo=200635); silent on automated reading | allowed | a fact is read, no text is copied | 2026-12-24 |
| `selamta.ethiopianairlines.com` | not known | does not resolve | not read | refused | no answer | 2026-12-23 |
| `sema.seoul.go.kr` | Seoul Museum of Art | closed but for the home page and named folders (`/kr/visit`, `/en/visit`, `/kr/whatson`, `/kr/sema` …) | none linked on the home page | allowed | only the folders its robots file opens | 2026-12-24 |
| `semanariouniversidad.com` | Universidad de Costa Rica (Semanario Universidad) | `anthropic-ai`, `ClaudeBot`, `Claude-Web` under `Disallow: /`, a refusal of training; `*` closes only `/wp-admin/` and a trap path, `Crawl-delay: 20` | no terms page linked (footer has only "Derechos reservados") | allowed | the named groups refuse training only; `Claude-User` falls under `*` | 2026-10-26 |
| `seminyak.potatohead.co` | Potato Head Bali | `/_next/`, `/api/` closed | none seen | allowed | one page read | 2026-12-22 |
| `senego.com` | SENEGO MEDIA SUARL | some paths closed, `/page/` and the archives by year among them | [bar reproduction](https://senego.com/mentions-legales) | allowed | short quotations with a link are free; facts only | 2026-12-24 |
| `www.senenews.com` | SeneNews | open to `ClaudeBot` and `anthropic-ai` by name | [allow with credit and a link](https://www.senenews.com/mentions-legales) | allowed | nothing refuses | 2026-12-24 |
| `www.seneplus.com` | SenePlus | some paths closed | [ask for a credit](https://www.seneplus.com/mentions-legales) | allowed | nothing of it used | 2026-12-24 |
| `www.seneweb.com` | Seneweb | closes `anthropic-ai` and `Claude-Web`, `/search` and `/recherche`; delay of 1 second | none linked | allowed | training only; closed paths not read | 2026-12-24 |
| `senirupapura.blogspot.com` | a blog on the art of Balinese temples | some paths closed (`/search`) | none linked | allowed | closed paths not read | 2026-12-22 |
| `www.sentantuan.com` | St Anthony of Padua, Istanbul | open | none linked; a footer asks leave before its information is used in any medium | allowed | a bar on reuse is no bar on reading; facts only | 2026-12-23 |
| `www.seoul.go.kr` | Seoul Metropolitan Government | open but for search | [KOGL, source named, marked as open to AI learning](https://www.seoul.go.kr/helper/copyright.do) | allowed | press releases by number | 2026-12-24 |
| `seoul284.org` | Culture Station Seoul 284 (KCDF) | none (404) | [terms](https://www.seoul284.org/cms/content/view/287): no copying for trade; silent on automated reading | allowed | its main page gave an error, no fact taken | 2026-12-24 |
| `seoulcitywall.seoul.go.kr` | Seoul City Wall (Seoul Metropolitan Government) | open | none linked on the home page, © | allowed | — | 2026-12-24 |
| `www.seoulland.co.kr` | Seoulland | open | read: no reposting | allowed | inner pages return the home page; not used | 2026-12-24 |
| `seoulsky.lotteworld.com` | Lotte | - | could not be read | refused | - | 2026-12-24 |
| `www.seoultower.co.kr` | N Seoul Tower (CJ Foodville) | style and script folders closed, GPTBot closed | [page empty](https://www.seoultower.co.kr/terms) | allowed | no fact taken | 2026-12-24 |
| `serai.jp` | 株式会社小学館 (Shogakukan), サライ.jp | some paths closed | [bar copying](https://serai.jp/agreement): "これら著作権者等権利者の承諾なしにコンテンツを複製したり、他のホームページや印刷物に転用することはお控えください。" Silent on robots and AI | allowed | names only recorded | 2026-10-24 |
| `sermaisvalia.org` | Associação Ser Mais Valia, a Portuguese association | open | none found | allowed | nothing refuses; facts only | 2026-12-24 |
| `sernap.gob.bo` | Bolivia's service of protected areas | closed to `ClaudeBot`, `anthropic-ai` and other AI readers | not read | refused | `robots.txt` refuses this reader | 2026-12-27 |
| `services.arcgis.com` | Esri, hosted layers | answers 403 | not read | refused | as `services3.arcgis.com` | 2026-12-23 |
| `services3.arcgis.com` | Esri (ArcGIS Online feature services) | answers 403 | not read | refused | `robots.txt` answers 403; nothing of it read | 2026-12-13 |
| `services6.arcgis.com` | Esri (ArcGIS Online feature services) | answers 403 | not read | refused | `robots.txt` answers 403; nothing of it read | 2026-12-13 |
| `www.setn.com` | SET News (三立新聞網), Taiwan | open but `/search/`; `ClaudeBot` allowed by name | not read | allowed | nothing refuses; facts only | 2027-01-02 |
| `sevan-park.am` | Sevan National Park | some paths closed | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `sevenhillssaga.com` | Seven Hills Saga | some paths closed | none linked | allowed | closed paths not read | 2026-12-23 |
| `www.seymourcentre.com` | Seymour Centre | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `www.sff.org.au` | Sydney Film Festival | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | a delay of 10 s | 2026-12-22 |
| `sgcathedral.co.za` | St George's Cathedral | open | none linked, only a privacy policy | allowed | robots.txt | 2026-12-23 |
| `sharklady.co.za` | Shark Lady | open | its copyright page bars bots | refused | terms; nothing used | 2026-12-23 |
| `www.sharksmart.nsw.gov.au` | SharkSmart NSW | see the reason | not read | refused | 403 | 2026-12-22 |
| `sharkspotters.org.za` | Shark Spotters | crawl delay 20 s, pages open | privacy page only | allowed | no ban on programs | 2026-12-23 |
| `sharkwatchsa.com` | Marine Dynamics | open | none linked | allowed | robots.txt; the same firm's `www.marinedynamics.co.za` is open too, its terms page is a 404 | 2026-12-23 |
| `shbabbek.com` | Shbabbek | open | no terms page linked | allowed | — | 2026-12-22 |
| `shebamiles.ethiopianairlines.com` | Ethiopian Airlines | none (404) | [silent on automated reading](https://shebamiles.ethiopianairlines.com/support/terms-and-conditions) | allowed | — | 2026-12-23 |
| `www.sheepworldfarm.co.nz` | Sheepworld (Springboard) | some paths closed (Squarespace list) | terms and conditions, silent | allowed | closed paths not read | 2026-12-24 |
| `shegerpark.com` | a tour site, no official one | open | its terms page answers 404 | allowed | not the park's; not used | 2026-12-23 |
| `www.shf.org.au` | Sydney Heritage Fleet | some paths closed, `Crawl-delay: 5` | not read | allowed | drawn by script: no text reached us | 2026-12-22 |
| `www.shidu.cn` | Shidu | not read | not read | refused | its certificate has expired | 2026-12-24 |
| `www.shinyakushiji.or.jp` | Shin-Yakushi-ji | some paths closed (`/wp-admin/`) | [privacy page linked](https://www.shinyakushiji.or.jp/privacy/), not read | allowed | the Twelve Generals page fetched, not used; its terms to be read before a page of it is used | 2026-12-21 |
| `shirescout.squarespace.com` | Shire Scout | some paths closed | [no copying for a commercial purpose](https://shirescout.squarespace.com/terms-conditions) | allowed | closed paths not read | 2026-12-22 |
| `shm.ru` | State Historical Museum | `/search`, `/local`, `/bitrix` and queries closed | `https://shm.ru/ispolzovanie-materialov-sayta/`: a link to the page | allowed | closed paths not read | 2026-12-23 |
| `shop.roughguides.com` | Apa Publications UK Ltd / Apa Digital AG (Rough Guides bookshop) | open | [silent on automated reading](https://www.roughguides.com/bookshop/terms-and-conditions/) | allowed | — | 2026-10-02 |
| `shop.visitlisboa.com` | Turismo de Lisboa, shop | Shopify's shop paths closed; its comments ask an assistant to have its user install a file of shop.com | not read | not used | answered 429 three times | 2026-12-24 |
| `shosoin-ten.jp` | The Yomiuri Shimbun, for the Nara National Museum's Shōsō-in exhibition | some paths closed (`/mt/` paths) | the site policy bars copying, not reading | allowed | closed paths not read | 2026-12-21 |
| `www.shougangpark.com` | houses of this block | no such host or no answer | not read | refused | not reachable | 2026-12-24 |
| `showcaves.com` | Show Caves of the World (Jochen Duckeck) | `/foreign/`, `/php/`, `/js/` and map files closed | [texts and pictures of its maker are public domain or CC0](https://showcaves.com/english/TermsOfUse.html), silent on automated reading | allowed | closed paths not read | 2026-12-24 |
| `shrikalkajimandir.in` | Kalkaji Mandir | answers 404 | not read | refused | no page there | 2026-12-23 |
| `www.siamamazingpark.com` | Siam Park Bangkok | `/myadmins/`, `/ticket_online/`, parts of `/asset/` closed | a privacy and a cookie policy, silent on programs | allowed | facts only; closed paths not read | 2026-12-24 |
| `www.siamcenter.co.th` | Siam Piwat | none: the address answers with a web page | privacy only | not used | the home page alone was opened, to look for terms | 2026-12-24 |
| `www.siamdiscovery.co.th` | Siam Piwat | none: the address answers with a web page | privacy only | not used | the home page alone was opened, to look for terms | 2026-12-24 |
| `www.siamparagon.co.th` | Siam Paragon | `/api/`, `/cms/admin/` closed | privacy only | allowed | facts only | 2026-12-24 |
| `www.siampiwat.com` | Siam Piwat | none: the address answers with a web page | none found | not used | the home page alone was opened, to look for terms | 2026-12-24 |
| `www.siasat.com` | Siasat Daily | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `sib.ambiente.gob.ec` | Ministerio de Ambiente y Energía, Ecuador, biodiversity register | its certificate fails | not read | refused | its robots file cannot be reached | 2027-01-02 |
| `sic.cultura.gob.mx` | Secretaría de Cultura (Sistema de Información Cultural) | some paths closed (`/_et`) | [allows legitimate use, with credit](https://sic.cultura.gob.mx/datos.php): "siempre y cuando su uso sea legítimo y legal"; "Es indispensable que se otorguen los créditos correspondientes" | allowed | closed paths not read | 2026-12-13 |
| `sicnoticias.pt` | SIC Notícias | closes `Claude-User` | not read | refused | its `robots.txt` | 2026-12-24 |
| `www.sidwaya.info` | Les Éditions Sidwaya, the state daily of Burkina Faso | some paths closed (`/wp-admin/` only); `PetalBot` under `Disallow: /`; no Anthropic agent named | no terms page linked (footer "© Les Editions Sidwaya 2025"; the privacy link points to `#`) | allowed | — | 2026-12-18 |
| `sieg.cdmx.gob.mx` | Ciudad de México | not reached: timed out twice | not reached | not read | no answer | 2026-12-23 |
| `sig.conanp.gob.mx` | CONANP | not reached: timed out | not reached | not read | one try | 2026-12-23 |
| `sigda.cultura.gob.pe` | Ministerio de Cultura del Perú | none (404) | not read | allowed | judged on `robots.txt`; the viewer sits behind a captcha, whose pages are not read | 2026-12-13 |
| `www.silkroad-samarkand.com` | Silk Road Samarkand (OOO "Samarkand Touristic Centre") | open | [a privacy policy only](https://www.silkroad-samarkand.com/politics/), whose one clause on automation is about processing its users' personal data; the "Rules" link leads to an empty page | allowed | two pages read, the home page and the Eternal City | 2026-12-22 |
| `www.silopark.co.nz` | Fresh Concept and Auckland Council | the platform's list, the same for all | none at the usual addresses (404) | allowed | nothing refuses | 2026-12-23 |
| `www.silpa-mag.com` | Matichon | WordPress admin closed | privacy policy only | allowed | facts only; not cited | 2026-12-24 |
| `silverkris.singaporeair.com` | Singapore Airlines / INK (SilverKris) | some paths closed | [bar reproducing by scraping](https://silverkris.singaporeair.com/terms-of-use/): "you will not reproduce, display or otherwise provide access to the Services … on another website or server, for example, through framing, mirroring, linking, spidering, scraping or any other technological means … without the prior written permission" | allowed | the clause bars reproducing the content elsewhere, which recording names is not; a few pages, one at a time; names only recorded | 2026-10-24 |
| `www.simienecotours.com` | SimienEcoTours | open | silent on automated reading | allowed | — | 2026-12-23 |
| `simonds1898.com` | Simonds | answered with an empty page | not read | refused | — | 2026-12-22 |
| `simonfoodfavourites.blogspot.com` | a private food blog | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.simonstown.com` | Simon's Town's town site | only /wp-admin/ closed | on the site | refused | the terms forbid to "spider, crawl, or scrape"; home and terms page were fetched to learn this, nothing used | 2026-12-23 |
| `www.simpk.de` | Staatliches Institut für Musikforschung | `/typo3/` and preview paths closed | [text under CC BY-NC-SA, silent on automated reading](https://www.simpk.de/service/impressum.html) | allowed | closed paths not read | 2026-12-22 |
| `www.simplytrinicooking.com` | Simply Trini Cooking, a cook's own site | `/wp-admin/` closed | its terms page was empty to us; privacy policy silent on automated reading | allowed | facts only | 2027-01-02 |
| `www.sina.gov.mz` | Mozambique's investment service for agriculture, conservation and tourism | open | none found | allowed | nothing refuses; facts only | 2026-12-24 |
| `www.singlefinbali.com` | Single Fin | open | none seen | allowed | the home page read | 2026-12-22 |
| `sinia.minam.gob.pe` | Ministry of the Environment, Peru (SINIA) | system paths closed | a licence per record; the map of protected areas is CC BY 4.0 | allowed | closed paths not read | 2026-12-23 |
| `www.sintra-portugal.com` | Philip Giddings, one guide on four sites | `/ix/` and `/ebook/` closed | disclaimer and privacy only; the author complains of AI that repeats him without naming him | allowed | facts only, the page named each time | 2026-12-24 |
| `sintracascaissesimbra.com` | Philip Giddings, one guide on four sites | `/ix/` and `/ebook/` closed | disclaimer and privacy only; the author complains of AI that repeats him without naming him | allowed | facts only, the page named each time | 2026-12-24 |
| `sintranoticias.pt` | Sintra Notícias | the site's admin paths closed | none found | allowed | facts only | 2026-12-24 |
| `sitchu.com.au` | Sitchu | read | bar automated reading | refused | its terms | 2026-12-22 |
| `sites.ecu.edu` | East Carolina University | a refusal (403) | not read | refused | the site refuses programs | 2027-01-02 |
| `www.sitesofconscience.org` | International Coalition of Sites of Conscience | some paths closed | privacy page only | allowed | the page used is under CC BY 4.0 | 2026-12-24 |
| `sivananda.org.in` | Sivananda Yoga Vedanta Centres, India | allows ClaudeBot | none found | allowed | robots.txt; facts only | 2026-12-23 |
| `siviaggia.it` | Italiaonline | open to every agent; no Anthropic group | [reserve text-and-data mining](https://info.virgilio.it/note-legali/): "si oppone espressamente e riserva ogni diritto in merito a qualsiasi attività di riproduzione ed estrazione di testo e di dati (\"text and data mining\")", "inclusa la generazione e l'addestramento di modelli e sistemi di intelligenza artificiale" | refused | terms reserve mining and bar extraction for AI; nothing of it read | 2026-10-24 |
| `www.sixflags.com` | Six Flags | closes account and API paths | on passes, silent on automated reading | allowed | | 2026-12-23 |
| `sjanpawel2.pl` | Sanctuary of St John Paul II, Kraków | only `/wp-admin/` closed | privacy and data pages read: nothing on automated reading; all rights reserved | allowed | facts only | 2026-12-24 |
| `sk.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open; a few pages, one at a time; closed paths not read | 2026-10-26 |
| `skalka.paulini.pl` | Pauline Fathers, Skałka | nothing closed | none found: no link in the footer, guessed addresses answer 404 | allowed | facts only | 2026-12-24 |
| `skmpsc.org` | once the Kalkaji temple's in Delhi by Wikidata, now a stranger's gambling page | open | not read | not to use | the domain was taken over: never to be a website value | 2026-12-23 |
| `skycityauckland.co.nz` | SkyCity Auckland | open | not readable: the addresses lead to a check for bots | refused | terms that cannot be read | 2026-12-23 |
| `skydiveauckland.com` | Skydive Auckland | open | silent on automated reading | allowed | nothing refuses | 2026-12-24 |
| `skydivecapetown.co.za` | Skydive Cape Town | none (404) | none found | allowed | no robots.txt | 2026-12-23 |
| `www.skyscrapercenter.com` | Council on Vertical Urbanism (the Skyscraper Center) | some paths closed | no terms page linked | allowed | closed paths not read | 2026-10-25 |
| `www.sl.nsw.gov.au` | State Library of New South Wales | `ClaudeBot`, `Claude-SearchBot` and other companies' bots closed; no `Claude-User` group, `*` open but for some paths | [CC BY 4.0 for the library's own text](https://www.sl.nsw.gov.au/copyright) | allowed | a refusal of training or search refuses no reading | 2026-12-22 |
| `www.slate.com` | Slate (Graham Holdings) | open | [terms](https://slate.com/terms): bars use of its content "for grounding" an AI system | refused | terms bar use by or for AI; nothing read | 2026-12-16 |
| `www.slaveryandremembrance.org` | Colonial Williamsburg Foundation | `/about/join-us/` closed | none linked | allowed | closed path not read | 2026-12-24 |
| `slaverymonuments.org` | Contemporary Monuments to the Slave Past | `/files/` closed | none found at the usual addresses | allowed | pictures not read; facts only | 2027-01-02 |
| `www.slbenfica.pt` | Sport Lisboa e Benfica | `/en/`, `/content`, `/api/` and ticket paths closed | bar copying, silent on programs | allowed | closed paths not read | 2026-12-24 |
| `www.slowboatbrewery.com` | Slow Boat Brewery | not read: the certificate names another host | not read | not used | a broken certificate is not worked around | 2026-12-24 |
| `www.slurrp.com` | Slurrp, food site | open | bar collecting information | refused | terms | 2026-12-23 |
| `www.smartcompany.com.au` | SmartCompany | some paths closed | not read | refused | `robots.txt` closes it to `ClaudeBot` and `anthropic-ai` | 2026-12-22 |
| `www.smartertravel.com` | SmarterTravel | some paths closed | [bar robots](https://www.smartertravel.com/terms-of-use/), § 2: "access, monitor or copy any content or information of this Site using any robot, spider, scraper or other automated means" | refused | terms bar robots, automated access or scraping, with no leave for an AI agent | 2026-10-24 |
| `www.smartraveller.gov.au` | the Australian government's travel advice | 403 | not reached | refused | the site turns the request away | 2026-12-24 |
| `www.smarttravelroutes.com` | Smart Travel Routes, a travel guide | service paths closed | read: a legal notice, nothing on programs | allowed | nothing refuses | 2026-12-24 |
| `www.smb.museum` | Stiftung Preußischer Kulturbesitz (Staatliche Museen zu Berlin) | some paths closed; `crawl-delay: 5` for Anthropic agents by name, 2 for `*` | [allow](https://www.smb.museum/impressum/): "Alle textlichen Bestandteile dieser Website stehen unter einer CC NC-BY-SA-Lizenz"; silent on robots, mining and AI | allowed | crawl delay of 5 s kept: one page at a time | 2026-12-22 |
| `www.smh.com.au` | Nine Entertainment Co. (The Sydney Morning Herald; Traveller lives under /traveller) | `anthropic-ai`, `Claude-Web`, `ClaudeBot` under `Disallow: /`, a refusal of training | [not read](https://login.nine.com.au/terms?client_id=smh) | refused | the fetch tool declines the host, so no page of it can be read | 2026-10-25 |
| `smiletaiwan.cw.com.tw` | Smile Taiwan (微笑台灣), CommonWealth | `robots.txt` answers 403 | not read | refused | the site turns programs away | 2027-01-02 |
| `www.smithsonianmag.com` | Smithsonian Magazine | some paths closed | the terms on `www.si.edu` answer 403 | not read | terms could not be read; no page read | 2026-12-23 |
| `www.snieg.mx` | SNIEG, INEGI | `/wp-admin/` closed | not read | not read | only robots.txt read | 2026-12-23 |
| `www.snorkeling-report.com` | Planet Snorkeling Inc. | an empty `Disallow` | its terms of use and legal notice bar copying and distributing its data and graphics without consent; silent on automated reading and AI | allowed | facts only: a bar on copying is no bar on reading | 2026-12-22 |
| `snrtnews.com` |  | read | not read | not read | only robots.txt read; no page opened | 2026-12-24 |
| `so.ch` | Kanton Solothurn (Staatskanzlei) | some paths closed (school, newsletter, typo3, extranet paths) | [bar copying](https://so.ch/rechtliches/): use of published material "nur mit vorheriger schriftlicher Zustimmung der Staatskanzlei"; silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; facts only recorded | 2026-10-26 |
| `so.city` | So City, city guide | open | [silent on automated reading](https://so.city/terms-of-use) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `so05.tci-thaijo.org` | Thai Journals Online (TCI) | login, search and index closed, article downloads left open by name | none at the usual addresses | allowed | facts only; two articles read | 2026-12-24 |
| `sobobade.com` | Sobo-Badè | no answer | not read | refused | the address does not resolve | 2026-12-24 |
| `www.sohu.com` | Sohu | disallows every agent, Anthropic agents named in the same group | not read | refused | `robots.txt` disallows every agent; nothing of it read | 2026-10-25 |
| `www.sokah2soca.com` | Sokah2Soca, a blog of soca | `/search`, `/category/` and `/tag/` closed | none found (404) | allowed | facts only | 2027-01-02 |
| `sokolniki.com` | Moscow city bodies | no answer | not read | refused | unreachable: timed out or refused the connection | 2026-12-23 |
| `www.solardospresuntos.com` | Solar dos Presuntos | none (404) | none at the usual paths nor linked from the home page | allowed | the home page alone was read | 2026-12-24 |
| `soljans.co.nz` | Soljans Estate Winery | shop paths closed (Shopify) | bar spidering, crawling and scraping | refused | the same request: not followed | 2026-12-23 |
| `www.som.com` | Skidmore, Owings & Merrill | open; 10 s between requests | bar copying | refused | the terms | 2026-12-24 |
| `somosportugues.com` | Somos Português, a news site | service paths closed | none found | allowed | nothing refuses; no page opened | 2026-12-24 |
| `www.songcn.com` | 宋城集团 (Songcheng, owner of Sanya Romance Park) | closes `/preview/` only | no terms page linked from the home page | allowed | facts only | 2027-01-02 |
| `www.songkick.com` | Songkick | some paths closed | bar robots | refused | the terms | 2026-12-22 |
| `www.songshanculturalpark.org` | Songshan Cultural and Creative Park, Taipei Culture Foundation | open | [privacy and use](https://www.songshanculturalpark.org/privacy): content for personal and non-commercial use; silent on programs | allowed | facts only | 2027-01-02 |
| `www.sonora.id` | Sonora, a radio network of the Kompas group | its first lines forbid "any device, tool, or process designed to data mine or scrape", text and data mining named first | not read | refused | the reservation covers reading by programs | 2026-12-24 |
| `www.sopa.nsw.gov.au`, `www.sydneyolympicpark.nsw.gov.au` | Sydney Olympic Park Authority | system paths closed | [silent on automated reading](https://www.sydneyolympicpark.nsw.gov.au/terms-of-use) | allowed | — | 2026-12-22 |
| `www.sopitas.com` | Sopitas, a Mexican news and culture magazine | closes /wp-admin/, /search/ and `?s=` | none linked; a privacy notice only | allowed | closed paths not read | 2026-12-23 |
| `www.soranotheatre.com` | Théâtre national Daniel Sorano | some paths closed | none found | allowed | nothing refuses | 2026-12-24 |
| `sornfinesouthern.com` | Sorn | open, delay 10 s | none found | allowed | facts only, at its pace | 2026-12-24 |
| `www.sossi.org.nz` | Shakespear Open Sanctuary Society | one path closed | silent on programs | allowed | closed path not read | 2026-12-24 |
| `www.sotg.nz` | Sculpture on the Gulf | some paths closed (Squarespace list, the same to all agents) | none at the usual addresses (404), a privacy policy only | allowed | closed paths not read | 2026-12-24 |
| `www.soundandlight.show` | Misr Company for Sound, Light and Tourism Development | no rule | no terms page linked, a cancellation policy only | allowed | the show's own site | 2026-12-22 |
| `south.npm.gov.tw` | National Palace Museum, Southern Branch | did not answer (timeout) | not read | refused | unreachable | 2027-01-02 |
| `southafrica.co.za` | South Africa Online | open | none linked | allowed | robots.txt | 2026-12-23 |
| `www.southafrica.net` | South African Tourism (SAT) | some paths closed (`/*?`, `/*1000$`, `/media/`, asset directories, `/404-error/`); full disallow for `voltron`, `MJ12bot`, `AhrefsBot`, `GomezAgent`; `Googlebot` allowed; no Anthropic agent named | [bar copying in bulk](https://www.southafrica.net/za/en/travel/page/terms-and-conditions): 7.6.6 "create a database by downloading and storing all or any Website Content", 7.1.2 "incorporate any part of the Website Content in any other work or publication without consent"; silent on robots, automated access, mining and AI | allowed | a bar on copying is no bar on reading; the bar on building a database by download is kept the way a rate limit is: a few pages, one at a time, names only; closed paths not read | 2026-11-01 |
| `southdelhirentwala.com` | South Delhi Rent Wala, city guide | open | [silent on automated reading](https://southdelhirentwala.com/disclaimer/) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `southernafricantimes.com` | The Southern African Times | `*` open but for `/wp-admin/`; closes some named agents | [forbids data mining, harvesting and extracting](https://southernafricantimes.com/terms) | refused | the terms. One page was fetched before they were read, and was removed unread | 2027-01-02 |
| `www.sozcu.com.tr` | Sözcü, newspaper | open | none linked, only a privacy page | allowed | nothing bars reading | 2026-12-22 |
| `www.spain.info` | Turespaña (Spain's national tourism office) | open (`User-agent: *` closes only sort parameters) | [bar copying](https://www.spain.info/es/condiciones-uso-informacion/): "Queda en cambio prohibida la copia o reproducción de los datos en cualquier soporte electrónico"; silent on robots, mining and AI | allowed | a bar on copying is no bar on reading | 2026-10-26 |
| `www.sparkarena.co.nz` | Spark Arena | an empty file | terms of use silent on programs | allowed | nothing refuses | 2026-12-23 |
| `sphh.sscmc.or.kr` | Seodaemun Prison History Hall | no answer in 40 s | not read | refused | unreachable | 2026-12-24 |
| `spicmacay.org` | SPIC MACAY | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `www.spier.co.za` | Spier | open | read: silent on programs | allowed | terms | 2026-12-23 |
| `spitfiregautam.com` | a traveller's blog | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `spor.istanbul` | Spor İstanbul, the city's sports company | answers a challenge | not read | refused | turns programs away | 2026-12-23 |
| `sporthelicopterscapetown.co.za` | Sport Helicopters | shop paths closed, crawl delay 3 s | [Terms](https://sporthelicopterscapetown.co.za/terms-conditions/) | allowed | read: no ban on programs | 2026-12-23 |
| `sporting.pt` | Sporting Clube de Portugal | `use=reference` | [bar copying](https://sporting.pt/termos), silent on programs | allowed | facts only | 2026-12-24 |
| `sportingexperience.pt` | Sporting's museum and stadium tour | `/editor`, `/batch-component`, `/mmb`, `/checkin` closed | silent on programs | allowed | closed paths not read | 2026-12-24 |
| `sports.gov.taipei` | Department of Sports, Taipei City Government | none (an error page) | links a privacy policy and the city's open data declaration, whose pages showed no text | allowed | facts only | 2027-01-02 |
| `www.spot.uz` | Spot.uz (OOO "Afisha Media"), news | some paths closed, `?` queries among them | bar copying "и иное использование" without written permission, in the footer; the [privacy page](https://www.spot.uz/ru/privacy/) is silent on robots, mining and AI | allowed | a bar on copying is no bar on reading; one article read, on pedestrian streets | 2026-12-22 |
| `www.spottedbylocals.com` | Spotted by Locals | answered 403 | not read | refused | — | 2026-12-22 |
| `www.spreewald.de` | Tourismusverband Spreewald | open to `*` | [silent on automated reading](https://www.spreewald.de/impressum) | allowed | nothing bars reading; used in no file | 2026-12-22 |
| `sprudge.com` | Sprudge Media Network | empty, closes nothing | none linked, only privacy and cookies | allowed | facts only | 2026-12-23 |
| `www.spsg.de` | Stiftung Preußische Schlösser und Gärten Berlin-Brandenburg | open to `*` | [silent on automated reading](https://www.spsg.de/impressum) | allowed | nothing bars reading | 2026-12-22 |
| `www.sputnik8.com` | Sputnik8, tours | many paths closed | `/ru/pages/terms-for-users`: no reproducing without leave; silent on programs | allowed | two pages of hours read, facts only; more requests answered 401, so no others are asked for | 2026-12-23 |
| `spyur.am` | Spyur, directory of companies | answers a challenge (403) | not read | refused | turns programs away; no page of it read | 2026-12-24 |
| `www.sql.org.cn` | Former Residence of Soong Ching-ling | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `srghospitality.com.au` | Sydney Restaurant Group | some paths closed | [personal, non-commercial use; no copying](https://srghospitality.com.au/terms-conditions/) | allowed | closed paths not read | 2026-12-22 |
| `www.srvinho.com` | Senhor Vinho, fado house | WordPress admin closed | none found | allowed | closed paths not read | 2026-12-24 |
| `www.sshm.ntpc.gov.tw` | New Taipei City Shihsanhang Museum of Archaeology (十三行博物館) | open | [privacy and security page](https://www.sshm.ntpc.gov.tw/xmdoc/cont?xsmsid=0G350676982435269473), silent on programs | allowed | facts only | 2027-01-02 |
| `www.ssjyg.org.tw` | Ciyou Temple, Songshan, Taipei (own site) | open: no rule against the pages read | none stated: the home page, read once for a link to terms, has none | allowed | facts only | 2027-01-02 |
| `www.st-artindia.org` | St+art India Foundation | open; Content-Signal ai-input=yes | [bar reproducing content without permission](https://www.st-artindia.org/policy-pages/terms-and-conditions), silent on robots | allowed | nothing bars reading; facts only | 2026-12-23 |
| `st-takla.org` | St Takla Haymanout Church, Alexandria | some paths closed | not found | allowed | closed paths not read | 2026-12-23 |
| `sta.uwi.edu` | University of the West Indies, St Augustine | some service paths closed | none found (404) | allowed | closed paths not read | 2027-01-02 |
| `www.staatsoper-berlin.de` | Staatsoper Unter den Linden | open to `*` | [silent on automated reading](https://www.staatsoper-berlin.de/en/extra/imprint/) | allowed | nothing bars reading | 2026-12-22 |
| `www.stabroeknews.com` | Stabroek News, Guyana | `*` open; `ClaudeBot`, `anthropic-ai` and `Claude-Web` closed; Content-Signal search=yes, ai-train=no, use=reference | none found (404) | allowed | a refusal of training refuses no reading; facts only | 2027-01-02 |
| `stacker.com` | Stacker Media, Inc. | some paths closed | [bar scraping](https://stacker.com/terms-and-conditions): § 1, "extensively or automatically copy any content from the Services (in other words, no scraping)" | refused | terms bar scraping; nothing of it read | 2026-10-25 |
| `stades.sn` |  | no answer | not read | refused | the host does not answer | 2026-12-24 |
| `stadiumdb.com` | StadiumDB | open to `*`; `Content-Signal: ai-train=no, use=reference`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | none linked, only a privacy page | allowed | a refusal of training only | 2026-12-23 |
| `www.stadiumguide.com` |  | allows | not read | not read | only robots.txt read | 2026-12-24 |
| `www.stadt-koeln.de` | Stadt Köln | some paths closed | [silent on automated reading](https://www.stadt-koeln.de/service/kontakt/impressum/) | allowed | closed paths not read | 2026-10-26 |
| `www.staffnews.in` | Staff News, government orders | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `www.stagewhispers.com.au` | Stage Whispers | open | not read | refused | answers 409 | 2026-12-22 |
| `www.standardmedia.co.ke` | The Standard (Kenya) | a challenge (403) | not read | refused | the site refuses programs | 2027-01-02 |
| `stanislavski.am` | Stanislavski Russian Theatre, Yerevan | open | privacy page: silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.star.com.au` | The Star Entertainment Group | some paths closed, `Crawl-delay: 10` | [silent on automated reading](https://www.star.com.au/terms-of-use) | allowed | drawn by script: the saved pages hold no text of use | 2026-12-22 |
| `www.stardome.org.nz` | Te Whatu Stardome | open | silent on robots | allowed | drawn by script | 2026-12-23 |
| `www.starfield.co.kr` | Shinsegae Property, COEX Mall | - | could not be read | refused | - | 2026-12-24 |
| `stary.pl` | National Stary Theatre | nothing closed | [privacy page](https://stary.pl/files/Wyciag_z_Polityki_prywatnosci_korzystania_z_serwisu_internetowego_Teatru.pdf), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `www.stasimuseum.de` | ASTAK e. V. (Stasimuseum) | none (404) | [silent on automated reading](https://www.stasimuseum.de/en/enimpressum.htm) | allowed | no robots file, nothing bars reading | 2026-12-22 |
| `www.statetheatre.com.au` | State Theatre | open | bar automated reading | refused | the terms | 2026-12-22 |
| `static.nfapp.southcn.com` | 南方+ | 403 | not read | refused | 403 to our agent | 2027-01-02 |
| `steenbergfarm.com` | Steenberg | open | read: no ban on programs | allowed | terms | 2026-12-23 |
| `stellenbosch.gov.za` | Stellenbosch Municipality | open | none linked | allowed | robots.txt | 2026-12-23 |
| `www.stellenboschheritage.co.za` | Stellenbosch Heritage Foundation | open | none linked | allowed | robots.txt | 2026-12-23 |
| `stelmus.co.za` | Stellenbosch Museum | open | none linked | allowed | robots.txt | 2026-12-23 |
| `stephentravels.com` | Stephen Travels (personal blog) | some paths closed | no terms page linked | allowed | read; not counted (one traveller's ranking) | 2026-10-24 |
| `www.stiftung-berliner-mauer.de` | Stiftung Berliner Mauer | system paths closed | [silent on automated reading](https://www.stiftung-berliner-mauer.de/en/about-us/imprint) | allowed | closed paths not read | 2026-12-22 |
| `www.stiftung-denkmal.de` | Stiftung Denkmal für die ermordeten Juden Europas | one page closed | [silent on automated reading](https://www.stiftung-denkmal.de/en/service/imprint/) | allowed | closed paths not read | 2026-12-22 |
| `www.stiftung-hsh.de` | Stiftung Gedenkstätte Berlin-Hohenschönhausen | open to `*` | [silent on automated reading](https://www.stiftung-hsh.de/en/imprint) | allowed | nothing bars reading | 2026-12-22 |
| `www.stkevinsarcade.co.nz` | St Kevins Arcade | the platform's list, the same for all | no terms page | allowed | nothing refuses | 2026-12-23 |
| `stmaryscathedral.org.au` | St Mary's Cathedral, Sydney | open, `Crawl-delay: 10` | no terms found | allowed | one page in 10 seconds | 2026-12-22 |
| `stolantern.com` | Seoul Lantern Festival (Seoul Tourism Organization) | open | none linked | allowed | home page | 2026-12-24 |
| `www.stonybattertunnels.nz` | Stony Batter Tunnels (Tapuwae Tours and Man O' War Vineyards) | some paths closed (Squarespace list, the same to all agents) | none on the site; its only legal page is a risk disclosure | allowed | closed paths not read | 2026-12-23 |
| `stonyridge.com` | Stonyridge Vineyard | shop paths closed (Shopify) | booking terms only; the shop's terms page is empty | allowed | robots.txt holds a request to AI assistants to have their user install something of the shop platform: not followed | 2026-12-23 |
| `store.kyobobook.co.kr` | Kyobo Book Centre | open to Claude-User, closed to ClaudeBot | [terms of 9 February 2026 forbid the collecting of the service's data by agents, robots, crawlers or scrapers without written leave](https://contents.kyobobook.co.kr/pmtn/policy/html/provision_v2026_02_09.html) | refused | only the terms were read | 2026-12-24 |
| `stormers.co.za` | Stormers | open | [bar any robot or spider without written consent](https://stormers.co.za/terms-and-conditions/) | refused | terms, read after two of its pages; nothing used | 2026-12-23 |
| `stpatricks.org.nz` | St Patrick's Cathedral | `Crawl-delay: 10` | a PDF that answers 403 | refused | the terms cannot be read | 2026-12-23 |
| `www.strandarcade.com.au` | The Strand Arcade | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `www.strandbadwannsee.de` | none now: the address leads to `ghp-initiative.de` | open to `*` | not of the lido | not used | the lido's old address has lapsed | 2026-12-22 |
| `streetartcities.com` | Street Art Cities BV | some paths closed (`/dashboard`, `/embed`, `/admin`) | [bar copying](https://streetartcities.com/legal/acceptable-use): "Copy in any way or re-sell any part of our site (unless explicitly agreed between us)"; silent on robots, scraping, mining and AI. The open data is for academic use only | allowed | a bar on copying is no bar on reading; the open-data terms bind a program, not this table (its record) | 2026-10-25 |
| `streetartnews.net` | StreetArtNews | WordPress paths closed | [privacy policy](https://streetartnews.net/privacy-policy) only | allowed | — | 2026-12-24 |
| `structurae.net` | Structurae | `ClaudeBot`, `anthropic-ai`, `Claude-Web` under `Disallow: /`; `Content-Signal: search=yes,ai-train=no` | not read | refused | the home page answers 403 to the fetch tool; the file refuses only training (#2012) | 2026-10-25 |
| `stsl.ru` | Trinity Lavra of St Sergius | some paths closed, `Crawl-delay: 10` | none linked | allowed | both addresses give the same page | 2026-12-23 |
| `wam.studio` | Warren and Mahoney | none (404) | no terms page | allowed | nothing refuses | 2026-12-23 |
| `www.studiobabelsberg.com` | Studio Babelsberg | `/content/uploads/` closed | [silent on automated reading](https://www.studiobabelsberg.com/de/impressum/) | allowed | closed path not read | 2026-12-22 |
| `www.studiotamani.org` | Fondation Hirondelle (Studio Tamani, a Malian news radio) | open (`User-agent: *`, empty `Disallow:`), the same through the fetch tool and to an ordinary client | [bar copying](https://www.studiotamani.org/mentions-legales): no information on the site "ne peut être, en tout ou partie, reproduite, représentée, modifiée, rediffusée" without the foundation's consent; silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading | 2026-12-18 |
| `www.stuff.co.nz` | Stuff | `ClaudeBot`, `GPTBot`, `CCBot` under `Disallow: /` | not found (the old address answers 410) | refused | terms cannot be read; nothing read | 2026-12-23 |
| `www.stuttgarter-zeitung.de` | Stuttgarter Zeitung | `anthropic-ai` under `Disallow: /` (a refusal of training) / open | AGB page script-drawn / Impressum silent | allowed | a refusal of training refuses no reading; both article URLs answered 404, so nothing of them was read | 2026-12-16 |
| `style.news.am` | NEWS.am | open | a line under its pages: no republishing without consent | allowed | facts only | 2026-12-24 |
| `www.su.ac.za`, `www.sun.ac.za` | Stellenbosch University | 403 | not reached | refused | answers 403 to programs | 2026-12-23 |
| `suanluangrama9.or.th` | Suan Luang Rama IX | none | none linked from the home page | not read | nothing used | 2026-12-24 |
| `www.suanpakkad.com` | Suan Pakkad Palace Museum | none | none found | allowed | facts only | 2026-12-24 |
| `www.suansri-bangkachao.com` | Sri Nakhon Khuean Khan Park | a web page stands in its place | not read | not read | `robots.txt` cannot be read | 2026-12-24 |
| `subsites.chinadaily.com.cn` | China Daily, regions' pages | none (404) | those of `www.chinadaily.com.cn` | allowed | facts only | 2027-01-02 |
| `sucursales.lacasadetono.mx` | La Casa de Toño | open | none found | allowed | | 2026-12-23 |
| `www.sudquotidien.sn` | Sud Quotidien | allows | not readable: every page answers with 17 characters | refused | terms could not be read | 2026-12-24 |
| `www.suhopaper.org.tw` | Suho Memorial Paper Museum, Taipei (樹火紀念紙博物館) | open but `/admin/` | its home page links only the terms of its shop's sales | allowed | nothing refuses; facts only | 2027-01-02 |
| `www.sulabhtoiletmuseum.org` | Sulabh International Museum of Toilets | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.suleymaniyehamami.com.tr` | Süleymaniye Hamam | open (only the explanation of content signals) | [silent on automated reading](https://www.suleymaniyehamami.com.tr/legal-terms) | allowed | nothing bars reading | 2026-12-23 |
| `www.sultanahmetcami.org` | the Blue Mosque's association | open to `*`; `Content-Signal: ai-train=no, use=reference`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | none linked | allowed | a refusal of training only | 2026-12-22 |
| `sultanahmetkoftesi.com` | Sultanahmet Köftecisi, restaurant | some paths closed | none linked | allowed | closed paths not read | 2026-12-23 |
| `www.summerpalace-china.com` | Summer Palace | no answer | not read | refused | times out | 2026-12-24 |
| `www.summersalt.com.au` | the business of that name | no answer | not read | not read | the address does not answer | 2026-12-22 |
| `www.sundernursery.org` | Sunder Nursery | no robots.txt | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `sunheron.com` | Sunheron, a travel guide | some paths closed | none found; its privacy page is closed to programs | allowed | facts only | 2026-12-24 |
| `www.suntory.co.jp` | Suntory Holdings | answers 403 to the project's client | not read | refused | robots.txt and pages refused to the client, so nothing was read | 2026-12-21 |
| `supertaste.tvbs.com.tw` | Supertaste (食尚玩家), TVBS, Taiwan | open to this reader | www.tvbs.com.tw/policies read: personal, non-commercial reading; no copying on | allowed | facts only | 2027-01-02 |
| `supple.kr` | guide | open | read, art. 18: no commercial copying | allowed | not used | 2026-12-24 |
| `www.surajkundmela.co.in` | an unrelated firm | open | not read | not used | the address of the crafts fair has lapsed to another firm | 2026-12-23 |
| `surbzoravor.am` | Zoravor Surb Astvatsatsin Church, Yerevan | open | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `sureyyaoperasi.kadikoy.bel.tr` | Kadıköy Municipality | open | none linked | allowed | nothing bars reading | 2026-12-23 |
| `www.surf-report.com` |  | allows | not read | not read | only robots.txt read | 2026-12-24 |
| `surfiran.com` | SURFIRAN Tour and Travel | open | [silent on automated reading](https://surfiran.com/terms-conditions/) | allowed | — | 2026-10-02 |
| `www.surflifesaving.org.nz` | Surf Life Saving New Zealand | a list of closed agents | access by anything but a web browser is prohibited, scraping and data mining named | refused | the terms | 2026-12-23 |
| `www.susansijang.co.kr` | Noryangjin fish market | 400 | not readable | refused | - | 2026-12-24 |
| `www.sutherlandshire.nsw.gov.au` | Sutherland Shire Council | 403 | not read | refused | `robots.txt` itself answers 403 or a challenge | 2026-12-22 |
| `svetistephan.com` | the site of that name (St Stephen's church) | unreachable (no answer) | not read | refused | unreachable; to be read again | 2026-12-22 |
| `swarajyamag.com` | Swarajya, magazine | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `www.swcf.or.kr` | Suwon Cultural Foundation | closes search and cmsMng | none linked | allowed | - | 2026-12-24 |
| `www.sweetme.com.tw` | SweetMe Hot Spring Resort, Beitou | open | none linked on the home page | allowed | nothing refuses; facts only | 2027-01-02 |
| `swillhouse.com` | Swillhouse | open | none linked from the pages read | allowed | — | 2026-12-22 |
| `swimhistory.co.za` | Swimming history of South Africa | open | none found | allowed | robots.txt | 2026-12-23 |
| `swimpass.app` | SwimPass | open | bar scraping at scale | allowed | one page asked, 404; nothing used | 2026-12-23 |
| `www.sydney.com` | Destination NSW | open | [silent on automated reading](https://www.sydney.com/terms-of-use) | allowed | — | 2026-10-02 |
| `www.sydney.com.au` | a private travel guide to Sydney | a web page, no rules | none on reading | allowed | nothing bars a reader | 2026-12-22 |
| `www.sydney.edu.au` | University of Sydney | some paths closed | [silent on automated reading](https://www.sydney.edu.au/disclaimer.html) | allowed | closed paths not read | 2026-12-22 |
| `sydneybykayak.com.au` | Sydney by Kayak | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `www.sydneycricketground.com.au` | Sydney Cricket Ground | open | none on reading | allowed | nothing bars a reader | 2026-12-22 |
| `www.sydneyfestival.org.au` | Sydney Festival | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `www.sydneyfishmarket.com.au` | Sydney Fish Market | some paths closed | bar copying, silent on reading | allowed | closed paths not read | 2026-12-22 |
| `sydneyfringe.com` | Sydney Fringe | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `www.sydneyharbourkayaks.com.au` | Sydney Harbour Kayaks | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `sydneyjewishmuseum.com.au` | Sydney Jewish Museum | some paths closed, `Crawl-delay: 3` | no terms found | allowed | one page in 3 seconds | 2026-12-22 |
| `www.sydneylyric.com.au` | Sydney Lyric, Foundation Theatres | open | bar public and commercial reuse, not reading | allowed | nothing bars a reader | 2026-12-22 |
| `www.sydneymarkets.com.au` | Sydney Markets | not reached | not read | not read | no answer in December 2026 | 2026-12-22 |
| `www.sydneymetro.info` | Sydney Metro (New South Wales government) | some paths closed | [personal, in-house or non-commercial use, silent on automated reading](https://www.sydneymetro.info/copyright) | allowed | closed paths not read | 2026-12-22 |
| `www.sydneynewyearseve.com` | Sydney New Year's Eve (City of Sydney) | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `www.sydneyoperahouse.com` | Sydney Opera House Trust | `*` closed but for a long `Allow` list | [personal and non-commercial use, silent on automated reading](https://www.sydneyoperahouse.com/terms-conditions/website-terms-use) | allowed | only paths on the `Allow` list are read | 2026-12-22 |
| `www.sydneysymphony.com` | Sydney Symphony Orchestra | some paths closed; a delay of 1 s | none on reading | allowed | closed paths not read | 2026-12-22 |
| `sydneytallships.com.au` | Sydney Harbour Tall Ships | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `www.sydneytheatre.com.au` | Sydney Theatre Company | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `www.sydneytourism.org` | a private travel guide to Sydney | some paths closed | [bar bulk copying and training, not reading](https://www.sydneytourism.org/terms/) | allowed | closed paths not read | 2026-12-22 |
| `www.sydneytowerdining.com` | the business of that name | no answer | not read | not read | the address does not answer | 2026-12-22 |
| `www.sydneytowereye.com.au` | Merlin Entertainments | one path closed | [personal or non-commercial use, silent on automated reading](https://www.sydneytowereye.com.au/security-privacy/copyright/) | allowed | — | 2026-12-22 |
| `www.sydneytownhall.com.au` | City of Sydney | 403 | not read | refused | `robots.txt` itself answers 403 or a challenge | 2026-12-22 |
| `www.sydneytramwaymuseum.com.au` | South Pacific Electric Railway Co-operative Society | open | no terms found | allowed | — | 2026-12-22 |
| `sydneyzoo.com` | Sydney Zoo | search and preview paths closed | [bar reproduction, silent on automated reading](https://sydneyzoo.com/terms-of-use) | allowed | a fact is read, no text is copied | 2026-12-22 |
| `sztetl.org.pl` | Virtual Shtetl | 403 | *not read* | refused | 403 to programs, the robots file too, with `www.` as without | 2026-12-24 |
| `t-j.ru` | Т—Ж (T-Bank) | some paths closed | not reached | refused | the article answers with an endless redirect and no text | 2026-12-23 |
| `www.t-online.de` | Ströer Digital / t-online | `ClaudeBot` under `Disallow: /`, a refusal of training | not read | allowed | a refusal of training refuses no reading; its list is ranked by height, so not counted as a source | 2026-12-16 |
| `taalmuseum.co.za` | Afrikaans Language Museum and Monument | open | read: silent on programs | allowed | terms; `www.taalmonument.co.za` leads here | 2026-12-23 |
| `tabi-mag.jp` | tabi-mag.jp (publisher not read) | answers 403 | not read | refused | robots.txt and the article page answer 403 | 2026-10-24 |
| `tablejourney.com` | Table Journey | does not bar `Claude-User` from what was read | bar load only | allowed | open to retrieval by an assistant; the file points agents to an llms.txt and an MCP server: data, not used | 2026-12-22 |
| `www.tablemountain.net` | Table Mountain Aerial Cableway Company | only /search closed | [Terms](https://www.tablemountain.net/terms-and-conditions) | allowed | pages are drawn by script: only the shell and llms.txt can be read; its data host was not queried | 2026-12-23 |
| `www.tagesspiegel.de` | Verlag Der Tagesspiegel GmbH | some paths closed | [reserves text and data mining](https://www.tagesspiegel.de/impressum-tagesspiegel-online-471039.html) | refused | the reservation; no article read | 2026-12-22 |
| `www.taipei-101.com.tw` | Taipei Financial Center Corporation, Taipei 101 | open | [privacy page](https://www.taipei-101.com.tw/en/privacy), silent on programs; `/terms` answers a page without terms | allowed | nothing refuses | 2027-01-02 |
| `www.taipeiff.taipei` | Taipei Film Festival (Department of Cultural Affairs, Taipei City) | open but the site's own folders | none found in the usual addresses | allowed | closed paths not read; facts only | 2027-01-02 |
| `www.taipeimosque.org.tw` | Taipei Grand Mosque, of the Chinese Muslim Association | no rule (the words of Cloudflare's content signals with no signal set) | none linked on the home page | allowed | nothing refuses; facts only | 2027-01-02 |
| `www.taipeistoryhouse.org.tw` | Taipei Story House | answers 522 | not read | refused | unreachable | 2027-01-02 |
| `www.taipeitimes.com` | The Taipei Times, Taiwan | open but `/log/tt`; `anthropic-ai` and `ClaudeBot` under `Disallow: /`, a refusal of training | [copyright and content use](https://www.taipeitimes.com/Service#copyright-content-use): "Reproduction, republication, or translation of Taipei Times content requires prior permission"; silent on programs | allowed | facts only | 2027-01-02 |
| `taituhotel.com` | Itegue Taitu Hotel | none (404) | none linked | allowed | undated pages | 2026-12-23 |
| `www.taiwan.net.tw` | Tourism Administration, Ministry of Transportation and Communications, Taiwan (臺灣觀光資訊網) | open (`User-agent: *` with no rule) | [bar copying](https://www.taiwan.net.tw/m1.aspx?sNo=0042509): text, charts and images belong to the Administration under Taiwan's copyright law, its images carry one-time use rights and its media files may not be edited, reproduced or distributed; silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; names only recorded | 2026-12-16 |
| `www.taiwan.nps.gov.tw` | National Park Service, Ministry of the Interior, Taiwan: the theme site of the national parks (臺灣國家公園主題網) | open | [privacy page](https://www.taiwan.nps.gov.tw/home/zh-tw/privacy.html), silent on programs | allowed | facts only | 2027-01-02 |
| `www.taiwannews.com.tw` | Taiwan News | open | every page of terms answers 403 | refused | the site turns programs away | 2027-01-02 |
| `www.taiwanplus.com` | TaiwanPlus, the English channel of Taiwan's Public Television Service | open but `/api`, `/_nuxt` | [copyright page](https://www.taiwanplus.com/copyright): non-commercial use, bars copying; silent on programs | allowed | facts only | 2027-01-02 |
| `taiwantoday.tw` | Taiwan Today, of the Ministry of Foreign Affairs, Taiwan | none (`/robots.txt` answers the same notice as every page) | none shown | not read | every page answers one picture | 2027-01-02 |
| `tajmahal.gov.in` | the Taj Mahal's official site | no answer | not read | refused | no page could be opened in December 2026 | 2026-12-23 |
| `www.takeyourbackpack.com` | Take Your Backpack, a backpacking guide site (footer names a Dutch Chamber of Commerce registration) | answers 403 to an ordinary client, an unavailable file; through the fetch tool `User-agent: *` closes checkout and search paths, and `ClaudeBot`, `Claude-Web`, `GPTBot` and others are under `Allow: /` | not read: the disclaimer link carries no address in the page, and `/disclaimer/` answers 404 | allowed | judged on `robots.txt`, which allows Anthropic agents by name | 2026-12-18 |
| `tam.gov.taipei` | Taipei Astronomical Museum | none (404) | as `www.gov.taipei` | allowed | nothing refuses | 2027-01-02 |
| `www.tam.museum` | no publisher named: a blog that lists game servers, on the lapsed address of the Taipei Astronomical Museum | open | not read | refused | the museum's lapsed domain; no source, and no `website` | 2027-01-02 |
| `www.tamansafaribali.com` | Taman Safari Bali | unreachable (no answer) | not read | refused | unreachable; to be read again | 2026-12-22 |
| `tanahair.indonesia.go.id` | Badan Informasi Geospasial (Ina-Geoportal) | none (404) | not read | allowed | drawn by scripts, nothing read | 2026-12-23 |
| `www.tangol.com` | Tangol, a tour firm | service paths closed | bars using any material of the site | refused | the terms forbid it | 2026-12-24 |
| `tangyocean.com` | TangyOcean, a travel blog | service paths closed | a privacy page with no rule for readers | allowed | nothing refuses; facts only | 2026-12-24 |
| `tantalus.co.nz` | Tantalus Estate | shop paths closed | silent on automated reading | allowed | closed paths not read | 2026-12-23 |
| `tanzania-specialist.com` | Tanzania Specialist, a tour firm | open | [silent on automated reading](https://tanzania-specialist.com/terms) | allowed | facts only | 2027-01-02 |
| `tapadademafra.pt` | Tapada Nacional de Mafra | WordPress admin closed | privacy page only, silent on reading | allowed | closed paths not read | 2026-12-24 |
| `targi.krakow.pl` | Targi w Krakowie, trade fairs (not the Christmas market) | `/api/` closed | [data protection](https://targi.krakow.pl/rodo) and [cookies](https://targi.krakow.pl/polityka-cookies) pages, silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `www.tarihicicekpasaji.com` | the Çiçek Pasajı arcade | open (a sitemap line only) | none linked | allowed | nothing bars reading | 2026-12-22 |
| `www.taronga.org.au` | Taronga Conservation Society Australia | open | [terms of sale, silent on automated reading](https://www.taronga.org.au/about/governance/terms-and-conditions) | allowed | — | 2026-12-22 |
| `tascadochico.com` | Tasca do Chico | closed to all | not read | refused | the robots file | 2026-12-24 |
| `tass.ru` | TASS | a script challenge | not reached | refused | it asks for a browser | 2026-12-23 |
| `tasteatlas.com` | TasteAtlas | open | terms page empty to a plain reader | not read | the terms could not be read | 2026-12-24 |
| `tatkala.co` | Tatkala, an online magazine of Singaraja | `Claude-User`, `ClaudeBot`, `anthropic-ai` and `Claude-Web` closed | not read | refused | robots.txt closes the agent that reads for a user | 2026-12-22 |
| `www.tatlerasia.com` | Tatler Asia | `/search`, `/preview/` closed, `Crawl-delay: 10` | personal, non-commercial use | allowed | facts, not text; ten seconds between pages | 2026-12-22 |
| `www.tatnews.org` | Tourism Authority of Thailand, newsroom | open; `ai-train=no`, `ai-input=yes` | [of the zone for the press only](https://www.tatnews.org/terms-and-conditions/), silent on programs | allowed | facts only | 2026-12-24 |
| `www.tbrconline.com` | Thailand-Burma Railway Centre | none | none | allowed | facts only; three pages read | 2026-12-24 |
| `www.tcap.taipei` | Taipei Children's Amusement Park, Taipei Rapid Transit Corporation | none (404) | as `www.metro.taipei` | allowed | nothing refuses | 2027-01-02 |
| `www.tcdc.or.th` | TCDC | times out | not read | refused | cannot be read | 2026-12-24 |
| `tcecserangan.jimdofree.com` | the turtle centre of Serangan | `/app/`, `/j/` closed, `Crawl-delay: 5` | none seen | allowed | five seconds between pages | 2026-12-22 |
| `tchaikovsky.house` | Tchaikovsky museum-reserve, Klin | an empty file | `/site-materials/` shows no text without a script | allowed | terms could not be read in full; facts only | 2026-12-23 |
| `www.tcma.gov.taipei` | Market Administration Office, Taipei City Government | none (404) | open data declaration, linked in its footer, as above | allowed | its declaration | 2027-01-02 |
| `tct.gov.taipei` | Taipei Confucius Temple Governing Board, Taipei City Government | none (404) | open data declaration of the city's sites, linked in its footer; silent on programs | allowed | its declaration | 2027-01-02 |
| `www.tea.ntpc.gov.tw` | New Taipei City Pinglin Tea Museum (新北市坪林茶業博物館) | open | [privacy and security page](https://www.tea.ntpc.gov.tw/xmdoc/cont?xsmsid=0G350707471657985445) | allowed | facts only | 2027-01-02 |
| `teara.govt.nz` | Ministry for Culture and Heritage | not read: 403 | not read | refused | a challenge page | 2026-12-23 |
| `teararoa.org.nz` | Te Araroa Trust | some paths closed | silent on automated reading | allowed | no page of it is cited: the trail does not cross Auckland's north and west | 2026-12-23 |
| `teatrosucre.com` | Fundación Teatro Nacional Sucre, Quito | WordPress admin closed | [bar copying, silent on automated reading](https://teatrosucre.com/terminos-y-condiciones/) | allowed | — | 2027-01-02 |
| `teatrwkrakowie.pl` | Juliusz Słowacki Theatre | none (404) | [privacy page](https://teatrwkrakowie.pl/polityka-prywatnosci), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `technikmuseum.berlin` | Stiftung Deutsches Technikmuseum Berlin | none (404) | [silent on automated reading](https://technikmuseum.berlin/impressum) | allowed | no robots file, nothing bars reading | 2026-12-22 |
| `telanganatoday.com` | Telangana Today | open | [silent on automated reading](https://telanganatoday.com/terms-and-conditions) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.teleamazonas.com` | Teleamazonas, Ecuador | some paths closed | [bar "el uso de robots, scrapers, crawlers u otras herramientas automatizadas"](https://www.teleamazonas.com/terminos-condiciones-sitio-web-1/) | refused | terms bar automated tools; no article read | 2027-01-02 |
| `www.telecabinelisboa.pt` | Telecabine Lisboa | `search=yes, ai-train=no, use=reference`; closes ClaudeBot | [conditions of use](https://www.telecabinelisboa.pt/condicoes-de-utilizacao), silent on programs | allowed | reading for reference is left open; hours and prices are drawn by a script and were not read | 2026-12-24 |
| `www.telediario.mx` | Grupo Multimedios | closes system paths | the legal notice bars copying and use of the contents in any form | not used | one page was read before the notice; no file names it | 2026-12-23 |
| `teleferico.com.ec` | TelefériQo, Quito | cart addresses closed | no terms page linked | allowed | — | 2027-01-02 |
| `www.telegraph.co.uk` | Telegraph Media Group | disallows `Claude-User` with the other Anthropic agents (`Disallow: /`) | not read | refused | `robots.txt` disallows `Claude-User`, the agent that reads (`Disallow: /`) | 2026-10-25 |
| `www.telesurtv.net` | teleSUR | `*` under `Disallow: /` | not read | refused | `robots.txt` | 2026-12-24 |
| `www.tematukuoysters.co.nz` | Te Matuku Oysters | open | none linked | allowed | judged on robots.txt | 2026-12-23 |
| `www.tempelhoferfeld.de` | Grün Berlin GmbH | open to `*` | [silent on automated reading](https://www.tempelhoferfeld.de/impressum/) | allowed | nothing bars reading; reached by a redirect from `gruen-berlin.de` | 2026-12-22 |
| `www.templestay.com` | Cultural Corps of Korean Buddhism (Jogye Order) | open but for some file types and `/bo` | read (`/fe/MI000000000000000033/html/view.do`): members may not copy its service information for other uses without consent; silent on automated reading | allowed | facts only; its English list of temples and the pages of the programme | 2026-12-24 |
| `tenampa.com.mx` | Salón Tenampa | closes wp-admin and the cart | silent on automated reading | allowed | closed paths not read | 2026-12-23 |
| `teplohod-segodnya.ru` | Teplohod Segodnya, river trips | `/admin`, `/api/` and some `?` closed | [bar mass automated extraction](https://teplohod-segodnya.ru/polzovatelskoe-soglashenie), 5.3 | allowed | a few pages, one at a time | 2026-12-23 |
| `terandes.com` | Tierras de los Andes (tour agency) | `/wp-json/` and `/?rest_route=` closed; some agents under `Disallow: /`; no Anthropic agent named | [silent on automated reading](https://terandes.com/en/terms-and-conditions/) | allowed | closed paths not read | 2026-12-21 |
| `www.termaspapallacta.com` | Termas de Papallacta, Napo | some paths closed (`/wp-admin/`) | [privacy policy only, silent on automated reading](https://www.termaspapallacta.com/politica-de-privacidad/) | allowed | closed paths not read | 2027-01-02 |
| `www.terminal21.co.th` | Terminal 21 | comment and date queries closed | privacy only | allowed | facts only | 2026-12-24 |
| `tert.am` | Tert.am | open | a PDF, not read | not read | the terms | 2026-12-24 |
| `tesfatours.com` | Tesfa Tours | open | booking terms, silent on automated reading | allowed | no page used | 2026-12-23 |
| `www.teufelsberg-berlin.de` | Teufelsberg Berlin | `/wp-admin/` closed | [silent on automated reading](https://www.teufelsberg-berlin.de/impressum/) | allowed | closed paths not read | 2026-12-22 |
| `teuru.org.nz` | Te Uru | shop paths closed (Shopify) | bar spidering, crawling and scraping | refused | robots.txt also asks AI assistants to have their user install something: not followed | 2026-12-23 |
| `tewahanui.aut.ac.nz` | Te Waha Nui, AUT | error 403 | not reached | not read | nothing refuses | 2026-12-24 |
| `www.textilescusco.org` | Centro de Textiles Tradicionales del Cusco | `ClaudeBot`, `anthropic-ai`, `Claude-Web` under `Disallow: /`; `Content-Signal: search=yes,ai-train=no,use=reference` | no terms page linked (a privacy policy only) | allowed | a refusal of training refuses no reading (#2012) | 2026-12-21 |
| `www.tfam.museum` | Taipei Fine Arts Museum | open | [open data declaration](https://www.tfam.museum/Common/Page.aspx?m=4&ddlLang=zh-tw) | allowed | nothing refuses | 2027-01-02 |
| `tg.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open, a few pages, one at a time | 2026-12-22 |
| `thaiest.com` | Thaiest | administration paths closed | bar downloading and copying | refused | terms | 2026-12-24 |
| `www.thaiholidayguide.com` | Thai Holiday Guide | open, AI crawlers welcomed by name | [bar to "scrape or collect data from the website without permission"](https://www.thaiholidayguide.com/terms/) | refused | terms over robots; nothing read | 2026-12-24 |
| `www.thailand-business-news.com` | Thailand Business News | some paths closed; its content signal allows AI input | none found | allowed | facts only | 2026-12-24 |
| `thailand.go.th` | Department of Public Relations | none (404) | [bar automated means without leave](https://thailand.go.th/terms) (§ 3.3) | refused | terms | 2026-12-24 |
| `thailandmagazine.com` | Thailand Magazine (no legal entity named) | open (`User-agent: *` closes `/wp-admin/` only) | no terms page linked (footer: Home, Destinations, About us) | allowed | — | 2026-11-03 |
| `www.thainationalparks.com` | Thai National Parks | `/users/`, `/admin/`, `/map/` closed | a privacy policy, no terms | allowed | facts only; two pages read | 2026-12-24 |
| `www.thaipbs.or.th` | Thai Public Broadcasting Service | `/royal`, `/search`, `/tag` and others closed | [bar copying](https://www.thaipbs.or.th/org/terms-and-conditions/), silent on programs | allowed | facts only; closed paths not read | 2026-12-24 |
| `www.thaipbsworld.com` | Thai PBS | read through `world.thaipbs.or.th`, which leads there | a nearly empty page | allowed | facts only | 2026-12-24 |
| `www.thaipost.net` | Thai Post | WordPress admin closed | privacy policy only | allowed | facts only; not cited | 2026-12-24 |
| `www.thairath.co.th` | Thairath | open | none found at the usual addresses | allowed | facts only | 2026-12-24 |
| `thaiwaysmagazine.com` | Thaiways Magazine | the system's own paths closed | the footer bars reuse without consent | allowed | facts only | 2026-12-24 |
| `www.thansettakij.com` | Thansettakij (Nation Group) | `/tags`, `/search`, `/*.php`, `/*.htm*` closed | the terms' address leads to the home page | refused | the terms cannot be read, and the group's bar robots; no page used | 2026-12-24 |
| `www.thatsmags.com` | That's (magazine) | Crawl-delay 1, some folders closed | none at the usual addresses | allowed | facts only; two pages read | 2026-12-24 |
| `www.the-berliner.com` | The Berliner | open to `*` | [silent on automated reading](https://www.the-berliner.com/contact-impressum/) | allowed | nothing bars reading; used in no file | 2026-12-22 |
| `www.the-village.ru` | The Village | some paths closed | not read | allowed | closed paths not read | 2026-10-16 |
| `the.akdn` | Aga Khan Development Network | open, AI crawlers named as welcome | no terms page linked | allowed | — | 2026-12-22 |
| `theaarchnews.com` | The AArch News, building news | open; Content-Signal ai-input=yes, ai-train=no | [silent on automated reading](https://theaarchnews.com/terms-conditions/) | allowed | facts only; the terms were read after its one page | 2026-12-23 |
| `theartwolf.com` | theArtWolf (no legal entity named) | some paths closed (`User-agent: *` closes `/wp-admin/`, `/?s=`, `/search`; full disallows only for named legacy copiers such as HTTrack, WebZIP, Teleport; no Anthropic agent named) | [bar copying](https://theartwolf.com/terms-and-conditions/): "Reproduce, duplicate or copy material from theArtWolf"; no clause on robots, scraping, mining or AI | allowed | names only recorded; closed paths not read | 2026-10-24 |
| `thebackpackingfamily.com` | The Backpacking Family | open | [bar reproduction, silent on automated reading](https://thebackpackingfamily.com/terms-and-conditions/) | allowed | judged and not used | 2026-12-22 |
| `thebalisun.com` | The Bali Sun, an English-language news site | open to `*` | its privacy page allows reproduction with credit and names CC BY-NC 3.0; silent on automated reading | allowed | robots.txt is open and no term bars programs | 2026-12-22 |
| `thebeatbali.com` | The Beat Bali, a listings magazine | open, `Crawl-delay: 10` | none seen; the footer has a copyright line | allowed | two pages read | 2026-12-22 |
| `www.thebeijinger.com` | The Beijinger | open with a delay of 10 s | not read | not used | the home page did not answer | 2026-12-24 |
| `thebetterindia.com` | The Better India | open | bar "any data mining, data gathering or extraction method" | refused | the terms | 2026-12-23 |
| `thebettervacation.com` | The Better Vacation, travel guide | open | not read | refused | pages answer 403 | 2026-12-22 |
| `www.thebigchilli.com` | The BigChilli | 404 | none found at the usual addresses | not used | no page read | 2026-12-24 |
| `www.theboathousegroup.com.au` | The Boathouse Group | open | [silent on automated reading](https://www.theboathousegroup.com.au/terms-and-conditions) | allowed | — | 2026-12-22 |
| `theboathousepb.com.au` | the business of that name | no answer | not read | not read | the address does not answer | 2026-12-22 |
| `www.theborneopost.com` | The Borneo Post, a newspaper of Sarawak | training refused, `use=reference` | the home page answers 403 | refused | the site turns the request away | 2026-12-24 |
| `thebrokebackpacker.com` | The Broke Backpacker, a travel guide | open save search and PDF | read | allowed | facts only | 2026-12-24 |
| `www.thebyzantinelegacy.com` | The Byzantine Legacy | some paths closed; `ai-input=yes` | none linked | allowed | the signal welcomes a model's input; closed paths not read | 2026-12-23 |
| `www.thecairoguide.com` | The Cairo Guide | open | [ask not to be scraped](https://www.thecairoguide.com/legal/terms) | refused | not read beyond the terms | 2026-12-22 |
| `thechanzo.com` | The Chanzo, a newspaper of Tanzania | admin paths closed | [bar automated data collection](https://thechanzo.com/terms) | refused | the terms | 2027-01-02 |
| `thechenabtimes.com` | The Chenab Times | open | [silent on automated reading](https://thechenabtimes.com/policies/) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.thechinaguide.com` | The China Guide | `/form-submission/` closed | none found that speaks of automated reading | allowed | no page read | 2026-12-24 |
| `www.thecitizen.co.tz` | The Citizen (Mwananchi Communications) | open to five search engines' agents, `*` under `Disallow: /` | not read | refused | `robots.txt` closes every other agent | 2027-01-02 |
| `www.thecollector.com` | TheCollector (no legal entity named; Dutch law) | some paths closed (`/preview/`) | [bar copying](https://www.thecollector.com/terms-and-conditions/): "You must not: Reproduce, duplicate or copy material from TheCollector; Republish material from TheCollector". Silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; names only recorded | 2026-10-24 |
| `theconversation.com` | The Conversation | names `claude-code` | not read | refused | robots.txt; not opened | 2026-12-23 |
| `thecourty.com.au` | Courthouse Hotel, Newtown (Solotel) | open | none linked from the pages read | allowed | — | 2026-12-22 |
| `theculturetrip.com` | Culture Trip | a `Claude-User` group leaves `/` open; `ClaudeBot`, `anthropic-ai`, `Claude-Web` under `Disallow: /` | not read | refused | the home page did not answer the fetch tool (a timeout); the file refuses only training (#2012) | 2026-10-25 |
| `www.thedailyjagran.com` | The Daily Jagran | open | [silent on automated reading](https://www.thedailyjagran.com/terms-conditions) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `thedailyjaws.com` | The Daily Jaws, a fan site | some paths closed | none found at the usual addresses | allowed | closed paths not read; facts only | 2027-01-02 |
| `www.thedelhitours.com` | The Delhi Tours, city guide | open | [silent on automated reading](https://www.thedelhitours.com/terms-and-conditions/) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `thedelhiwalla.blog` | The Delhi Walla, a Delhi writer's blog | administration path closed | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `thedesignfiles.net` | The Design Files | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `thediplomat.com` | The Diplomat | open to `*` | [bar scraping for training AI](https://thediplomat.com/terms-of-use/) | allowed | a refusal of training; no article read | 2026-12-22 |
| `www.thedosshouse.com.au` | The Doss House | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.theeastafrican.co.ke` | The East African | answers 403 | not read | refused | the site refuses programs | 2026-12-23 |
| `theexchange.africa` | The Exchange Africa | `*` open; agents that gather for training closed | [bar scraping](https://theexchange.africa/terms-and-conditions): one must not "scrape data without permission" | refused | the terms | 2027-01-02 |
| `thefederal.com` | The Federal, news | open | not read | not read | no page of it was needed | 2026-12-23 |
| `www.thefirstnews.com` | The First News | certificate for another name | *not read* | refused | failing certificate, with `www.` as without | 2026-12-24 |
| `www.thefridaytimes.com` | The Friday Times | open, `ClaudeBot` named and allowed | [personal, non-commercial viewing; silent on automated reading](https://www.thefridaytimes.com/terms-of-services) | allowed | one article read, on the Imam al-Bukhari complex | 2026-12-22 |
| `www.theglenmore.com.au` | The Glenmore | empty or absent | none linked from the pages read | allowed | — | 2026-12-22 |
| `thegrounds.com.au` | The Grounds | some paths closed; a delay of 10 s | [silent on automated reading](https://thegrounds.com.au/terms-and-conditions/) | allowed | closed paths not read | 2026-12-22 |
| `www.theguardian.com` | Guardian News & Media | disallows `Claude-User` with the other Anthropic agents (`Disallow: /`) | not read | refused | `robots.txt` disallows `Claude-User`, the agent that reads (`Disallow: /`) | 2026-10-25 |
| `theguide.tab.travel` | Tab Labs Ltd, a travel guide | open save `SemrushBot` | [refuses programs](https://theguide.tab.travel/terms): not to "use any robot, spider, or other automatic device, process, or means to access Service for any purpose" | refused | the terms refuse programs | 2026-12-27 |
| `www.theguideistanbul.com` | The Guide Istanbul (city magazine) | `User-agent: *` open (`Allow: /`) with `Content-Signal: search=yes,ai-train=no,use=reference`; `ClaudeBot` and other training crawlers under `Disallow: /`, a refusal of training; no group names `Claude-User`; the same file to an ordinary client | [bar programs](https://www.theguideistanbul.com/terms/): the site is not to be used "to spam, phish, pharm, pretext, spider, crawl, or scrape" | refused | its terms, which a redirect loop kept from being read on 2026-11-03 | 2026-12-22 |
| `www.theheritageportal.co.za` | The Heritage Portal | open | none found | allowed | robots.txt | 2026-12-23 |
| `www.thehindu.com` | The Hindu | closes `ClaudeBot` only | bar robots and spiders | refused | terms | 2026-12-23 |
| `thehoneycombers.com` | Honeycombers, a city guide of Bali and Singapore | open, `Crawl-delay: 3` | [ask leave to reproduce](https://thehoneycombers.com/bali/legal/) | allowed | facts, not text; three seconds between pages | 2026-12-22 |
| `www.theimperialindia.com` | The Imperial, hotel | closes `ClaudeBot` only | [bar copying for commercial purposes; silent on automated reading](https://www.theimperialindia.com/terms-and-conditions) | allowed | a refusal of training bars no reading; facts only | 2026-12-23 |
| `www.theinertia.com` | The Inertia, a surf magazine | 403 | not reached | refused | answers 403 to our User-Agent | 2026-12-22 |
| `www.thejakartapost.com` | The Jakarta Post | some paths closed | [bar reproducing its products without approval](https://www.thejakartapost.com/term-of-use); silent on automated reading | allowed | facts, not text; closed paths not read | 2026-12-22 |
| `thejoeypalmbeach.com.au` | The Joey | open | [personal or non-commercial use](https://thejoeypalmbeach.com.au/terms-and-conditions/) | allowed | — | 2026-12-22 |
| `thelabia.co.za` | Labia Theatre | open | none linked | allowed | the programme and the prices are drawn by script and cannot be read | 2026-12-23 |
| `thelocalproject.com.au` | The Local Project | refused (403) | not read | refused | the site refuses programs | 2026-12-22 |
| `themantaresort.com` | The Manta Resort, Pemba | `/wp-admin/` closed | [its terms of sale](https://themantaresort.com/terms), silent on automated reading | allowed | facts only | 2027-01-02 |
| `theme.npm.edu.tw` | National Palace Museum, Taipei: pages of its exhibitions | did not answer (timeout) | not read | refused | unreachable | 2027-01-02 |
| `themusic.com.au` | The Music | see the reason | not read | refused | a challenge, 403 | 2026-12-22 |
| `themusicnetwork.com` | The Music Network | some paths closed | not read | refused | `robots.txt` closes it to `ClaudeBot` | 2026-12-22 |
| `www.thenationalnews.com` | The National (Abu Dhabi Media) | some paths closed (`/assets/`...) | [terms](https://www.thenationalnews.com/terms-and-conditions/): no clause on robots, scraping or AI found | allowed | closed paths not read | 2026-12-16 |
| `www.thenewhumanitarian.org` | The New Humanitarian | `*` open; agents that gather for training and `anthropic-ai` closed | not read | refused | not needed for the gold of Zanzibar; no page read | 2027-01-02 |
| `theo-courant.com` | Theo Courant (travel blog) | open | none found | allowed | facts only | 2026-12-24 |
| `theoldbiscuitmill.co.za` | The Old Biscuit Mill | open | none linked | allowed | robots.txt | 2026-12-23 |
| `www.theoldclarehotel.com.au` | formerly The Old Clare Hotel | — | — | not to use | an empty page; the hotel is at `www.odehotels.com` | 2026-12-22 |
| `www.theologicalschoolhalki.com` | the site of that name (the Halki seminary) | unreachable (no answer) | not read | refused | unreachable; to be read again | 2026-12-22 |
| `www.theonlyperuguide.com` | The Only Peru Guide | open | no terms page linked | allowed | — | 2026-12-21 |
| `www.theoysterinn.co.nz` | The Oyster Inn | open | none linked but a privacy policy | allowed | judged on robots.txt | 2026-12-23 |
| `www.thepaper.cn` | 澎湃新闻 (The Paper) | some paths closed | not read | allowed | judged on `robots.txt` alone; read, nothing counted | 2026-10-25 |
| `thepatriot.in` | The Patriot, Delhi newspaper | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.theportugalnews.com` | The Portugal News | not read | not read | refused | an answer with no body (202) | 2026-12-24 |
| `theprint.in` | ThePrint, newspaper | search and parameter paths closed | not found | refused | served one page, then a browser check: a later page is not to be read; the one page is a source of the Red Fort museum's file | 2026-12-23 |
| `www.thequint.com` | The Quint, news | open in part | bar entering its content into a database | refused | terms | 2026-12-23 |
| `www.thereporterethiopia.com` | The Reporter Ethiopia | `ClaudeBot`, `GPTBot` and others under `Disallow: /`; `*` open, `Crawl-delay: 10`; Content-Signal search=yes, ai-train=no, use=reference | only a privacy policy | allowed | a refusal of training refuses no reading; ten seconds between requests; facts only | 2026-12-23 |
| `www.therockrestaurantzanzibar.com` | The Rock, a restaurant | open | [of its bookings alone, silent on automated reading](https://www.therockrestaurantzanzibar.com/terms-and-conditions) | allowed | facts only | 2027-01-02 |
| `www.therocks.com` | Placemaking NSW | some paths closed | [silent on automated reading](https://www.therocks.com/copyright) | allowed | — | 2026-12-22 |
| `www.therooftopguide.com` | The Rooftop Guide | open; `ClaudeBot`, `Claude-User` and `Claude-SearchBot` named and allowed | none seen but a privacy page | allowed | one page read | 2026-12-22 |
| `theshout.com.au` | The Shout (Intermedia) | open | none linked from the pages read | allowed | — | 2026-12-22 |
| `thesiamsociety.org` | The Siam Society | open, delay 3 s | none found | allowed | facts only, at its pace | 2026-12-24 |
| `thespinoff.co.nz` | The Spinoff | `*` open | its clause on bots covers accounts and signing in only | allowed | facts only | 2026-12-24 |
| `www.thespiritsbusiness.com` | The Spirits Business (Union Press) | `/wp-admin/`, `/issue/`, feeds and payment paths closed | [silent on automated reading](https://www.thespiritsbusiness.com/terms-and-conditions/) | allowed | closed paths not read; one article read | 2026-12-24 |
| `www.thestar.com.my` | Star Media Group | bars text-and-data mining and AI in the file itself | not read | refused | `robots.txt` | 2026-12-24 |
| `www.thestatesman.com` | The Statesman | closes `Claude-User` | not read | refused | robots.txt | 2026-12-23 |
| `thesurfatlas.com` | The Surf Atlas, travel guide | open | bar reproducing and exploiting without permission, silent on reading | allowed | facts only | 2026-12-24 |
| `thethaiger.com` | The Thaiger | open for `*`; only `Applebot-Extended` under `Disallow: /`, a refusal of training | [bar robots](https://thethaiger.com/terms-of-use): § 1.2 "Use automated tools (e.g., bots, spiders, scrapers) without prior written consent" | refused | terms bar robots, automated access or mining, with no leave for an AI agent | 2026-11-03 |
| `thethirdeyeportal.in` | The Third Eye, a magazine | admin pages closed | no terms page found, only privacy | allowed | nothing bars reading; facts only | 2026-12-23 |
| `thetourguy.com` | The Tour Guy (TTG) | some paths closed | [bar systematic retrieval](https://thetourguy.com/support/terms-conditions): "Systematic retrieval of data or other TTG Content from the Site to create or compile, directly or indirectly, a collection, compilation, database or directory without written permission from TTG is prohibited." | refused | terms bar compiling a collection from the content, read as a bar on mining with no leave for an AI agent; its sculpture list (fetched before the terms were read) is not counted | 2026-10-24 |
| `www.thetravel.com` | Valnet (TheTravel) | `anthropic-ai`, `ClaudeBot` under `Disallow: /`, a refusal of training | [bar automated access, bar mining](https://www.valnetinc.com/en/terms-of-use), § 15: "Use manual or automated software, devices, or other processes to "crawl" or "spider" any page of the Sites" | refused | terms bar crawling and scraping; nothing of it read | 2026-10-25 |
| `www.thetraveler.org` | The Traveler | some paths closed | [silent on automated reading](https://www.thetraveler.org/copyright-dmca-trademark-infringement/) | allowed | closed paths not read | 2026-12-22 |
| `theunstumbled.com` | Unstumbled, travel guide | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.theurbandeveloper.com` | The Urban Developer | open | [bar any tool for scraping, indexing or data mining](https://www.theurbandeveloper.com/terms-and-conditions) | refused | its terms; pages were read before them, nothing is cited | 2026-12-22 |
| `theurbanlist.com` | Urban List | some paths closed | [personal, non-commercial use](https://theurbanlist.com/terms-of-use/) | allowed | closed paths not read | 2026-12-22 |
| `www.theurbanlist.com` | LABORE Pty Ltd (Urban List) | open | [not read](https://www.theurbanlist.com/terms) | allowed | — | 2026-10-02 |
| `thevelvetrocket.com` | The Velvet Rocket | some paths closed | none linked | allowed | closed paths not read | 2026-12-23 |
| `www.theweek.in` | The Week, magazine | open | silent | not used | no page read | 2026-12-23 |
| `thewire.in` | The Wire | open | an empty page without a browser | not used | its pages hold no text for a program | 2026-12-23 |
| `theworld.org` | The World, public radio (PRX) | service paths closed | [read](https://theworld.org/terms): silent on automated reading | allowed | facts only | 2026-12-24 |
| `theworldcountries.com` | The World Countries, a travel guide | open | none found at the usual addresses | allowed | facts only | 2026-12-24 |
| `www.theworldofchinese.com` | The World of Chinese | closes `/twocadmin`, and the whole site to a list of named robots and libraries | [terms of use](https://www.theworldofchinese.com/terms-of-use) silent on automated reading | allowed | facts only | 2026-12-24 |
| `theworldpursuit.com` | The World Pursuit, LLC | some paths closed (`/cdn-cgi/`, `/wp-admin/`, `/wp-json/`) | [bar copying](https://theworldpursuit.com/terms-and-conditions): § 2.2 "You may not modify, reproduce, distribute, display, or otherwise use any content"; silent on robots, scraping, mining and AI | allowed | read, but its list is not counted: most of its entries repeat Matador Network's ruins list, down to its less usual picks | 2026-10-24 |
| `www.theworlds50best.com` | The World's 50 Best (William Reed) | leads to `www.the50.com` | — | refused | nothing read | 2026-12-22 |
| `thinkinginsomniac.wordpress.com` | a private blog on Trinidad's old houses | the standing file of wordpress.com, service paths closed | the host's own terms bar no reading | allowed | closed paths not read | 2027-01-02 |
| `thipsamai.com` | Thipsamai restaurant | shop's basket and account paths closed | privacy policy only | allowed | facts only | 2026-12-24 |
| `thirdeyemom.com` | Thirdeyemom | open | none linked | allowed | — | 2026-12-23 |
| `thisisafrica.me` | This Is Africa, a magazine | calendar paths closed | privacy page read; silent on automated reading | allowed | facts only | 2026-12-24 |
| `thisissouthafrica.com` | This is South Africa | no answer | not reached | refused | timed out | 2026-12-23 |
| `www.thnsw.com.au` | Transport Heritage NSW | open | [silent on automated reading](https://www.thnsw.com.au/terms-and-conditions) | allowed | — | 2026-12-22 |
| `www.threeshadows.cn` | Three Shadows Photography Art Centre | closes `/admin`, `/embed`, `/get`, `/api`, `/media`, and some named robots | [its privacy page](https://www.threeshadows.cn/privacy-policy/) is silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.thrillist.com` | Thrillist (Vox Media) | disallows `Claude-User` with the other Anthropic agents (`Disallow: /`) | not read | refused | `robots.txt` disallows `Claude-User`, the agent that reads (`Disallow: /`) | 2026-10-25 |
| `thunderjetboat.com.au` | Thunder Jet Boat | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `www.tiananmenchenglou.com` | Tiananmen Tower | 403 | not readable | refused | 403 to programs | 2026-12-24 |
| `www.tiantanpark.com` | Temple of Heaven | not read | not read | refused | its certificate is of another host | 2026-12-24 |
| `www.tianxingju.com` | not known | 403 | not read | refused | 403 to programs | 2026-12-24 |
| `ticket.safariworld.com` | Safari World (`safariworld.com` leads there) | `Allow` lines only | a privacy policy, silent on programs | allowed | facts only | 2026-12-24 |
| `ticketsystem.am` | Ticketsystem | some paths closed | terms and privacy page: silent on automated reading | allowed | facts only | 2026-12-24 |
| `tienphong.vn` | Báo Tiền Phong | some paths closed (`/api/`, search, tags) | no terms page linked; footer bars copying without written approval | allowed | a bar on copying is no bar on reading; closed paths not read | 2026-10-26 |
| `www.tierpark-berlin.de` | Tierpark Berlin-Friedrichsfelde GmbH | `/stiftung-rebrush/` closed | [silent on automated reading](https://www.tierpark-berlin.de/en/terms-and-conditions) | allowed | closed path not read | 2026-12-22 |
| `www.tilburyhotel.com.au` | The Tilbury | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.timeanddate.com` | Time and Date | open in part | data to be used by permission only | refused | terms | 2026-12-23 |
| `www.timeout.com` | Time Out England Limited and Time Out Market Limited (Time Out Group Plc) | open | [bar AI use](https://www.timeout.com/terms-of-use) | refused | terms bar use by or for AI | 2026-10-02 |
| `www.timeout.pt` | Time Out Portugal | open | no terms answered; those of `www.timeout.com` bar use by AI | refused | the terms of the group | 2026-12-24 |
| `www.timeoutmarket.com` | Time Out Market | redirects to timeout.com, a refused site | not read | not used | the register's row for timeout.com | 2026-12-24 |
| `www.timeoutmexico.mx` | Time Out (footer: "© 2026 Time Out England Limited and affiliated companies owned by Time Out Group Plc") | open | [bar AI use](https://www.timeout.com/terms-of-use) | refused | terms bar use by or for AI | 2026-10-02 |
| `timesca.com` | The Times of Central Asia | open; `Crawl-delay: 5` | [personal, non-commercial use; silent on automated reading](https://timesca.com/contact-us/terms-of-service/) | allowed | one page at a time, five seconds apart | 2026-12-22 |
| `www.timeslive.co.za` | TimesLIVE, a South African newspaper | closes the training crawlers, the reading agent is not named | none at the usual address | allowed | a refusal of training refuses no reading; facts only | 2026-12-24 |
| `timesofindia.indiatimes.com` | The Times of India | open in part | bar programs and databases | refused | terms | 2026-12-23 |
| `timespanner.blogspot.com` | Lisa Truttman | empty | none | allowed | nothing refuses | 2026-12-23 |
| `www.tip-berlin.de` | tip Berlin | open to `*` | not reached: the home page answers 403 | refused | the site refuses our client | 2026-12-22 |
| `tipas.kew.org` | Royal Botanic Gardens, Kew | answers 403 | not read | refused | the site refuses programs | 2026-12-23 |
| `www.tiptop.co.nz` | Tip Top | empty | no reproduction without permission | allowed | no page of it was read | 2026-12-24 |
| `www.tirtagangga.com` | Tirta Gangga | an empty file | none linked | allowed | its one page holds no fact, and nothing rests on it | 2026-12-22 |
| `www.titanic.com.tr` | Titanic Hotels | open | [bar copying](https://www.titanic.com.tr/legal-terms) | allowed | a bar on copying is no bar on reading; facts only | 2026-12-23 |
| `www.tm21.com` | Techno Mart | - | - | refused | its certificate fails | 2026-12-24 |
| `tnbalibarat.ksdae.kehutanan.go.id` | West Bali National Park | unreachable (no answer) | not read | refused | unreachable; to be read again | 2026-12-22 |
| `www.tndm.pt` | Teatro Nacional D. Maria II | Drupal's admin paths closed | [general conditions](https://www.tndm.pt/condicoes-gerais-e-recomendacoes), silent on reading | allowed | closed paths not read | 2026-12-24 |
| `www.tnm.jp` | Tokyo National Museum | open | no terms page linked | allowed | read, nothing counted | 2026-10-25 |
| `www.tntmagazine.com` | TNT Magazine | open | bar robots | refused | the terms | 2026-12-23 |
| `toji.or.jp` | Tō-ji | some paths closed (`/pc/wp-admin/`) | no terms page linked; the footer bars use, reprinting and copying without leave, not reading | allowed | the mandala page fetched, not used | 2026-12-21 |
| `tokaipark.com` | Friends of Tokai Park | answers 403 | not read | refused | the site refuses programs | 2026-12-23 |
| `tolstoymuseum.ru` | State Museum of Leo Tolstoy | some paths closed | silent on programs | allowed | closed paths not read | 2026-12-23 |
| `tomocacoffee.com` | Tomoca | none | none linked | allowed | a front page with little text | 2026-12-23 |
| `tomsarkgh.am` | Tomsarkgh | `Crawl-delay: 1` | user agreement: silent on automated reading | allowed | facts only | 2026-12-24 |
| `tonkosti.ru` | ООО «Тонкости продаж» (Тонкости туризма) | open | [silent on automated reading](https://tonkosti.ru/Авторские_права) | allowed | — | 2026-10-02 |
| `topbilet.ru` | Topbilet, tickets | refused | not read | refused | the robots file is refused | 2026-12-23 |
| `www.topographie.de` | Stiftung Topographie des Terrors | open to all | [silent on automated reading](https://www.topographie.de/en/legal-notice) | allowed | nothing bars reading | 2026-12-22 |
| `toponimialisboa.wordpress.com` | Toponymy office of the Câmara Municipal de Lisboa | WordPress's default | none of its own | allowed | closed paths not read | 2026-12-24 |
| `torinoebraica.it` | the Jewish community of Turin | open | none linked | allowed | one page, cited nowhere | 2026-12-22 |
| `torretavira.com` | Torre Tavira, the camera obscura of Cádiz | open | the legal notice bars reproduction, silent on programs | allowed | facts only | 2026-12-24 |
| `www.totallyjewishtravel.com` | Totally Jewish Travel | see the reason | bar spidering | refused | its terms | 2026-12-22 |
| `toumanian.am` | Hovhannes Tumanyan Museum | some paths closed | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `www.tour-beijing.com` | Tour-Beijing | open | none found that speaks of automated reading | allowed | no page read | 2026-12-24 |
| `tour.klcg.gov.tw` | Keelung City's tourism site | the TLS connection is broken off (2 January 2027) | not read | refused | unreachable | 2027-01-02 |
| `tour.kremlin.ru` | President of Russia | no answer | not reached | refused | timed out, or no such host | 2026-12-23 |
| `tour.paju.go.kr` | City of Paju | closes listed folders | copyright policy, KOGL | allowed | pages outside the closed folders | 2026-12-24 |
| `www.tourdom.ru` | Tourdom, trade news | none (404) | the operator may forbid automatic access | refused | the terms | 2026-12-23 |
| `www.touringclub.it` | Fondazione Touring Club Italiano | open | [silent on automated reading](https://www.touringclub.it/termini-e-condizioni) | allowed | — | 2026-10-02 |
| `tourism-villages.unwto.org` | UN Tourism | open | the copyright page permits visits and downloads | allowed | — | 2026-12-23 |
| `tourism.gov.in` | Ministry of Tourism, India | answers 403 | not read | refused | turns programs away | 2026-12-23 |
| `tourism.rajasthan.gov.in` | Rajasthan Tourism | no answer | not read | refused | no page could be opened in December 2026 | 2026-12-23 |
| `tourisme-dakar.com` | tourisme-dakar (publisher not named) | open | no terms page linked | allowed | — | 2026-10-02 |
| `www.tourismthailand.org` | Tourism Authority of Thailand | `ClaudeBot`, `anthropic-ai` and `Claude-Web` among some thirty training crawlers under `Disallow: /`, a refusal of training; `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`; the file the fetch tool gets is the same | [not read](https://www.tourismthailand.org/Information/Terms-of-Use): the page answers 403 | refused | every page asked answers 403 to the fetch tool (`/Information/Terms-of-Use`, `/Destinations/Provinces/Bangkok/219`, an article), and the home page 403 to an ordinary client too; the file refuses only training, so the line is judged again when the pages answer | 2026-11-01 |
| `www.tourismupdate.com` | Tourism Update | open | privacy page only | allowed | the article is drawn by script | 2026-12-23 |
| `www.tourismwaiheke.co.nz` | Tourism Waiheke | some paths closed | none linked | allowed | closed paths not read | 2026-12-23 |
| `touristinindia.com` | Tourist in India, guide | some paths closed | [allow personal use of its information, other uses on permission](https://touristinindia.com/terms-of-use-and-disclaimer-policy/); silent on robots | allowed | one page, one price taken as a fact; to be judged again if more is wanted; the terms were read after the page | 2026-12-23 |
| `www.touropia.com` | Touropia.com (no legal entity named) | some paths closed (`/wp-admin/` only) | [silent on automated reading](https://www.touropia.com/disclaimer/) | allowed | — | 2026-10-24 |
| `www.tourstogo.com.au` | Tours To Go | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `www.tovima.com` | To Vima, newspaper | open | silent on automated reading | allowed | nothing bars reading; cited nowhere | 2026-12-22 |
| `tpbg.tfri.gov.tw` | Taipei Botanical Garden, of the Taiwan Forestry Research Institute | did not answer (timeout) | not read | refused | unreachable | 2027-01-02 |
| `www.tpecitygod.org` | Taipei Xiahai City God Temple | its certificate fails | not read | refused | unreachable | 2027-01-02 |
| `www.tpedoit.gov.taipei` | Department of Information and Tourism, Taipei City Government | none (an error page) | links a privacy policy and the city's open data declaration, whose pages showed no text | allowed | facts only | 2027-01-02 |
| `tpml.gov.taipei` | Taipei Public Library | none (404) | open data declaration and privacy page, linked in its footer, as the other offices of the city | allowed | nothing refuses; facts only | 2027-01-02 |
| `tr.euronews.com` | Euronews | some paths closed | [personal use; silent on automated reading](https://tr.euronews.com/terms-and-conditions) | allowed | closed paths not read | 2026-12-22 |
| `tradeind.gov.tt` | Ministry of Trade, Investment and Tourism | calendar paths closed | none found (404) | allowed | closed paths not read | 2027-01-02 |
| `tradicional.dgadr.gov.pt` | DGADR, traditional products | a delay of 60 s | not read | not used | only `robots.txt` was read | 2026-12-24 |
| `tramshedssydney.com.au` | Tramsheds | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `www.tramwajwodny.net.pl` | Krakowski Tramwaj Wodny (the water tram) | open (`Disallow:` empty) | none found on the one-page site | allowed | facts only | 2026-12-24 |
| `transcaucasiantrail.org` | Transcaucasian Trail Association | some paths closed | terms: one copy for personal, non-commercial viewing; silent on automated reading | allowed | facts only | 2026-12-24 |
| `translatingcuba.com` | Translating Cuba, translations of independent press | WordPress paths closed | none linked from the home page | allowed | closed paths not read | 2026-12-24 |
| `www.transport.nsw.gov.au` | Transport for NSW | 403 | not read | refused | `robots.txt` itself answers 403 or a challenge | 2026-12-22 |
| `transportmuseum.moscow` | Moscow city bodies | no answer | not read | refused | unreachable: timed out or refused the connection | 2026-12-23 |
| `transportnsw.info` | Transport for NSW, the trip planner | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `travel.detik.com` | detikcom | open | [allow](https://www.detik.com/copyright) | allowed | — | 2026-10-02 |
| `travel.ettoday.net` | ETtoday Travel, Taiwan | open, with a licence file for machines (`rsl.xml`) | not read | not read | not needed | 2027-01-02 |
| `travel.gc.ca` | Government of Canada, travel advice | addresses with `?` and some paths closed | [non-commercial reproduction allowed with the source named](https://www.canada.ca/en/transparency/terms.html) | allowed | closed paths not read | 2026-12-24 |
| `travel.kompas.com` | PT. Kompas Cyber Media | disallows `Claude-User` with the other Anthropic agents (`Disallow: /`) | [bar automated access, bar mining, bar AI use](https://inside.kompas.com/term-of-use) | refused | `robots.txt` disallows `Claude-User`, the agent that reads (`Disallow: /`); its terms bar automated access, mining and use by AI | 2026-10-25 |
| `travel.state.gov` | US State Department | none (404) | not read | not read | no page read | 2026-12-23 |
| `www.travel.taipei` | Taipei City's tourism site (publisher not read) | open (`User-agent: *` / `Allow: /`) | not read | refused | the fetch tool answered 403 to every page tried (the English and Chinese home pages and an attraction page) while an ordinary client's request is answered 200; not worked around | 2026-12-16 |
| `travel.yam.com` | yam travel (蕃薯藤旅遊), Taiwan | some paths closed | not found at the usual addresses | allowed | closed paths not read; facts only | 2027-01-02 |
| `travel2moscow.com` | a private city guide | every address with a `?` and `/wp-` paths closed | use allowed with an active link | allowed | — | 2026-12-23 |
| `travel2unlimited.com` | Travel2Unlimited, a travel blog | open | none found at the usual addresses | allowed | facts only | 2027-01-02 |
| `www.travel365.it` | Emade srl | some paths closed | [silent on automated reading](https://www.travel365.it/privacy.htm) | allowed | closed paths not read | 2026-10-02 |
| `www.traveladventures.org` | Travel Adventures, one traveller's site | closes the training crawlers (`ClaudeBot`, `anthropic-ai`), the reading agent is not named | none (404 at the usual addresses) | allowed | a refusal of training refuses no reading; facts only | 2026-12-24 |
| `www.travelandleisure.com` | Dotdash Meredith (Travel + Leisure) | disallows `Claude-User` with the other Anthropic agents (`Disallow: /`) | not read | refused | `robots.txt` disallows `Claude-User`, the agent that reads (`Disallow: /`) | 2026-10-25 |
| `travelbelka.ru` | Travelbelka, a travel guide in Russian | some paths closed | none that bars reading | allowed | each page dates its check of hours and prices | 2026-12-23 |
| `www.travelbook.de` | Axel Springer Deutschland GmbH (TRAVELBOOK) | open for `*`; many AI crawlers closed by name, no Anthropic agent among them | [reserve TDM](https://www.travelbook.de/impressum): "alle Rechte vorbehalten (einschließlich Text und Data Mining gem. § 44b UrhG)" | refused | the publisher reserves text-and-data mining, with no leave for an AI agent; nothing of it read | 2026-10-24 |
| `www.travelchinaguide.com` | TravelChinaGuide (no legal entity named on the page) | open | [silent on automated reading](https://www.travelchinaguide.com/tour/terms.htm) | allowed | — | 2026-10-02 |
| `travelcostcalculator.org` | Travel Cost Calculator | allows guides | "Not scrape, copy, or redistribute our content without permission" | refused | the terms forbid it | 2026-12-24 |
| `www.traveldojo.com` | TravelDojo | open | [silent on automated reading](https://www.traveldojo.com/disclaimer/) | allowed | — | 2026-12-22 |
| `www.traveler.es` | Condé Nast (Traveler España) | disallows `Claude-User` with the other Anthropic agents (`Disallow: /`) | [not read](https://www.traveler.es/info/condiciones-de-uso) | refused | `robots.txt` disallows `Claude-User`, the agent that reads (`Disallow: /`) | 2026-10-25 |
| `www.travelfish.org` | Travelfish | some paths closed | [bar AI use and scraping](https://www.travelfish.org/copyright.php) | refused | terms | 2026-12-24 |
| `www.travelgay.com` | Travel Gay | 403 | not read | refused | answers programs with 403 | 2026-12-24 |
| `www.travelladda.com` | Travelladda | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `www.traveller.com.au` | Nine Entertainment Co. (Traveller, served at www.smh.com.au/traveller) | none | [not read](https://login.nine.com.au/terms?client_id=smh) | refused | every page redirects to www.smh.com.au/traveller, which the fetch tool declines | 2026-10-25 |
| `www.travelmyth.com` | Travelmyth | booking and many filtered lists closed | bar automated access | refused | terms | 2026-12-24 |
| `travelnoire.com` | Travel Noire (Blavity Inc.) | some paths closed | not read: the [terms page](https://blavityinc.com/terms-conditions/) answers a challenge page | allowed | judged on `robots.txt` alone | 2026-10-24 |
| `www.traveloka.com` | Traveloka, a booking site | many language paths closed | forbids any program "either manually or automatically for any purpose" without written leave | refused | the terms forbid it | 2026-12-24 |
| `www.travelpulse.com` | TravelPulse (legal entity not read) | answers a challenge (`robots.txt` returned a Cloudflare "Just a moment..." page) | not read | refused | answers a challenge page; nothing of it read | 2026-10-24 |
| `travelto.ru` | Travelto | not judged | not read | not read | terms still owed; no page read | 2026-12-23 |
| `traveltoarmenia.am` | Travel to Armenia, by its name | answers 429 to the first request | not read | refused | turns programs away; no page of it read | 2026-12-24 |
| `traveltomorrow.com` | Travel Tomorrow | open | [a legal notice](https://traveltomorrow.com/legal-notice/), silent on robots, mining and AI | allowed | one article read, on the Khovrenko winery | 2026-12-22 |
| `www.traveltradecaribbean.es` | Travel Trade Caribbean | `/admin` and `/api` closed | none linked from the home page | allowed | read, nothing used | 2026-12-24 |
| `traveltriangle.com` | Holiday Triangle Travel Private Limited | some paths closed (full disallow for SEMrushBot, PetalBot, meta-externalagent) | [bar copying](https://traveltriangle.com/tnc): "You are restricted from modifying, copying, distributing, transmitting, displaying, performing, reproducing, publishing" | allowed | read, but its list is not counted: every entry repeats Touropia's list under Touropia's names | 2026-10-24 |
| `www.travesiasdigital.com` | Capital Digital Media, S.A. de C.V. (Travesías) | open | [bar automated access, bar mining, bar AI use](https://www.travesiasdigital.com/terminos-y-condiciones-de-uso/) | refused | terms bar use by or for AI | 2026-10-02 |
| `www.trawell.in` | Trawell, travel guide | crawl delay of 30 seconds | 404 | not used | no page read | 2026-12-23 |
| `www.trazy.com` | Trazy | open to all but named bots | no page of terms found at `/terms` (404) | not read | no page read | 2026-12-24 |
| `www.trc.com.tw` | Taiwan Railway Corporation (國營臺灣鐵路公司) | none (404) | [copyright statement](https://www.trc.com.tw/tra-tip-web/tip/tip00F/tipF14/view): fair use with the source named, silent on programs | allowed | facts only | 2027-01-02 |
| `treeadventures.co.nz` | Tree Adventures | open | personal, non-commercial use | allowed | facts only | 2026-12-23 |
| `trektajikistan.com` | Trek Tajikistan | open | [bar copying](https://trektajikistan.com/privacy-liability-copyright/): "Nothing from this website (including photos and text) may therefore be copied or stored"; silent on robots, scraping and AI | allowed | a bar on copying is no bar on reading | 2026-10-26 |
| `trendsideas.com` | Trends | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `trenecuador.org` | Tren Ecuador, a guide site to the country's tourist trains | open | [legal notice](https://trenecuador.org/en/legal/), silent on automated reading | allowed | closed paths not read; not the railway's own site, by its legal notice | 2027-01-02 |
| `tresorberlin.com` | Tresor | shop paths closed | [silent on automated reading](https://tresorberlin.com/terms/) | allowed | closed paths not read | 2026-12-22 |
| `www.tretyakovgallery.ru` | State Tretyakov Gallery | some paths closed | silent on programs | allowed | closed paths not read | 2026-12-23 |
| `www.tribalwarrior.org` | Tribal Warrior Aboriginal Corporation | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | `ai-input=yes` | 2026-12-22 |
| `www.tribes.co.uk` | Tribes Travel, a tour firm | some paths closed | none found at the usual addresses | allowed | closed paths not read; facts only | 2027-01-02 |
| `www.tribuna.cu` | Tribuna de La Habana, newspaper | unreachable: the host does not resolve | not read | refused | — | 2026-12-24 |
| `www.tribuneindia.com` | The Tribune, newspaper | `/news/archive/` closed | silent on automated reading | allowed | the archive is not read | 2026-12-23 |
| `trinidadexpress.com` | Trinidad Express (One Caribbean Media) | `*` open but for service paths; `ClaudeBot`, `Claude-Web` and `anthropic-ai` closed, a refusal of training | `/site/terms.html` answers 429 | not read | terms still owed; no page read | 2027-01-02 |
| `trinidadtribune.com` | Trinidad Tribune, a gatherer of other papers' news | `*` open; `ClaudeBot`, `anthropic-ai` and `Claude-Web` closed; Content-Signal search=yes, ai-train=no, use=reference | none found (404) | allowed | a refusal of training refuses no reading; facts only | 2027-01-02 |
| `www.triniview.com` | TriniView | answers 509, over its bandwidth | not read | refused | the site did not answer | 2027-01-02 |
| `trip101.com` | Trip101, a guide | search and rental lists closed | nothing on programs | allowed | nothing refuses | 2026-12-24 |
| `www.tripadvisor.com` | Tripadvisor | `ClaudeBot` under `Disallow: /`, a refusal of training | not read | refused | the home page answers 403 to the fetch tool; the file refuses only training (#2012) | 2026-10-25 |
| `www.tripbase.com` | Cricket Traveling | search and reference allowed, training refused | [terms](https://www.tripbase.com/terms/) forbid robots and data mining | refused | no page of its content read | 2026-12-24 |
| `www.tripcuba.org` | TripCuba, a guide | none (404) | a privacy page only | allowed | only its home page was read | 2026-12-24 |
| `www.triphippies.com` | TripHippies, travel guide | administration path closed | [silent on automated reading](https://www.triphippies.com/terms-of-use/) | allowed | nothing bars reading; facts only; the terms were read after the page | 2026-12-23 |
| `www.tripideas.nz` | TripIdeas | `*` open with `Content-Signal: search=yes,ai-train=no,use=reference`; `ClaudeBot`, `anthropic-ai` and `Claude-Web` under `Disallow: /`, a refusal of training | personal, non-commercial travel planning; no copying or republishing | allowed | read for reference, facts only; every page carries the day it was changed | 2026-12-23 |
| `trippaswhitegroup.com.au` | Trippas White Group | some paths closed; closed for `ClaudeBot` and `anthropic-ai` and `Claude-Web`, which gather for training; a content signal against training | none linked from the pages read | allowed | our reading is no training | 2026-12-22 |
| `tripsavvy.com` | TripSavvy | closes `Claude-User` | not read | refused | robots.txt | 2026-12-23 |
| `www.tripsavvy.com` | Dotdash Meredith (TripSavvy) | disallows `Claude-User` with the other Anthropic agents (`Disallow: /`) | not read | refused | `robots.txt` disallows `Claude-User`, the agent that reads (`Disallow: /`) | 2026-10-25 |
| `tripunder.com` | Trip Under, travel guide | open | [silent on automated reading](https://tripunder.com/terms/) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.trivenicabs.in` | Triveni Cabs, taxi firm with guides | `ClaudeBot` and others allowed everywhere | [silent on automated reading](https://www.trivenicabs.in/terms-and-conditions) | allowed | nothing bars reading; facts only; the terms were read after the pages | 2026-12-23 |
| `www.trivenikalasangam.org` | Triveni Kala Sangam | open but for account paths | [silent on automated reading](https://www.trivenikalasangam.org/terms) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.troiaresort.pt` | Tróia Resort | open | none found | allowed | read as facts | 2026-12-24 |
| `www.trtafrika.com` | TRT Afrika | system paths and search closed | none found | allowed | facts only | 2026-12-24 |
| `www.trthaber.com` | TRT Haber | some paths closed | [bar copying, and loading the servers with automatic programs](https://www.trthaber.com/kullanim-sartlari.html); silent on automated reading | allowed | a limit on load is no bar on reading; one page at a time; facts only | 2026-12-22 |
| `www.trtpark.com` | houses of this block | no such host or no answer | not read | refused | not reachable | 2026-12-24 |
| `www.trtworld.com` | TRT World | some paths closed | bar loading the servers with automatic programs; silent on automated reading | allowed | a limit on load is no bar on reading; one page at a time | 2026-12-22 |
| `www.trvlogue.com` | Trvlogue | 429 | not read | refused | the server refuses programs | 2026-12-24 |
| `tsakhkadzor.am` | Municipality of Tsaghkadzor | none | home page redirects without end | refused | not reachable | 2026-12-24 |
| `tsaritsyno-museum.ru` | Tsaritsyno Museum-Reserve | search and query addresses closed | rules of a visit only | allowed | — | 2026-12-23 |
| `www.tshs.ntpc.gov.tw` | Tamsui Historical Museum, New Taipei City (淡水古蹟博物館) | open | [privacy and security page](https://www.tshs.ntpc.gov.tw/xmdoc/cont?xsmsid=0G350662041155065540), silent on programs | allowed | facts only | 2027-01-02 |
| `www.tsinghua.edu.cn` | Tsinghua University | none (404) | none linked | allowed | facts only | 2026-12-24 |
| `www.ttgasia.com` | TTG Asia | session paths of `index.php` closed | bar use "in any way" | refused | terms | 2026-12-24 |
| `www.ttparliament.org` | Parliament of Trinidad and Tobago | `/wp-admin/` closed | [viewing for personal, non-commercial use; silent on automated reading](https://www.ttparliament.org/terms-of-use/) | allowed | facts only | 2027-01-02 |
| `ttsl.pt` | Transtejo Soflusa, the Tagus ferries | WordPress paths closed | [privacy policy](https://ttsl.pt/politica-de-privacidade-seguranca-e-protecao-de-dados/) only | allowed | — | 2026-12-24 |
| `ttt.live` | TTT Limited, the state's broadcaster | `/wp-admin/` closed | none found (404) | allowed | closed paths not read | 2027-01-02 |
| `tuerkenmarkt.de` | Jürgen Rose (private site) | `/admin/` closed | [silent on automated reading](https://tuerkenmarkt.de/impressum-kontakt/) | allowed | closed path not read | 2026-12-22 |
| `tufenkian.com` | Tufenkian Artisan Carpets (a Shopify shop) | shop paths closed; the training crawlers under `Disallow: /`; also asks agents to have their user install a file of `shop.com`: not followed | [forbid to "spider, crawl, or scrape"](https://tufenkian.com/policies/terms-of-service) | refused | one page was opened before the terms were read to their end; it is deleted and nothing of it is used | 2026-12-24 |
| `tufenkianheritage.com` | Tufenkian Heritage Hotels | some paths closed | legal page: silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.turibus.com.mx` | Turibús | open | on tickets, silent on automated reading | allowed | | 2026-12-23 |
| `turismo-america.com` | Turismo América, a travel guide | open | privacy only | allowed | nothing refuses | 2026-12-24 |
| `turismo.buenosaires.gob.ar` | Ente de Turismo de la Ciudad de Buenos Aires | some paths closed; `Crawl-delay: 10` | no terms page linked | allowed | closed paths not read; one page at a time, at least 10 seconds apart (its `Crawl-delay`) | 2026-10-24 |
| `www.turismo.gob.ec` | Ministerio de Turismo, Ecuador | no such address any more | not read | not read | its name resolves to nothing | 2027-01-02 |
| `turismo.mozentretenimento.co.mz` | Moz Entretenimento | did not answer | not read | refused | no answer | 2026-12-24 |
| `turismo.obidos.pt` | Municipality of Óbidos, tourism | open | privacy page only, silent on reading | allowed | read as facts | 2026-12-24 |
| `turismo.ruminahui.gob.ec` | GAD Municipal de Rumiñahui, tourism | http only, nothing came back | not read | not read | its robots file gave nothing | 2027-01-02 |
| `www.turismoasturias.es` | Sociedad Pública de Gestión y Promoción Turística y Cultural del Principado de Asturias | some paths closed (portal, search, session paths) | [silent on automated reading](https://www.turismoasturias.es/aviso-legal); bars reproduction only for commercial ends | allowed | closed paths not read | 2026-10-26 |
| `turismoi.pe` | Turismoi | open | no terms page linked | allowed | — | 2026-10-02 |
| `turismonerpio.com` | Oficina de Turismo de Nerpio (Ayuntamiento de Nerpio) | open (`User-agent: *` closes only shop paths) | [bar copying](https://turismonerpio.com/aviso-legal): contents "no pueden ser objeto de explotación, reproducción, distribución" without leave; silent on robots, mining and AI | allowed | a bar on copying is no bar on reading | 2026-10-26 |
| `www.turismoroma.it` | Roma Capitale, Dipartimento Grandi Eventi, Sport, Turismo e Moda | open | [silent on automated reading](https://www.turismoroma.it/it/page/copyright) | allowed | — | 2026-10-02 |
| `turkeytravelplanner.com` | Tom Brosnahan, guide | open, a delay of 10 seconds | [silent on automated reading](https://turkeytravelplanner.com/about/Disclaimer.html) | allowed | keep the delay | 2026-12-23 |
| `www.turkisharchaeonews.net` | Turkish Archaeological News | some paths closed, a delay of 10 seconds | none linked | allowed | keep the delay; closed paths not read; cited without `www.` too | 2026-12-23 |
| `www.turkishminute.com` | Turkish Minute, news | some paths closed | none linked, only an imprint on another site | allowed | closed paths not read; cited without `www.` too | 2026-12-22 |
| `www.turkishmuseums.com` | Turkish Museums, the ministry's shop and museum operator | some paths closed | none linked, only privacy and cookie pages | allowed | closed paths not read | 2026-12-22 |
| `www.turkiyegazetesi.com.tr` | Türkiye Gazetesi, newspaper | some paths closed | none linked, only a privacy page | allowed | closed paths not read | 2026-12-22 |
| `www.turkiyetoday.com` | Türkiye Today | some paths closed | none linked, only a privacy page and a newsroom AI policy | allowed | closed paths not read | 2026-12-22 |
| `turkyahudileri.com` | the Jewish community of Turkey | none (404) | none linked | allowed | no robots file, nothing bars reading | 2026-12-23 |
| `www.tusbuenasnoticias.com` | Tus Buenas Noticias | closes /buscador | none linked | allowed | closed path not read | 2026-12-23 |
| `www.tutu.ru` | ООО «Новые Туристические Технологии» (licensee; rights holder Globus Media LLC), Туту.ру | some paths closed | [silent on automated reading](https://www.tutu.ru/2read/legal_information/legal_tuturu/) | allowed | closed paths not read | 2026-10-16 |
| `tv-turm.de` | TV-Turm Alexanderplatz Gastronomiegesellschaft | open to `*` | [silent on automated reading](https://tv-turm.de/en/legal-notice/) | allowed | nothing bars reading | 2026-12-22 |
| `www.tv6tnt.com` | TV6 (One Caribbean Media) | as `trinidadexpress.com` | [read: silent on automated reading](https://www.tv6tnt.com/site/terms.html) | allowed | facts only | 2027-01-02 |
| `www.tvtower.ru` | Ostankino Tower | bots by name closed, `anthropic-ai` and `ChatGPT-User` among them; `*` open but for `/search` and some words | none on programs | allowed | a refusal of training refuses no reading (#2012) | 2026-12-23 |
| `twogoplaces.com` | Two Go Places, travel blog | open | [silent on automated reading](https://twogoplaces.com/terms/) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.twooceansmarathon.org.za` | Two Oceans Marathon NPC | open | race entry terms as a PDF | allowed | read: no ban on programs | 2026-12-23 |
| `tzar.ru` | ГМЗ «Царское Село» (State Museum-Reserve Tsarskoye Selo) | some paths closed (`/admin/`, `/search/`, user paths) | [bar copying](https://tzar.ru/terms): material «не может быть воспроизведено целиком или частично в любой форме» without written consent; silent on robots, mining and AI | allowed | a few pages, one at a time: a bar on copying is no bar on reading | 2026-12-13 |
| `tzg.com.au` | Tonkin Zulaikha Greer, architects | seven paths closed | none found | allowed | — | 2026-12-22 |
| `ucca.org.cn` | UCCA | none (404) | [ask for UCCA's permission in writing](https://ucca.org.cn/user-terms/) | refused | the terms; only they and the home page were opened | 2026-12-24 |
| `www.uccla.pt` | UCCLA, the union of Portuguese-speaking capital cities | service paths closed | none (404 at the usual addresses) | allowed | nothing refuses; facts only | 2026-12-24 |
| `www.ucl.ac.uk` | University College London | some paths closed | the disclaimer is silent on automated reading | allowed | closed paths not read | 2026-12-23 |
| `udecott.com` | Urban Development Corporation of Trinidad and Tobago | `/wp-admin/` closed, `Crawl-delay: 10` | none found | allowed | closed paths not read | 2027-01-02 |
| `udn.com` | United Daily News Group | the file bars use "for large language models (LLMs), machine learning and/or artificial intelligence-related purposes"; `Claude` and `ClaudeBot` under `Disallow: /` | not read | refused | its notice bars AI use | 2027-01-02 |
| `www.uh.cu` | Universidad de La Habana | asked, nothing kept | not read | not read | its home page asked once by mistake; nothing of it used | 2026-12-24 |
| `uk.trip.com` | Trip.com Travel Singapore Pte. Ltd. | some paths closed | [silent on automated reading](https://www.trip.com/contents/service-guideline/terms.html) | allowed | the terms bar only "an unreasonably large data load" and reproducing or reselling the site. Since January 2027 an attraction's page leads to a check for robots, which is not followed; a city's page and a list of tickets answer | 2027-01-02 |
| `ulasav.csb.gov.tr` | Çevre, Şehircilik ve İklim Değişikliği Bakanlığı | not reached: timed out | not reached | not read | one try of 12 s | 2026-12-23 |
| `ulikhanyanclub.com` | Ulikhanyan Jazz Club | misspelled, names no agent it closes the site to | none linked from the home page | allowed | facts only | 2026-12-24 |
| `www.ulisboa.pt` | University of Lisbon | 403 | not read | refused | its door | 2026-12-24 |
| `ultimasnoticias.com.ve` | Últimas Noticias, a newspaper of Caracas | service paths closed | privacy only | allowed | nothing refuses | 2026-12-24 |
| `ultimate-animals.com` | Ultimate Animals | WordPress paths closed | [Terms](https://ultimate-animals.com/terms-and-conditions/) | allowed | read: no ban on programs | 2026-12-23 |
| `www.ulus29.com` | Ulus 29, restaurant | open, and names `ClaudeBot` as allowed | none linked, only a cookie page | allowed | nothing bars reading | 2026-12-23 |
| `um.mos.ru` | «Узнай Москву» interactive city guide (publisher not named on the page) | some paths closed | no terms page linked | allowed | closed paths not read | 2026-10-16 |
| `www.umf.org.nz` | UMF Honey Association | not the reason | bar automated copying | refused | the terms | 2026-12-24 |
| `umhambi.blogspot.com` | TravelComments.com blog | /search closed | none found | allowed | the posts are open | 2026-12-23 |
| `www.umweltbundesamt.de` | Umweltbundesamt (German Environment Agency) | some paths closed, `Crawl-delay: 10` | [silent on automated reading](https://www.umweltbundesamt.de/impressum) | allowed | closed paths not read; one page at least 10 s apart (the brochure URL answered 404) | 2026-10-26 |
| `unamglobal.unam.mx` | UNAM Global | closes /wp-admin/ | only a privacy notice | allowed | closed path not read | 2026-12-23 |
| `www.unc.mil` | United Nations Command | 403 | not readable | refused | refuses programs; my script still asked its home page and usual terms paths after the 403, nothing was read | 2026-12-24 |
| `www.uncommoncaribbean.com` | Uncommon Caribbean, a travel blog | open | privacy policy only; terms 404 | allowed | facts only | 2027-01-02 |
| `uncorneredmarket.com` | Uncornered Market, a travel blog | open | none found at the usual addresses | allowed | facts only | 2027-01-02 |
| `www.understanding-islam.com` | Understanding Islam | open | none found | allowed | facts only | 2026-12-24 |
| `www.uneca.org` | UN Economic Commission for Africa | open but for admin paths | silent on automated reading | allowed | facts only | 2026-12-23 |
| `unesco-iicas.org` | International Institute for Central Asian Studies | unreachable (expired certificate) | not read | refused | no `robots.txt` to read | 2026-12-22 |
| `www.unesco.de` | Deutsche UNESCO-Kommission | addresses with queries closed, crawl delay 30 s | [silent on automated reading](https://www.unesco.de/impressum/) | allowed | closed addresses not read; `www.immaterielles-kulturerbe.de` leads here | 2026-12-22 |
| `unesco.maps.arcgis.com` | UNESCO World Heritage Centre, on Esri's ArcGIS Online | open | not read: Esri's [master agreement](https://www.esri.com/en-us/legal/terms/full-master-agreement) page is an index, and the Sites Navigator layer's own description bars redistribution and bulk harvesting without UNESCO's written permission | allowed | metadata only: the layer's description and fields are read, its geometry is neither copied nor harvested (#2652's study) | 2026-12-13 |
| `www.unesco.org` | UNESCO | `ClaudeBot` grouped with GPTBot, CCBot and others under `Disallow: /`; `Content-Signal: search=yes,ai-input=yes,ai-train=no`; `*` open | [bar mining, bar automated access, bar AI use, allow](https://www.unesco.org/en/terms-use): § 5 permits "retrieval of individual Materials by an Artificial Intelligence System" to answer a user's query, crediting UNESCO, keeping nothing beyond the answer, with no bulk extraction (terms of 2026-09-15) | allowed | the file refuses training and signals `ai-input=yes`, and the terms' § 5 is the leave: a few pages, one at a time, UNESCO credited (#2012) | 2026-10-25 |
| `www.unhyeongung.or.kr` | Unhyeongung | none | not read: every page answers with a script that sets a cookie against programs | refused | nothing but that script was served | 2026-12-24 |
| `www.uniindia.com` | United News of India | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `uniquemozambique.com` | Unique Mozambique, a travel agent | none (404) | none (404) | allowed | nothing refuses; facts only | 2026-12-24 |
| `unitedcoffeehouse.in` | United Coffee House's own site | none (404) | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `www.unitypark.et` | Unity Park | not read: the certificate fails | not read | refused | a certificate that fails is not worked around | 2026-12-23 |
| `unitypark.et` | Unity Park | none (answers with an app page) | none linked | allowed | an app with placeholder text; not a source | 2026-12-23 |
| `www.universalbeijingresort.com` | Universal Beijing Resort | no answer | not read | refused | its robots file could not be read | 2026-12-24 |
| `www.universum.unam.mx` | Universum (UNAM) | closes /galerias/ | none found | allowed | closed path not read | 2026-12-23 |
| `www.unotv.com` | UnoTV | `*` open, ten paths closed (/noticias/ among them) | bar copying and reproduction, silent on automated reading | allowed | facts only; closed paths not read; one article was read just before the terms were found | 2026-12-23 |
| `www.untourism.int` | UN Tourism | open | the copyright page permits visits and downloads | allowed | — | 2026-12-23 |
| `upforest.gov.in` | Uttar Pradesh Forest Department | no answer | not read | refused | did not answer on this day | 2026-12-23 |
| `upload.wikimedia.org` | Wikimedia Foundation, the picture files of Commons | open but `/wikipedia/commons/archive/` | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use), as `commons.wikimedia.org` | allowed | thumbnails only, a few, one at a time | 2026-12-27 |
| `www.uppercrustindia.com` | UpperCrust, a food magazine of India | open | none found at the usual addresses | allowed | facts only | 2027-01-02 |
| `uptdmuseumbali.com` | Bali Museum's office | open | not read | allowed | no page read | 2026-12-22 |
| `uptogo.com.tw` | UpToGo, a travel site, Taiwan | answers 403 with a challenge | not read | refused | the site turns programs away | 2027-01-02 |
| `uptourism.gov.in` | Uttar Pradesh Tourism | no answer | not read | refused | no page could be opened in December 2026 | 2026-12-23 |
| `urbanacres.in` | Urban Acres, city news | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `utaliismz.go.tz` | Ministry of Tourism and Heritage of Zanzibar, its tourism and heritage sites | open | none found at the usual addresses | allowed | facts only | 2027-01-02 |
| `utengule.com` | Utengule Coffee Lodge, which owns the Zanzibar Coffee House | open but for one parameter; signals `search=yes`, `ai-input=yes` | none found at the usual addresses | allowed | the closed parameter is not read; facts only | 2027-01-02 |
| `www.utsc.utoronto.ca` | University of Toronto Scarborough | some paths closed | none linked | allowed | closed paths not read | 2026-12-23 |
| `uwispace.sta.uwi.edu` | University of the West Indies, St Augustine, repository | search, admin and submission paths closed; old copying bots named | none found (`/terms-and-conditions` 404, the others time out) | allowed | closed paths not read; each work keeps its author's rights: facts only | 2027-01-02 |
| `uww.org` |  | allows | not read | not read | only robots.txt read | 2026-12-24 |
| `uz.kursiv.media` | Kursiv Uzbekistan, news | groups for Yandex and others, some paths closed | [bar reproduction without written permission](https://uz.kursiv.media/privacy-policy/); silent on robots, mining and AI | allowed | a bar on copying is no bar on reading; two articles read, on Bibi-Khanym and Afrasiab | 2026-12-22 |
| `uz.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open, a few pages, one at a time | 2026-12-22 |
| `uza.uz` | National News Agency of Uzbekistan | open but for `/api/` and `/monitoring` | none linked from the page read | allowed | one article read, on Islam Karimov's mausoleum | 2026-12-22 |
| `uzbekistan.travel` | ГУП «Национальный PR-центр» (State Unitary Enterprise National PR-centre), Uzbekistan | none | [bar mass copying by script](https://uzbekistan.travel/ru/polzovatelskoe-soglashenie/) | allowed | the user agreement bars "automated scripts for mass copying of materials", which a few pages read for names is not; a few pages, one at a time | 2026-10-02 |
| `www.uzdaily.uz` | UzDaily, news | open, `Claude-User` named and allowed | [bar automated tools for collecting data without a written agreement](https://www.uzdaily.uz/ru/footer/pravila/) (§ 3 (д)) | refused | the terms; three articles were opened before the clause was noticed, and nothing of them is counted | 2026-12-22 |
| `v.daum.net` | Kakao, Daum news | closed to Claude-User and ClaudeBot | not read | refused | no page read | 2026-12-24 |
| `www.valverdepalacioseteais.com` | Valverde Sintra Palácio de Seteais | `/manutencao/` closed | bar copying, silent on programs | allowed | facts only | 2026-12-24 |
| `www.vaticannews.va` |  | read | not read | not read | only robots.txt read; no page opened | 2026-12-24 |
| `vdnh.ru` | VDNKh | `*` open; scrapers by name closed | none linked | allowed | addresses need the last slash | 2026-12-23 |
| `www.vedomosti.ru` | Vedomosti | every `?` closed | not read | not read | terms still owed; no page read | 2026-12-23 |
| `www.vefa.com.tr` | Vefa Bozacısı | none (404) | [bar copying](https://www.vefa.com.tr/index.php?dil=tr&sayfa=telif_haklari) | allowed | a bar on copying is no bar on reading; facts only | 2026-12-23 |
| `vem.am` | Vem radio | none | [bar robots](https://vem.am/terms-and-conditions): no bots or scripts without written leave | refused | the terms | 2026-12-24 |
| `venezuelatuya.com` (and `www.venezuelatuya.com`) | VENEZUELATUYA.COM, S.A. (Venezuela Tuya, a travel guide and agency of Venezuela) | some paths closed (`/222/dat/`, `/900/dat/`, `/902/dat/`, `/net/`, one page); no Anthropic agent named; the same file through the fetch tool and to an ordinary client | [bar copying](https://www.venezuelatuya.com/siteinfo/condicionesdeuso.htm): § 2, the site is "único y exclusivamente para uso personal" and "Se prohíbe su modificación sin autorización previa, reproducción, duplicación, copia"; § 7 allows its information in non-commercial articles with the URL credited; silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; names only recorded; a few pages, one at a time; closed paths not read | 2026-12-17 |
| `www.venuesnsw.com` | Venues NSW | open | none on reading | allowed | nothing bars a reader | 2026-12-22 |
| `www.veracel.com.br` | Veracel Celulose S.A. | a few form paths closed; `/wp-content/uploads/` closed to named AI agents (`GPTBot`, `ChatGPT-User`, others), none of them Anthropic's | no terms page linked (privacy notice only) | allowed | the PDF uploads were not read, in keeping with the file's evident intent toward reading agents | 2026-10-26 |
| `www.verdictum.in` | Verdictum, law reports | open | no terms page found | allowed | nothing bars reading; facts only | 2026-12-23 |
| `vergelegen.co.za` | Vergelegen Estate | open | read: no ban on programs | allowed | terms | 2026-12-23 |
| `veriportali.tuik.gov.tr` | TÜİK | open | not read | not read | not used | 2026-12-23 |
| `vernisazh-izmailovo.ru` | not known | not reached | not read | refused | the name does not resolve | 2026-12-23 |
| `www.vertigemazul.com` | Vertigem Azul, dolphin boats | not read | not read | refused | timed out | 2026-12-24 |
| `www.vetogate.com` | Vetogate | open | no terms page linked, a privacy page only | allowed | one page read | 2026-12-22 |
| `www.vgm.gov.tr` | Directorate General of Foundations | open | none linked, only a privacy page | allowed | nothing bars reading | 2026-12-22 |
| `vi.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open; a few pages, one at a time; closed paths not read | 2026-10-26 |
| `viajacongus.com` | a travel guide in Spanish and English | open | none (404) | allowed | nothing refuses; facts only | 2026-12-24 |
| `www.viajecomigo.com` | Viaje Comigo (Portuguese travel blog) | some paths closed (`/wp-admin/`, `/wp-includes/`, `/xmlrpc.php`) | no terms page linked (contacts only) | allowed | — | 2026-12-18 |
| `www.viajeros.com` | — | none | not read | allowed | — | 2026-10-02 |
| `www.viajeroscallejeros.com` | Viajeros Callejeros 2021 SL | `ClaudeBot`, `anthropic-ai`, `Claude-Web` under `Disallow: /`; `Content-Signal: search=yes,ai-train=no`; `*` open | [silent on automated reading](https://www.viajeroscallejeros.com/aviso-legal/) | refused | the home page answers 403 to the fetch tool; the file refuses only training (#2012) | 2026-10-25 |
| `viajes.nationalgeographic.com.es` | — | answers a challenge | not read | refused | answers 403 or a challenge page | 2026-10-02 |
| `www.viajescuba.org` | Viajes Cuba | some paths closed | none linked from the home page | allowed | closed paths not read | 2026-12-24 |
| `www.vialand.com` | Vialand, theme park | `Disallow: /` | not read | refused | its `robots.txt` | 2026-12-23 |
| `www.viamichelin.com` | Manufacture Française des Pneumatiques Michelin (ViaMichelin) | allows Anthropic agents by name | [bar automated access](https://www.viamichelin.com/magazine/general-terms-and-conditions-of-use/) | refused | terms bar robots, automated access or mining, with no leave for an AI agent | 2026-10-02 |
| `www.viamichelin.fr` | Manufacture Française des Pneumatiques Michelin (ViaMichelin) | allows Anthropic agents by name | [bar automated access](https://www.viamichelin.fr/magazine/conditions-generales-dutilisation/) | refused | terms bar robots, automated access or mining, with no leave for an AI agent | 2026-10-02 |
| `viatravelers.com` | ViaTravelers | some paths closed; names `Claude-User` as allowed; `ClaudeBot` under `Disallow: /`, a refusal of training | [silent on automated reading](https://viatravelers.com/terms-of-service/) | allowed | closed paths not read | 2026-12-22 |
| `www.vicinity.com.au` | Vicinity Centres | a web page, no rules | not read | refused | the site refuses programs (403) | 2026-12-22 |
| `victor-hambardzumyan.mus.am` | Victor Ambartsumian House-Museum | not read: the certificate has expired | not read | refused | a certificate that fails is not worked around | 2026-12-24 |
| `victorianweb.org` | The Victorian Web | open | none found | allowed | nothing bars reading; one page | 2026-12-23 |
| `victorymuseum.ru` | Victory Museum | closes `ClaudeBot` only | silent on programs | allowed | the group of `*` is open | 2026-12-23 |
| `villagetortues.org` | Village des Tortues | no answer | not read | refused | the address does not resolve | 2026-12-24 |
| `www.villededakar.sn` |  | no answer | not read | refused | the host does not answer | 2026-12-24 |
| `www.vindeconstance.com` | Klein Constantia | open | none linked | allowed | robots.txt; an age gate only, nothing used | 2026-12-23 |
| `vinehopper.co.za` | Vine Hopper | open | none linked | allowed | robots.txt | 2026-12-23 |
| `www.vinhosdelisboa.com` | Comissão Vitivinícola da Região de Lisboa | Shopify's shop paths closed; its comments ask an assistant to have its user install a file of shop.com | not read | not used | only `robots.txt` was read | 2026-12-24 |
| `www.vinography.com` | Vinography (Alder Yarrow) | `GPTBot` and `CCBot` under `Disallow: /`; `*` open but two paths | only a privacy policy linked | allowed | one article read | 2026-12-23 |
| `virgendeguadalupe.org.mx` | Basílica de Guadalupe | closes /wp-admin/ | only a privacy notice | allowed | closed path not read | 2026-12-23 |
| `www.virgendelpanecillo.com` | the Virgin of El Panecillo, its own site | fails to open a secure connection | not read | refused | TLS handshake fails | 2027-01-02 |
| `virtualhistoricalpark.finearts.go.th` | Fine Arts Department | no answer | not read | not read | no connection | 2026-12-24 |
| `visao.pt` | Visão, a news magazine (Trust in News) | service paths closed | the publisher's terms bar copying and use of the contents without leave; nothing on programs | allowed | a bar on copying is no bar on reading; facts only | 2026-12-24 |
| `visi.co.za` | VISI | open | bar web crawlers and spiders without written consent | refused | terms, read after one of its pages; nothing used | 2026-12-23 |
| `visit-gem.com`, `tickets.gem.eg` | Grand Egyptian Museum (its visitors' site and its ticket shop) | answers "Request Rejected" | not read | refused | two pages were asked for before the answer for `robots.txt` was seen; nothing from them is used | 2026-12-22 |
| `visit-gunma.jp` | Gunma Prefecture (Gunma Official Tourist Guide) | none (the address answers an error page that redirects home) | [bar copying](https://visit-gunma.jp/en/site-policy/): materials "may not be reproduced, distributed ... without permission"; silent on robots, mining and AI | allowed | a bar on copying is no bar on reading | 2026-10-26 |
| `visit.auschwitz.org` | Auschwitz-Birkenau State Museum, booking | none (404) | [visiting rules](https://visit.auschwitz.org/regulamin.html), silent on automated reading | allowed | facts only | 2026-12-24 |
| `visit.istanbul` | İstanbul Büyükşehir Belediyesi | none | no terms page linked | allowed | — | 2026-10-02 |
| `visit.rashtrapatibhavan.gov.in` | President's Secretariat, visits | none (404) | silent on automated reading; [no reproduction without permission](https://visit.rashtrapatibhavan.gov.in/copyright-policy) | allowed | facts only, no text or picture taken | 2026-12-23 |
| `visitarmenia.travel` | Visit Armenia | open | none found, in the usual addresses or on the home page | allowed | no publisher found; a second page is looked for | 2026-12-24 |
| `visitbali.id` | Bali's tourism portal | open (`*` with an empty `Disallow`) | a terms page that shows no text without its script | allowed | judged on `robots.txt` | 2026-12-22 |
| `www.visitbeijing.com.cn` | Beijing's tourist bureau, Chinese | open | [bar reprinting](https://www.visitbeijing.com.cn/website-statement) | refused | the certificate of its article pages has expired | 2026-12-24 |
| `www.visitberlin.de` | Berlin Tourismus & Kongress GmbH (visitBerlin) | some paths closed | [silent on automated reading](https://www.visitberlin.de/en/legal-notice) | allowed | closed paths not read | 2026-10-16 |
| `www.visitbluemountains.com.au` | Blue Mountains Tourism | open | no terms page linked | allowed | — | 2026-10-02 |
| `www.visitbondibeach.com` | Visit Bondi Beach | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `www.visitcascais.com` | Associação de Turismo de Cascais | open | bar use and copying without approval, silent on programs | allowed | facts only | 2026-12-24 |
| `www.visitdenmark.com` | VisitDenmark | some paths closed | no terms page linked (data protection notice only) | allowed | — | 2026-10-24 |
| `www.visitdublin.com` | Fáilte Ireland (Visit Dublin) | none (404) | [not read](https://www.discoverireland.ie/terms-of-use-and-disclaimer) | allowed | judged on `robots.txt` alone; read, nothing counted | 2026-10-25 |
| `visiteburkina.com` | Visite Burkina | `/api/` and `/private/` closed; `ClaudeBot` under `Disallow: /`, a refusal of training | no terms page linked | allowed | — | 2026-12-22 |
| `visitesaopaulo.com` | Visite São Paulo | some paths closed (`/wp-admin/`) | no terms page linked | allowed | closed paths not read | 2026-12-16 |
| `visitethiopia.et` | Ethiopian Tourism (Visit Ethiopia) | open | no terms page linked | allowed | — | 2026-10-02 |
| `www.visitezlesenegal.com` | Agence Sénégalaise de Promotion Touristique | open | no terms page linked | allowed | — | 2026-10-02 |
| `visitgangnam.net` | Gangnam District, tourism | open, AI programs named as allowed | none linked | allowed | - | 2026-12-24 |
| `www.visitheritage.co.nz` | Heritage New Zealand Pouhere Taonga | none: the address answers with a page | those of `www.heritage.org.nz` | allowed | as `www.heritage.org.nz` | 2026-12-23 |
| `www.visitiran.ir` | Ministry of Cultural Heritage, Tourism and Handicrafts of Iran | open | no terms page linked | allowed | — | 2026-10-02 |
| `visitkrakow.com` | visitkrakow.com (no publisher named; footer: "© 2013–2026 visitkrakow.com", an Amazon Associates affiliate) | `ClaudeBot` and `anthropic-ai` under `Disallow: /`, a refusal of training; `Claude-User` and `Claude-SearchBot` under `Allow: /`; `*` closes WordPress paths, query strings and archive pages, `Crawl-delay: 10` | no terms page linked (privacy policy only) | allowed | a refusal of training refuses no reading (#2012); closed paths not read; nothing of it counted, since no publisher stands behind its selection | 2026-11-04 |
| `www.visitlasvegas.com` | Las Vegas Convention and Visitors Authority | some paths closed | no terms page linked (footer: privacy policy only); the terms URLs tried answer 403 | allowed | the article page answered the fetch tool | 2026-10-24 |
| `www.visitlisboa.com` | Turismo de Lisboa – Associação Turismo de Lisboa, Visitors & Convention Bureau (ATL) | none (a comment and no directive, read through the fetch tool and as an ordinary client alike); no usage signal; `/.well-known/tdmrep.json` answers 500 | [bar copying](https://www.visitlisboa.com/en/p/terms-and-conditions): "The entire text and image content of the Platform is published with protection of copyright"; ATL "reserves the right to file for legal action against the authors of any copy, reproduction or other unauthorised use of the content of the Platform"; silent on robots, automated access, scraping, mining and AI | allowed | a bar on copying is no bar on reading; names only recorded; its `/en/places/filter` directories are an index of everything and were not counted | 2026-11-01 |
| `visitmalopolska.pl` | Małopolska Region | `/documents/` and system paths closed, Meta's bots in part | [privacy page](https://visitmalopolska.pl/en_GB/polityka), silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.visitmozambique.net` | not named on the site (domain registered 2017, no organisation given) | open (`Allow: /`) | no terms page linked | allowed | — (it names no publisher, so it was not taken as a source from inside the country, and nothing of it is counted) | 2026-12-18 |
| `www.visitnampula.co.mz` | a tourist guide to Nampula Province | the name does not resolve | not reached | refused | the site did not answer | 2026-12-24 |
| `www.visitnsw.com` | Destination NSW | open | [silent on automated reading](https://www.visitnsw.com/terms-of-use) | allowed | — | 2026-10-02 |
| `visitorcenter.ntu.edu.tw` | Visitor Center of National Taiwan University | no robots.txt (404) | none found | allowed | facts only | 2027-01-02 |
| `visitpaarl.co.za` | once the Paarl visitor office | - | - | not to use | leads to another site, spekboom.org | 2026-12-23 |
| `visitpalmela.pt` | Municipality of Palmela, tourism | open | none found | allowed | `turismo.cm-palmela.pt` leads here | 2026-12-24 |
| `www.visitphilly.com` | Visit Philadelphia | some paths closed; no Anthropic agent named | [bar robots save as robots.txt authorizes](https://www.visitphilly.com/terms-of-use/): "Use any robot, spider, site search/retrieval application, or other device to retrieve, scrape or index any portion … except as expressly authorized by Visit Philadelphia in its robots.txt files" | refused | the leave lies in `robots.txt`, which names no Anthropic agent; nothing of it read | 2026-10-24 |
| `www.visitportugal.com` | Turismo de Portugal, I.P. | one `*` group, `Crawl-delay: 1`, Drupal system paths and `/print/` closed; no Anthropic group; `/.well-known/tdmrep.json` 404 | not read | refused | every page answers an Anubis challenge screen set up, in its own words, to block AI scrapers; no page of it reaches the fetch tool | 2026-11-01 |
| `www.visitqatar.qa` | Qatar Tourism | names `ClaudeBot` with the same rules as every agent (`Allow: /`, a few paths closed) | [silent on automated reading](https://www.visitqatar.qa/intl-en/legal/terms-and-conditions) | allowed | closed paths not read; no page read | 2026-10-24 |
| `visitquito.ec` | Empresa Pública Metropolitana de Gestión de Destino Turístico (Quito Turismo) | some paths closed (WordPress paths, search, feeds, `/tag/`, `/author/`); no group names an Anthropic agent; the same file through the fetch tool | no terms page linked (a privacy policy only, [PDF](https://visitquito.ec/wp-content/uploads/2026/02/politica-de-privacidad-pdp-signed-signed.pdf)) | allowed | closed paths not read; its listing pages (`/culture/`, `/experiences/`) draw their content by script, its articles do not | 2026-11-04 |
| `www.visitsanya.com` | Sanya Tourism Board (footer: "Copyright © 2026 Sanya Tourism Board"); a 简体中文 edition under `/zh/` | some paths closed (`User-agent: *` closes the search paths only); no Anthropic agent named; the same file through the fetch tool and to an ordinary client | [bar robots, bar mining](https://www.visitsanya.com/terms-of-use), § 4(iii): the user may not "systematically collect and use of any data and/or content including the use of any data spiders, robots, and/or similar data gathering, mining or extraction methods" | refused | terms bar robots and mining, with no leave for an AI agent; nothing of it read beyond the home page and the terms | 2026-12-18 |
| `www.visitsaudi.com` | Saudi Tourism Authority | some paths closed | not read: [the terms page](https://www.visitsaudi.com/en/terms-and-conditions) renders by script | allowed | judged on `robots.txt` alone; its pages render by script and nothing could be read | 2026-10-24 |
| `www.visitsealife.com` | Sea Life (Merlin Entertainments) | one path closed | [terms of sale, silent on automated reading](https://www.visitsealife.com/sydney/policies/terms-conditions/) | allowed | — | 2026-12-22 |
| `visitseattle.org` | Visit Seattle | some paths closed | [bar robots](https://visitseattle.org/terms-of-use/): "including, without limitation, using bots or spiders to scrape any content" | refused | terms bar robots and scraping; nothing of it read | 2026-10-24 |
| `www.visitsenegal.sn` | Visit Senegal | no answer | not read | refused | the address does not resolve | 2026-12-24 |
| `www.visitsesimbra.pt` | Municipality of Sesimbra, tourism | open; closes training robots only (`ai-train=no`) | reserve copying, silent on reading | allowed | facts only | 2026-12-24 |
| `visitsetubal.com` | Municipality of Setúbal, tourism | open | none found | allowed | read as facts | 2026-12-24 |
| `visitsilkroad.org` | Visit Silk Road | open; `Crawl-Delay: 3` | none linked | allowed | one page read, on the Jewish quarter of Samarkand | 2026-12-22 |
| `www.visitsingapore.com` | Singapore Tourism Board | some paths closed | [bar robots](https://www.visitsingapore.com/terms-of-use/): "use any robot, spider, other automatic device, or manual process to monitor or copy any pages within the websites or the Content without STB's prior written permission" | refused | terms bar robots, with no leave for an AI agent; nothing of it read | 2026-10-24 |
| `visitsintra.travel` | Câmara Municipal de Sintra, tourism | a delay of 60 s | not read | not used | timed out | 2026-12-24 |
| `www.visitstellenbosch.org` | Visit Stellenbosch | open | only a privacy page | allowed | robots.txt | 2026-12-23 |
| `www.visitthailandtoday.com` | Visit Thailand Today (guide) | `/api/`, `/search`, `/go/`, filtered lists and others closed | [bar copying, scraping or republishing "substantial parts" without permission](https://www.visitthailandtoday.com/terms) | allowed | facts only; 19 pages of places and one guide read one by one, no lists; no more than single pages | 2026-12-24 |
| `www.visittheusa.com` | Brand USA | unavailable (answers 403), which allows (RFC 9309 § 2.3.1.3) | not read | allowed | the article page answered the fetch tool; read, nothing counted (its headings name themes, not works) | 2026-10-24 |
| `visittrinbago.tt` (and `www.visittrinidad.tt`, which redirects there) | Tourism Trinidad Limited (visitTrinbago; the terms say only "we") | some paths closed (`User-Agent: *` closes `/wp-admin/` and `/wp-content/plugins/`); no Anthropic agent named; no usage signal; the same file through the fetch tool and to an ordinary client | [bar copying](https://visittrinbago.tt/terms-of-use/): 1.1 "The material on this website must not be republished online or offline without our permission", 1.2 "must not be reproduced without our prior consent"; silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading; names only recorded; closed paths not read; a few pages, one at a time; its attractions directory is not counted | 2026-12-17 |
| `www.visitwollongong.com.au` | Destination Wollongong | open | none on reading | allowed | nothing bars a reader | 2026-12-22 |
| `visityerevan.am` | Yerevan Municipality | none | [silent on automated reading](https://visityerevan.am/terms-of-use/en/) | allowed | — | 2026-10-02 |
| `visitzanzibar.go.tz` | Zanzibar Commission for Tourism | none (404) | none found at the usual addresses | allowed | facts only | 2027-01-02 |
| `www.visorando.com` | Visorando, a guide to walks | component paths closed | read: a privacy policy, nothing on programs; no other terms linked | allowed | nothing refuses | 2026-12-27 |
| `vistaalegre.com` | Vista Alegre | read | none found (404) | not used | no terms to read | 2026-12-24 |
| `www.vistazo.com` | Revista Vistazo, Ecuador | some paths closed (`/search`, `/user/`, `/web/`) | no terms page linked | allowed | closed paths not read | 2027-01-02 |
| `www.viuvalamego.com` | Viúva Lamego | a delay for named crawlers; `*` open | [bar copying](https://www.viuvalamego.com/pt/termos-e-condicoes/), silent on reading | allowed | facts only | 2026-12-24 |
| `vivarium.org.ec` | Fundación Herpetológica Gustavo Orcés, Quito | open | no terms page linked | allowed | — | 2027-01-02 |
| `www.vivelatino.com.mx` | OCESA | read | personal use only, no copying | not used | | 2026-12-23 |
| `www.viveusa.mx` | EL UNIVERSAL, Compañía Periodística Nacional (ViveUSA) | some paths closed (`User-agent: *` closes `/files/`) | [bar automated access](https://www.viveusa.mx/terminos-y-condiciones/): users may not use "cualquier otro medio automático de obtener listas de usuarios u otra información de o a través del SITIO WEB" | refused | terms bar obtaining information from the site by automated means, with no leave for an AI agent; its world-monuments gallery, fetched before the terms were read, is not counted | 2026-10-24 |
| `www.vividsydney.com` | Vivid Sydney (Destination NSW) | does not bar `Claude-User` from what was read | personal, non-commercial copying | allowed | — | 2026-12-22 |
| `vladmuseum.ru` | Vladimir and Suzdal museum-reserve | queries, `/search/`, `/auth/`, `/about/news/novosti/` and others closed | `/ru/posetitelyam/rule/`: visiting rules, silent on the site's text and on programs | allowed | closed paths not read | 2026-12-23 |
| `www.voaafrica.com` | Voice of America | some paths closed | silent on automated reading | allowed | closed paths not read | 2026-12-23 |
| `www.voaportugues.com` | Voice of America in Portuguese | service paths closed | none found | allowed | nothing refuses | 2026-12-24 |
| `www.vokrugsveta.ru` | Vokrug Sveta (Вокруг света) magazine | some paths closed (`/company/`, `/blogs/`, `/country/`, `/encyclopedia/` among them); no Anthropic agent named | [not read](https://www.vokrugsveta.ru/company/user_agreement/): the user agreement sits under `/company/`, which `robots.txt` closes | allowed | judged on `robots.txt` alone; closed paths not read | 2026-10-24 |
| `volcano.si.edu` | Smithsonian Institution, Global Volcanism Program | `Content-Signal: search=yes, ai-train=no, use=reference`; `ClaudeBot` closed, a refusal of training | not read | refused | the home page answers 403 | 2027-01-02 |
| `www.voloscontato.it` | Apiweb srl (Voloscontato) | some paths closed | [no terms page linked](https://www.voloscontato.it/privacy) (privacy page silent) | allowed | closed paths not read | 2026-10-24 |
| `voyasee.com` | Voyasee, travel guide | open | [silent on automated reading](https://voyasee.com/disclaimer/) | allowed | nothing bars reading; facts only | 2026-12-23 |
| `vpmon.ru` | Vysokopetrovsky Monastery | every address with a `?` closed; site-copying programs named and closed | none linked | allowed | our agent is not among the named; no address with a `?` read | 2026-12-23 |
| `www.vulkane.net` | Marc Szeglat | some paths closed | none linked | allowed | — | 2026-12-23 |
| `waddensea-worldheritage.org` | not read | unreachable (the connection closed with no answer) | not read | refused | unreachable on 2026-12-06 and on this date; to be read again | 2026-12-13 |
| `wadowice.pl` | Town of Wadowice | only `/wp-admin/` closed | [cookies page](https://wadowice.pl/polityka-cookies/), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `www.wadowicejp2.pl` | Presentation of the Virgin Mary parish, Wadowice | nothing closed | none found: no link in the footer, guessed addresses answer 404 | allowed | facts only | 2026-12-24 |
| `www.waihekewine.co.nz` | Waiheke Wine Growers Association | shop paths closed (Shopify) | the terms page answers 404 | allowed | judged on robots.txt; the same request in robots.txt: not followed | 2026-12-23 |
| `www.waihekewinetours.co.nz` | Ananda Tours | none (404) | none linked | allowed | home page only | 2026-12-23 |
| `www.waitakereranges.org.nz` | Waitākere Ranges Protection Society | some paths closed | no terms page found | allowed | nothing of it is cited | 2026-12-23 |
| `www.waiukutown.co.nz` | Waiuku Town | none (404) | no terms page found | allowed | nothing refuses | 2026-12-23 |
| `www.wanderlust.co.uk` / `wanderlustmagazine.com` | Wanderlust Publications Ltd | answers 403 | not read | refused | the old domain redirects to wanderlustmagazine.com, which answers 403 to robots.txt and to the article page | 2026-10-24 |
| `web.cusco.gob.pe` | Municipalidad del Cusco | some paths closed | no terms page linked | allowed | closed paths not read | 2026-10-02 |
| `www.wakatsera.com` | Wakat Séra, a news site of Burkina Faso | open | no terms page linked, only a privacy page | allowed | — | 2026-12-22 |
| `www.walf-groupe.com` |  | read | not read | not read | only robots.txt read; no page opened | 2026-12-24 |
| `www.wallpaper.com` | Wallpaper | not judged | not read | not read | terms still owed; no page read | 2026-12-23 |
| `www.wam.ae` | Emirates News Agency | search paths closed | the usual addresses answer a page drawn by script | allowed | facts only | 2027-01-02 |
| `www.wamphulafax.co.mz` | Wamphula Fax, a newspaper of Nampula | service paths closed | none found | allowed | nothing refuses; facts only | 2026-12-24 |
| `wander-lush.org` | Wander-Lush (Emily Lush), blog | open but for the admin | [bar duplication without permission](https://wander-lush.org/disclaimer/); silent on robots, mining and AI | allowed | a bar on copying is no bar on reading; one page read, the Samarkand itinerary | 2026-12-22 |
| `wanderlog.com` | Wanderlog | open in part | bar automated reading | refused | terms | 2026-12-23 |
| `wanshousimuseum.cn` | houses of this block | no such host or no answer | not read | refused | not reachable | 2026-12-24 |
| `www.wantedinafrica.com` | Wanted in Africa | some paths closed | silent on automated reading | allowed | closed paths not read | 2026-12-23 |
| `warkworthmuseum.co.nz` | Warkworth & District Museum | open, crawl-delay 10 | none on the site | allowed | the delay was kept | 2026-12-24 |
| `www.warmemo.or.kr` | War Memorial of Korea | not read | not read | refused | its certificate fails | 2026-12-24 |
| `www.warmemorialsregister.nsw.gov.au` | New South Wales government | `ClaudeBot`, `Claude-SearchBot` and other companies' bots closed; `*` open but for some paths | [those of the State Library, which keeps it: CC BY 4.0, silent on automated reading](https://www.sl.nsw.gov.au/disclaimer) | allowed | a refusal of training or search refuses no reading | 2026-12-22 |
| `wat-samphran.com` | - | - | - | refused | the names do not resolve | 2026-12-24 |
| `www.watarun1.com` | Wat Arun | the name does not resolve | not read | not read | no site | 2026-12-24 |
| `www.water-cube.com` | National Aquatics Center | none (answers with the home page) | none linked; the guessed addresses answer with the home page | allowed | facts only | 2026-12-24 |
| `www.water.gov.taipei` | Taipei Water Department | none (404) | the city's open data declaration, as `www.gov.taipei` | allowed | nothing refuses | 2027-01-02 |
| `www.waterbom-bali.com` | Waterbom Bali | closed to named SEO robots only | none seen | allowed | a few pages read | 2026-12-22 |
| `waterbom-bali.com` | Waterbom Bali | closed to named SEO robots only | none seen | allowed | a few pages read | 2026-12-22 |
| `www.waterfront.co.za` | V&A Waterfront | 429 | not read | refused | the site refuses programs | 2026-12-23 |
| `www.waterfrontboats.co.za`, `waterfrontcharters.co.za` | Waterfront Charters | closes all to other agents than Googlebot and Bingbot | not read | refused | robots.txt | 2026-12-23 |
| `waterpark.water.gov.taipei` | Taipei Water Department, Taipei Water Park | none (404) | [open data declaration](https://waterpark.water.gov.taipei/News_Content.aspx?n=77B05CA049309EEC&s=9BA7E002F8A0B20E&sms=0561719598B38CA9) | allowed | nothing refuses | 2027-01-02 |
| `waterworld.am` | Water World, Yerevan, by its name | `*` under `Disallow: /` | not read | refused | closed to every agent not named | 2026-12-24 |
| `www.watpho.com` | Wat Pho | open | none found (the usual address leads home; only a privacy policy) | allowed | facts only | 2026-12-24 |
| `watpomassage.com` | Wat Pho Thai Traditional Medical School | none (404) | none found; the pages are filled by a script and carry no text | allowed | nothing could be read of it | 2026-12-24 |
| `watsaket.com` | Wat Saket | the certificate fails | not read | refused | not worked around | 2026-12-24 |
| `watsonsbayhotel.com.au` | Watsons Bay Boutique Hotel | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `watsothorn.org` | - | - | - | refused | the names do not resolve | 2026-12-24 |
| `www.watsrakesa.net` | Wat Saket | `/include/` and `/page/` closed | privacy and cookie policy only | allowed | facts only | 2026-12-24 |
| `wattraimitr-withayaram.com` | Wat Traimit | closes its own page of terms | not read | refused | the terms cannot be read | 2026-12-24 |
| `www.waverley.nsw.gov.au` | Waverley Council | `ClaudeBot` closed, `Claude-SearchBot` open; `*` open but for some paths | [personal, non-commercial use, silent on automated reading](https://www.waverley.nsw.gov.au/privacy-and-copyright) | allowed | a refusal of training refuses no reading | 2026-12-22 |
| `www.waverleycemetery.com` | an unknown holder of a lapsed domain | open | not read | refused | the domain no longer belongs to the cemetery: it leads to a site about betting | 2026-12-22 |
| `wawel.krakow.pl` | Wawel Royal Castle | Drupal system paths closed | [privacy page](https://wawel.krakow.pl/polityka-prywatnosci), silent on automated reading; no terms of use found | allowed | closed paths not read | 2026-12-24 |
| `wearezanzibar.nuxt.dev` | We Are Zanzibar | a refusal (403) | not read | refused | the site refuses programs | 2027-01-02 |
| `web.casadelacultura.gob.ec` | Casa de la Cultura Ecuatoriana | `Content-Signal: search=yes, ai-train=no, use=reference`; `ClaudeBot` closed, a refusal of training | no terms page found | allowed | — | 2027-01-02 |
| `www.webuildvalue.com` | Webuild S.p.A. (We Build Value magazine) | open | [silent on automated reading](https://www.webuildvalue.com/en/disclaimer.html) | allowed | "The Site's content may be used but only if the User mentions the source", non-commercially | 2026-10-24 |
| `wedelpijalnie.pl` | Wedel chocolate cafés | nothing closed | [privacy page](https://wedelpijalnie.pl/polityka-prywatnosci), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `wedid.ntpc.gov.tw` | New Taipei City Government, its record of works | open | the open-data declaration of the city's sites | allowed | facts only | 2027-01-02 |
| `www.weekendnotes.com` | WeekendNotes | answers with a page, no rules | not read | not read | no rules could be read | 2026-12-22 |
| `weekly.khan.co.kr` | Weekly Kyunghyang | read | the publisher's bar robots | refused | slip: robots.txt and home page asked although `www.khan.co.kr` was refused; nothing used | 2026-12-24 |
| `www.weforum.org` | World Economic Forum | answers 403 | not read | refused | turns programs away | 2026-12-24 |
| `www.weirphillipsheritage.com.au` | Weir Phillips Heritage | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `wenchi-crater-lake.com` | not known | no answer | not read | refused | no answer | 2026-12-23 |
| `www.wendyssecretgarden.org.au` | Wendy's Secret Garden | one path closed | none found | allowed | — | 2026-12-22 |
| `wengers.in` | Wenger's own site | shop paths closed | silent | allowed | nothing bars reading; facts only | 2026-12-23 |
| `wentzl.pl` | Hotel Wentzl | only `/wp-admin/` closed | none linked from the home page | allowed | facts only | 2026-12-24 |
| `www.wentzlcafebistro.pl` | Wentzl Cafe Bistro (Nawito) | only `/wp-admin/` closed | privacy policy (PDF), silent on automated reading | allowed | facts only | 2026-12-24 |
| `weselerestauracja.pl` | Wesele restaurant | nothing closed | [privacy page](https://weselerestauracja.pl/polityka-prywatnosci/), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `www.wesgro.co.za` | Wesgro, the Western Cape's tourism, trade and investment agency | some paths closed (`User-agent: *` closes `/craft/` only); the same file to the fetch tool and to an ordinary client; no usage signal | [bar copying](https://www.wesgro.co.za/global/terms-of-service): § 3.3 "You may not offer for sale or sell or distribute over any medium, any part of this website or its content"; silent on robots, scraping, mining and AI | allowed | a bar on copying is no bar on reading | 2026-11-03 |
| `www.westcoastway.co.za` | West Coast Way | open | none linked | allowed | robots.txt | 2026-12-23 |
| `www.westerncape.gov.za` | Western Cape Government | open | read: no ban on programs | allowed | terms | 2026-12-23 |
| `www.westfield.com.au` | Westfield (Scentre Group) | some paths closed | [silent on automated reading](https://www.westfield.com.au/terms-and-conditions) | allowed | closed paths not read | 2026-12-22 |
| `www.wetlands.org` | Wetlands International | open | none linked | allowed | — | 2026-12-23 |
| `www.wetravel.com` | WeTravel, booking platform | answers 403 | not read | refused | its robots file answers 403 | 2027-01-02 |
| `wh.jingrun.com` | 京润珍珠 (Jingrun Pearl) | closes `/admin/`, `/api/`, `/tags/` | no terms page linked from the home page | allowed | facts only; its front page was rebuilt in 2026, older addresses may be gone | 2027-01-02 |
| `whalecoast.info` | Overstrand Municipality, Cape Whale Coast | open | none linked | allowed | robots.txt | 2026-12-23 |
| `whalewatchingauckland.com` | Auckland Whale and Dolphin Safari | some paths closed | booking terms, silent on automated reading | allowed | closed paths not read | 2026-12-23 |
| `www.whalewatchingsydney.com.au` | Whale Watching Sydney | does not bar `Claude-User` from what was read | none that bar automated reading | allowed | — | 2026-12-22 |
| `www.whalewatchsa.com` | Marine Dynamics | names `Claude-User` as welcome | [read](https://www.whalewatchsa.com/terms-and-conditions/): booking rules, no ban on programs | allowed | robots.txt and terms | 2026-12-23 |
| `www.whatshot.in` | What's Hot, city guide | open | an empty page | refused | serves no readers in Europe | 2026-12-23 |
| `whatson.cityofsydney.nsw.gov.au` | The Council of the City of Sydney | open | [bar automated access](https://whatson.cityofsydney.nsw.gov.au/pages/terms-and-conditions) | refused | terms bar robots, automated access or mining, with no leave for an AI agent | 2026-10-02 |
| `www.whatsoutaddis.com` | What's Out Addis | answered with a challenge (403) | not read | refused | the site refuses programs | 2026-12-23 |
| `whav.univie.ac.at` | University of Vienna, Western Himalaya Archive Vienna | none (404) | no terms page linked (privacy policy only) | allowed | — | 2026-10-26 |
| `whc.unesco.org` | UNESCO World Heritage Centre | `ClaudeBot` grouped with GPTBot, CCBot and others under `Disallow: /`; `Content-Signal: search=yes,ai-input=yes,ai-train=no`; `*` open | [bar mining, bar automated access, bar AI use, allow](https://www.unesco.org/en/terms-use): § 5 permits "retrieval of individual Materials by an Artificial Intelligence System" to answer a user's query, crediting UNESCO, keeping nothing beyond the answer, with no bulk extraction (terms of 2026-09-15) | refused | every page asked answers 403 to the fetch tool (`/`, `/en/list/91`, `/en/list/`, `/en/syndication`). The file refuses only training and § 5 of the terms would allow single pages, so the line is judged again when the pages answer (#2012); the World Heritage List is read through `lookup unesco` meanwhile | 2026-10-25 |
| `www.wheelercentre.com` | The Wheeler Centre | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `www.wheregoesrose.com` | travel blog | open | privacy policy only | allowed | no ban on programs | 2026-12-23 |
| `whichmuseum.com` | WhichMuseum B.V. | some paths closed; no Anthropic agent named | [bar automated access](https://whichmuseum.com/terms-of-service): not to "grant yourself access to, monitor or index the Site or Site Content, or copy it by using robots, spiders or scrapers or other automated tools" | refused | terms bar robots and automated tools, with no leave for an AI agent; a page was read before them, nothing of it counts | 2026-12-23 |
| `whiterabbitcollection.org` | White Rabbit Collection | open | [silent on automated reading](https://whiterabbitcollection.org/terms_and_conditions/) | allowed | — | 2026-12-22 |
| `whlyj.beijing.gov.cn` | Beijing Municipal Bureau of Culture and Tourism | none (404) | [allow quoting for public information, silent on automated reading](https://whlyj.beijing.gov.cn/spxx/flsm/202003/t20200331_1755071.html) | allowed | facts only | 2026-12-24 |
| `www.wieliczka-saltmine.com` | Wieliczka Salt Mine | addresses with `?`, `php` or brackets closed | [legal page](https://www.wieliczka-saltmine.com/legal-disclaimers) (data protection), silent on automated reading | allowed | closed paths not read | 2026-12-24 |
| `wierzynek.pl` | Wierzynek restaurant | only `/wp-admin/` closed | [privacy page](https://wierzynek.pl/polityka-prywatnosci/), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `wiki.openstreetmap.org` | OpenStreetMap Foundation (the OpenStreetMap wiki) | some paths closed: `/w/`, `/api/`, `/index.php/` and `Special:` pages to every agent | [silent on automated reading](https://wiki.openstreetmap.org/wiki/Wiki_content_license): "The text of this wiki is licensed under Creative Commons Attribution-ShareAlike 2.0 (CC BY-SA 2.0)." | allowed | closed paths not read; the tag and key pages under `/wiki/` are open | 2026-11-04 |
| `wiki.ubc.ca` | University of British Columbia, course wiki | `/index.php?` and the sandbox closed | `/terms` is an empty wiki page; no others | allowed | facts only | 2027-01-02 |
| `wikicommunity.sac.or.th` | Princess Maha Chakri Sirindhorn Anthropology Centre | `Disallow: /` | not read | refused | `robots.txt`. The usual addresses of the terms and the home page of each were asked for once before the file had been judged; the pages were deleted and are cited nowhere | 2026-12-24 |
| `www.wikidata.org` | Wikimedia Foundation | some paths closed (`/w/`, `/api/`, `Special:` pages) | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use), as `www.mediawiki.org` | allowed | closed paths not read; the catalogue's own programs call its API under Wikimedia's API rules (ADR-0148) | 2026-12-13 |
| `wildgreatwall.com` | Wild Great Wall | `/wp-admin/` closed | none found that speaks of automated reading | allowed | no page read | 2026-12-24 |
| `www.wildlifesydney.com.au` | Wild Life Sydney Zoo (Merlin Entertainments) | one path closed | [silent on automated reading](https://www.wildlifesydney.com.au/security-privacy/terms-conditions/) | allowed | — | 2026-12-22 |
| `www.wildtrips.net` | Wild Trips | none (a `User-agent: *` line with no rule, the same through the fetch tool) | no terms page linked (a privacy page only) | allowed | — | 2026-12-18 |
| `wildwalks.com.au` | Wildwalks | `anthropic-ai`, `Claude-Web`, `ClaudeBot` under `Disallow: /`, a refusal of training; `*` allowed; `Content-Signal: search=yes,ai-train=no,use=reference` | [bar copying](https://wildwalks.com.au/copyright): track notes "may not be reproduced, copied, or distributed without written permission"; silent on robots, mining and AI | allowed | a refusal of training and a bar on copying are no bar on reading; facts only recorded | 2026-10-26 |
| `willmeyrick.com` | Will Meyrick, a cook | open but for `/wp-admin/` | none that bars a reading | allowed | one page read | 2026-12-22 |
| `winar.am` | not known | the name does not exist, with `www.` as without | not read | refused | no site at this address; the address of today not found | 2026-12-24 |
| `www.windiescricket.com` | Cricket West Indies | open | [its terms page shows no text without a script](https://www.windiescricket.com/terms-of-use/) | allowed | facts only | 2027-01-02 |
| `winecompanion.com.au` | Halliday Wine Companion | `Content-Signal: ai-train=no, search=yes, ai-input=no` | not read | refused | nothing read | 2026-12-23 |
| `www.wineenthusiast.com` | Wine Enthusiast | 403 | not reached | refused | nothing read | 2026-12-23 |
| `www.wineland.co.za` | WineLand magazine | open | bar storing in a retrieval system | refused | terms; nothing used | 2026-12-23 |
| `winemag.co.za` | Winemag | open | a disclaimer only | allowed | robots.txt | 2026-12-23 |
| `winemuseum.am` | Wine History Museum of Armenia | none | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `wineroute.co.za` | Stellenbosch Wine Routes | open | none linked | allowed | robots.txt | 2026-12-23 |
| `www.winetractor.co.za` | Stellenbosch Wine Tractor | open | none linked | allowed | robots.txt | 2026-12-23 |
| `winetram.co.za` | Franschhoek Wine Tram | open | only a privacy page | allowed | robots.txt | 2026-12-23 |
| `winetravelawards.com` | Wine Travel Awards | open | a privacy page, silent on programs; no page of terms | allowed, facts only | nothing refuses reading; only robots.txt and the terms were opened, no page is a source | 24 December 2026 |
| `www.wingontravel.com` | Wing On Travel | open (some paths closed) | not found | not read | robots file only; no page read, though it holds a notice of closed parts of the Sacred Way | 2026-12-24 |
| `winzavod.ru` | Winzavod | some paths closed | silent on programs | allowed | closed paths not read | 2026-12-23 |
| `wired868.com` | Wired868 | robots.txt answers, terms page answers 403 | refused (403) | refused | no page read | 2027-01-02 |
| `www.wissen.de` | Konradin | `anthropic-ai` under `Disallow: /` (a refusal of training) / open | AGB page script-drawn / Impressum silent | allowed | a refusal of training refuses no reading; both article URLs answered 404, so nothing of them was read | 2026-12-16 |
| `wiwaquito.org` | Fundación Zoológica del Ecuador, Wiwa Quito (the former Quito zoo) | open | no terms page linked | allowed | — | 2027-01-02 |
| `wiwsport.com` |  | read | not read | not read | terms page looked for; no page used | 2026-12-24 |
| `www.wmf.org` | World Monuments Fund | open | silent on automated reading | allowed | no page read | 2026-12-22 |
| `wojciechnarynku.pl` | St Adalbert's Church on the Main Market Square, Kraków | only `/wp-admin/` closed | none found: no link in the footer, guessed addresses answer 404 | allowed | facts only | 2026-12-24 |
| `www.wollongong.nsw.gov.au` | Wollongong City Council | a web page, no rules | not read | refused | the site refuses programs (403) | 2026-12-22 |
| `wonderarmenia.com` | Wonder Armenia | some paths closed | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `www.wongnai.com` | Wongnai Media | `/users/` closed | [bar gathering the data and addresses of shops for any purpose](https://www.wongnai.com/terms) (use of the site, 3) | refused | terms | 2026-12-24 |
| `woods.co.nz` | Woods, engineers | open | no terms page found | allowed | one page, on the lighthouse road | 2026-12-23 |
| `www.woollahra.nsw.gov.au` | Woollahra Municipal Council | some paths closed | [reproduction by permission, silent on automated reading](https://www.woollahra.nsw.gov.au/Site-Footer/Terms-of-Use) | allowed | closed paths not read | 2026-12-22 |
| `www.world-archaeology.com` | Current Publishing Limited | some paths closed (plugins) | [bar copying without leave](https://www.world-archaeology.com/terms-and-conditions/): "Please contact us if you wish to reproduce anything on the site"; silent on robots, mining and AI | allowed | a bar on copying is no bar on reading | 2026-10-25 |
| `www.world-unite.de` | World Unite, a course agency | a refusal (403) | not read | refused | the site refuses programs | 2027-01-02 |
| `www.worldanimalprotection.org` | World Animal Protection | some paths closed | legal page and privacy policy, silent on programs | allowed | facts only | 2026-12-24 |
| `www.worldatlas.com` | WorldAtlas (Reunion Technology Inc.; content owned by Valnet Inc.) | some paths closed (search, print pages) | no terms page linked; the [copyright page](https://www.worldatlas.com/copyright) bars reproduction or redistribution "unless said authorization is granted in writing". Silent on robots, scraping, mining and AI | allowed | judged on `robots.txt` and the copyright page; a bar on reproduction is no bar on reading; closed paths not read | 2026-10-24 |
| `worldheritageoutlook.iucn.org` | IUCN | crawl delay 10 s | none found | allowed | robots.txt | 2026-12-23 |
| `www.worldheritagesite.org` | World Heritage Site community | `ClaudeBot`, `anthropic-ai`, `Claude-Web` under `Disallow: /`; `Content-Signal: search=yes,ai-train=no` | not read | refused | the home page answers 403 to the fetch tool; the file refuses only training (#2012) | 2026-10-25 |
| `www.worldhistory.org` | World History Publishing Ltd (World History Encyclopedia) | some paths closed | [bar automated access, bar mining, bar AI use](https://www.worldhistory.org/static/terms-of-use/): § 2.b, "Except for search engines and archives, you are not permitted to crawl, process, index, store … through automated program, device, algorithm or other method without our prior written consent"; § 2.c bars training AI | refused | terms bar crawling and mining, with no leave for an AI agent; nothing of it read | 2026-10-25 |
| `worldhistoryedu.com` | World History Edu | `anthropic-ai`, `Claude-Web` under `Disallow: /`; `*` open | no terms page linked (a privacy policy only) | allowed | a refusal of training refuses no reading (#2012) | 2026-10-25 |
| `www.worldjournal.com` | World Journal, of the United Daily News group | open with a delay | not read | not read | not needed | 2027-01-02 |
| `worldlandscapearchitect.com` | World Landscape Architecture | open | silent on programs | allowed | nothing refuses | 2026-12-23 |
| `worldofbirds.co.za` | World of Birds | open | none found | allowed | no terms found | 2026-12-23 |
| `www.worldsapart.club` | Worlds Apart, the Hydro Majestic's owner group | some paths closed | [silent on automated reading](https://www.worldsapart.club/independents/hydromajestic/terms) | allowed | closed paths not read | 2026-12-22 |
| `www.worldtravelguide.net` | Columbus Travel Media Ltd (World Travel Guide) | some paths closed (`/wp-admin/` and others; `# Disallow: /` commented out); no Anthropic agent named | [bar extraction](https://www.worldtravelguide.net/conditions-use-world-travel-guide/): § 5.3 "you may not extract (or in any other way utilise) … the whole or any part of the content of the Website … without our express written consent"; silent on robots, scraping and AI | refused | terms bar extracting any part of the content save with written leave, and `robots.txt` names no Anthropic agent, so there is no leave; its Isla Margarita page was opened only for the terms link, and nothing of it is counted | 2026-12-17 |
| `www.wosa.co.za` | Wines of South Africa | open | terms and disclaimer read: no ban on programs | allowed | terms | 2026-12-23 |
| `wpcricket.co.za` | Western Province Cricket Association | open | read: rules of competitions only | allowed | terms | 2026-12-23 |
| `www.writersfestival.co.nz` | Auckland Writers Festival | none | privacy page, silent on automated reading | allowed | nothing refuses | 2026-12-24 |
| `wtop.com` | WTOP News | `Claude-User`, `Claude-SearchBot` and `ClaudeBot` under `Disallow: /` | not read | refused | `robots.txt` | 2026-12-24 |
| `www.wtown.com` | Beijing Gubei Water Town Tourism Co. | none (404) | [bar distributing, altering and commercial use, silent on automated reading](https://www.wtown.com/pc/other/law.html) | allowed | facts only | 2026-12-24 |
| `www.wwf.org.za` | WWF South Africa | 403 | not read | refused | answers 403 | 2026-12-23 |
| `wwfsassi.co.za` | WWF-SASSI | only /wp-admin/ closed | none found | allowed | robots.txt | 2026-12-23 |
| `wwj.beijing.gov.cn` | Beijing Municipal Cultural Heritage Bureau | none (404) | asks for the source to be named | allowed | facts only | 2026-12-24 |
| `www2.si.mahidol.ac.th` | Siriraj Hospital, Mahidol University | none (404) | none found; the home page answers 404 | allowed | facts only | 2026-12-24 |
| `www2.sl.nsw.gov.au` | State Library of New South Wales, old pages | not reached | not read | not read | no answer in December 2026 | 2026-12-22 |
| `wylies.com.au` | Wylie's Baths Trust | none (404) | no terms found | allowed | — | 2026-12-22 |
| `www.xiangshanpark.cn` | houses of this block | no such host or no answer | not read | refused | not reachable | 2026-12-24 |
| `www.xibaaru.sn` |  | read | not read | not read | only robots.txt read; no page opened | 2026-12-24 |
| `www.xinhuanet.com` | Xinhua | open | [bar reprinting without leave, silent on automated reading](https://www.xinhuanet.com/company/copyright.htm) | allowed | facts only | 2026-12-24 |
| `xinwen.bjd.com.cn` | Beijing Daily | none (404) | [as `news.bjd.com.cn`](https://www.bjd.com.cn/common/about.html?name=版权声明) | allowed | facts only | 2026-12-24 |
| `xxc.ru` | Cathedral of Christ the Saviour | some paths closed | none linked | allowed | closed paths not read | 2026-12-23 |
| `www.yacoobyachts.co.za` | Yacoob Yachts | open, but for named crawlers | none found | allowed | robots.txt, read only after the first page | 2026-12-23 |
| `www.yahoo.com` | Yahoo | not judged | not read | not read | terms still owed; no page read | 2026-12-23 |
| `yamunaexpressway.com` | operator of the expressway | no answer | not read | refused | no page could be opened in December 2026 | 2026-12-23 |
| `yanapuma.org` | Yanapuma Foundation and Spanish School, Quito | open | no terms page linked | allowed | — | 2027-01-02 |
| `www.yanoda.com` | Yanoda | none (404) | no terms page linked from the home page | allowed | facts only; http | 2027-01-02 |
| `www.yatsen.gov.tw` | National Dr. Sun Yat-sen Memorial Hall | none (404) | [copyright statement](https://www.yatsen.gov.tw/cp.aspx?n=6648), silent on programs | allowed | facts only | 2027-01-02 |
| `www.ycklaneways.com` | YCK Laneways | not reached | not read | not read | no answer in December 2026 | 2026-12-22 |
| `yellowexperiences.com` | Carristur, the tour firm of Carris | booking paths closed | [bar copying](https://yellowexperiences.com/en/lisbon/terms-and-conditions), silent on reading | allowed | facts only; the terms were read after the other pages | 2026-12-24 |
| `www.yeniankara.com.tr` | Yeni Ankara, newspaper | some paths closed | [bar automatic queries in mass](https://www.yeniankara.com.tr/kullanim-sartlari); silent on automated reading | allowed | a limit on load is no bar on reading; one page at a time | 2026-12-23 |
| `yerebatansarnici.gov.tr` | the Basilica Cistern, run by the Directorate General of Foundations | names AI agents as welcome | bar automated queries and data scraping: not to "interfere with the Site by means of viruses, malware, bots, automated queries, data scraping or similar methods" (its User Agreement) | refused | its terms; three pages were fetched before them, then deleted, and nothing of them is used | 2026-12-22 |
| `yeremyanprojects.com` | Yeremyan Projects (the restaurant Lavash) | none | privacy notice: silent on automated reading | allowed | facts only; read at `www.` alone, since the certificate does not hold for the address without it | 2026-12-24 |
| `www.yerette.com` | an older address of Yerettê | 404 | none found | not read | its site is `www.yerettett.com` | 2027-01-02 |
| `www.yerettett.com` | Yerettê, home of the hummingbird | `ClaudeBot` and `anthropic-ai` closed, a refusal of training; for `*` service paths closed | none found (404) | allowed | a refusal of training refuses no reading; facts only | 2027-01-02 |
| `yerevan.am` | Municipality of Yerevan | some paths closed | terms and privacy page: silent on automated reading | allowed | facts only | 2026-12-24 |
| `yerevanmall.am` | Yerevan Mall | open | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `yerewinedays.am` | Yerevan Wine Days | open | none found, in the usual addresses or on the home page | allowed | facts only | 2026-12-24 |
| `yhm.am` | Yerevan History Museum, by its name | not read: the certificate has expired; that of `www.yhm.am` is of another name | not read | refused | a certificate that fails is not worked around | 2026-12-24 |
| `yilan.forest.gov.tw` | Forestry and Nature Conservation Agency, Taiwan: Yilan branch | none (404) | [open-data declaration](https://yilan.forest.gov.tw/opendata) | allowed | facts only | 2027-01-02 |
| `www.ylgeopark.org.tw` | Yehliu Geopark (野柳地質公園) | open but `/Account/`, `/api/`, `/swagger`; `ClaudeBot`, `Claude-Web`, `anthropic-ai` and others under `Disallow: /`, a refusal of training | none linked on the home page or the site map | allowed | facts only | 2027-01-02 |
| `yllhj.beijing.gov.cn` | Beijing Gardening and Greening Bureau | none (404) | [legal notice](https://yllhj.beijing.gov.cn/zdxx/202003/t20200327_1740583.shtml), silent on automated reading | allowed | facts only; one page was read before the notice | 2026-12-24 |
| `www.ymsnp.gov.tw` | Yangmingshan National Park Headquarters | none (`/robots.txt` answers the home page) | every page is drawn by a script, and the saved ones hold no text, its terms included | not read | a page a program saves is empty | 2027-01-02 |
| `yodethiopia.com` | no publisher: the domain is for sale | not a site | not read | refused | no site there | 2026-12-23 |
| `yogamdniy.nic.in` | Morarji Desai National Institute of Yoga | certificate error | not read | refused | the certificate fails | 2026-12-23 |
| `www.yokyor.com.au` | Yok Yor | some paths closed | none linked from the pages read | allowed | closed paths not read | 2026-12-22 |
| `yometro.com` | YoMetro, metro and travel guide | open | "agree not to copy, scrape, or reproduce the content without prior permission" | refused | one page was read before the terms were; it is deleted and no file uses it | 2026-12-23 |
| `www.yonder.fr` | Yonder | some paths closed, a delay of 10 seconds | [bar copying](https://www.yonder.fr/mentions-legales) | allowed | a bar on copying is no bar on reading; facts only; keep the delay | 2026-12-22 |
| `www.yonghegong.cn` | Lama Temple | 403 | not readable | refused | 403 to programs, the robots file too | 2026-12-24 |
| `www.yongsan.go.kr` | Yongsan District | connection reset | not read | refused | unreachable | 2026-12-24 |
| `www.yoshidajinja.com` | Yoshida Shrine | none (404) | the site page asks leave for linking; silent on reading | allowed | no robots.txt; pages in Shift_JIS, decoded as CP932 | 2026-12-21 |
| `you.ctrip.com` | Trip.com Group (携程) | some paths closed; no Anthropic agent named | [bar crawlers](https://rulecenter.ctrip.com/statics/rule/72/latest.html): "…在未经携程事先书面同意的情况下，自行、协助或授权任何第三方以网络爬虫、复制、传播等任何方式获取、使用携程平台上展示的资料" | refused | terms bar obtaining the platform's content by web crawler without written leave; nothing of it read | 2026-10-24 |
| `www.youm7.com` | Youm7, Egyptian newspaper | open; names `ClaudeBot` as allowed | none linked, only a privacy page | allowed | one article read, on the hours of the state's art museums in the summer of 2026 | 2026-12-22 |
| `younghenrys.com` | Young Henrys | some paths closed | none on reading | allowed | closed paths not read | 2026-12-22 |
| `www.yourlifechoices.com.au` | YourLifeChoices | some paths closed; closed for `ClaudeBot`, which gather for training; a content signal against training | [silent on automated reading](https://www.yourlifechoices.com.au/terms-and-conditions/) | allowed | our reading is no training | 2026-12-22 |
| `yourlifeisatrip.com` | Your Life Is a Trip, travel writing | agents that gather for training closed, `ClaudeBot` and `anthropic-ai` among them | only a privacy page | not read | another page tells the same | 2027-01-02 |
| `yourstory.com` | YourStory | closes `ClaudeBot` only | not read | not read | a refusal of training bars no reading; its terms are owed before a page is opened | 2026-12-23 |
| `yourthaiguide.com` | Your Thai Guide | some paths closed, delay of 10 seconds | none found | allowed | facts only | 2026-12-24 |
| `ypmuseum.ru` | Yasnaya Polyana estate museum | open | a privacy policy and a cookie notice | allowed | — | 2026-12-23 |
| `www.ytuqueplanes.com` | PromPerú | open | [silent on automated reading](https://www.ytuqueplanes.com/terminos-y-condiciones) | allowed | — | 2026-10-02 |
| `www.yuanmingyuanpark.cn` | Old Summer Palace (Yuanmingyuan Park) | none (404) | footer only: copyright, content not to be used at will | allowed | facts only | 2026-12-24 |
| `yue.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open; a few pages, one at a time; closed paths not read | 2027-01-02 |
| `yummyistanbul.com` | Gezgel Travel, a food-tour company (Yummy Istanbul) | some paths closed | [bar copying](https://yummyistanbul.com/terms-and-conditions/) (§ 16); silent on automated reading | allowed | a bar on copying is no bar on reading; facts only; closed paths not read | 2026-12-23 |
| `www.yunjusi.com` | houses of this block | no such host or no answer | not read | refused | not reachable | 2026-12-24 |
| `yvagaguazu.com` | Yvaga Guazú, a private park of plants | none (404) | none found (`/terms`, `/legal`, `/privacy-policy` are 404s) | allowed | nothing refuses | 2026-12-27 |
| `zabytek.pl` | National Institute of Cultural Heritage | `Deny: /` for `*`, not a standard line | [terms](https://zabytek.pl/pl/regulamin), § 11: no "skryptów lub programów automatyzujących pobieranie danych"; photographs and descriptions CC BY-NC-ND 3.0 | refused | its terms bar programs that fetch data | 2026-12-24 |
| `zafigo.com` | Zafigo | open (groups only for Facebook's and Twitter's previewers) | [limit the rate of requests](https://zafigo.com/terms-conditions/): no automated system that "sends more request messages to Zafigo's servers than a human can reasonably produce in the same period of time" | allowed | a few pages, one at a time | 2026-10-24 |
| `www.zaha-hadid.com` | Zaha Hadid Architects | closed to ClaudeBot, a refusal of training | not read | not read | terms still owed; no page read | 2026-12-24 |
| `zakrzowek.krakow.pl` | Zarząd Infrastruktury Sportowej w Krakowie, the city's sports grounds | none: 404 | those of `zis.krakow.pl` | allowed | facts only | 2026-12-24 |
| `zamaniproject.org` | Zamani Project, University of Cape Town | none: the address answers the site's frame page | [silent on automated reading](https://zamaniproject.org/privacy-policy) | allowed | facts only | 2027-01-02 |
| `zamekkrolewski.com.pl` | Royal Castle, Niepołomice | `/stats/` closed | [privacy page](https://zamekkrolewski.com.pl/polityka-prywatnosci/), silent on automated reading; no terms of use found | allowed | facts only | 2026-12-24 |
| `www.zanfastferries.co.tz` | Zan Fast Ferries | `*` open; agents that gather for training closed | not read | refused | its pages answer 403 | 2027-01-02 |
| `zantours.com` | ZanTours, a tour firm | some paths closed | none found at the usual addresses | allowed | closed paths not read; facts only | 2027-01-02 |
| `www.zanzibar-travel-guide.com` | Zanzibar Travel Guide, with the text of the Bradt guide | the connection is reset | not read | refused | unreachable | 2027-01-02 |
| `zanzibar.cc` | Zanzibar.cc, a private guide | names two search engines' agents alone | none found at the usual addresses | allowed | facts only | 2027-01-02 |
| `zanzibar.com` | Zanzibar.com, a travel guide | open | none found at the usual addresses | allowed | facts only | 2027-01-02 |
| `www.zanzibaranglican.or.tz` | Anglican Diocese of Zanzibar | open but for `/wp-admin/` | none found at the usual addresses | allowed | the cathedral's own site; facts only | 2027-01-02 |
| `www.zanzibarbutterflies.com` | formerly the Zanzibar Butterfly Centre | open, names a policy for language models at `/llms.txt` | the usual addresses answer an empty page | not read | the centre's address of today is `zanzibarbutterfly.com` | 2027-01-02 |
| `zanzibarbutterfly.com` | Zanzibar Butterfly Centre | `/404` closed | only a [privacy page](https://zanzibarbutterfly.com/privacy-policy), empty but for "coming soon" | allowed | facts only | 2027-01-02 |
| `www.zanzibarcoffeehouse.com` | Zanzibar Coffee House | answers every address with a frame of `utengule.com` | none found at the usual addresses | allowed | the content is at `utengule.com` | 2027-01-02 |
| `zanzibarcoralsitestours.com` | Zanzibar Coral Sites Tours, a tour firm | empty | none found at the usual addresses | allowed | facts only | 2027-01-02 |
| `www.zanzibarhistory.org` | Zanzibar Unveiled, a history site | 404, as every address of it | none | not read | the site seems to be gone | 2027-01-02 |
| `www.zanzibarmusic.org` | Dhow Countries Music Academy | none: every address answers the same page drawn by script | none | allowed | its text is drawn by script, so nothing of it is read | 2027-01-02 |
| `zanzibartourism.go.tz` | Zanzibar Commission for Tourism | unreachable | not read | refused | `robots.txt` unreachable, read as a complete disallow (RFC 9309 § 2.3.1.4) | 2026-10-02 |
| `www.zaryadyepark.ru` | Zaryadye Park | no answer | not reached | refused | timed out; worth another try | 2026-12-23 |
| `zbiory.mnk.pl` | National Museum in Kraków, digital collection | nothing closed | *not read*: every address answers one page drawn by script | allowed | judged on `robots.txt`; its text needs a browser | 2026-12-24 |
| `zeitzmocaa.museum` | Zeitz MOCAA | open | none linked | allowed | robots.txt | 2026-12-23 |
| `zenodo.org` | CERN | some paths closed; Crawl-delay 10 | not read | not read | only robots.txt read | 2026-12-23 |
| `www.zghkbwg.mil.cn` | China Aviation Museum | no answer | not read | refused | its robots file could not be read | 2026-12-24 |
| `zh.wikipedia.org` | Wikimedia Foundation | some paths closed | [bar abusive automated use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | as `en.wikipedia.org`: the same publisher, `robots.txt` and terms; articles open; a few pages, one at a time; closed paths not read | 2026-10-26 |
| `zh.wikivoyage.org` | Wikimedia Foundation (Wikivoyage, content under CC BY-SA 4.0) | some paths closed | [allow, limit the rate](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) | allowed | through the Action API, one request at a time, under Wikimedia's API rules (`/w/` is closed to crawlers, not to that API, ADR-0148); other closed paths not read | 2026-10-02 |
| `www.zhihu.com` | Zhihu (知乎) | disallows every agent (`User-Agent: *` / `Disallow: /`) | not read | refused | `robots.txt` disallows every agent | 2026-10-24 |
| `www.zhihuatemple.com` | Zhihua Temple | no answer | not read | refused | its robots file could not be read | 2026-12-24 |
| `www.ziff.or.tz` | Zanzibar International Film Festival | only the text on content signals, no rule | none found at the usual addresses | allowed | facts only | 2027-01-02 |
| `zincojazz.com` | Zinco Jazz Club | closes /wp-admin/ | privacy notice only | allowed | | 2026-12-23 |
| `www.zippline.com.tr` | operator of the zip line at Nakkaştepe | some paths closed | none linked | allowed | closed paths not read | 2026-12-23 |
| `zis.krakow.pl` | Zarząd Infrastruktury Sportowej w Krakowie | `/cms` and `/cmsd` closed but for uploads | legal page, § Prawo autorskie: no copying or publishing of the contents without consent, save non-commercial and personal use | allowed | facts only, no text and no picture copied | 2026-12-24 |
| `www.zitadelle-berlin.de` | Zitadelle Spandau | `/wp-admin/` closed | [silent on automated reading](https://www.zitadelle-berlin.de/impressum/) | allowed | closed path not read | 2026-12-22 |
| `zjedz.my` | Zjedz.my, table bookings | nothing closed | [rules and privacy policy](https://zjedz.my/regulamin), silent on automated reading | allowed | facts only | 2026-12-24 |
| `www.zkd.cn` | Zhoukoudian Site Museum | 512 | not read | refused | 512 to programs, the robots file too | 2026-12-24 |
| `zmmu.msu.ru` | Zoological Museum of Moscow University | service paths closed | none linked | allowed | the visitors' page moved to `zmmu.org` | 2026-12-23 |
| `zmmu.org` | Zoological Museum of Moscow University | service paths closed | none linked | allowed | the visitors' pages; moved here from `zmmu.msu.ru` | 2026-12-23 |
| `www.zonaturistica.com` | Zona Turística | answers 403 | not read | refused | | 2026-12-23 |
| `www.zoo-berlin.de` | Zoologischer Garten Berlin AG | `/stiftung-rebrush/` closed | [silent on automated reading](https://www.zoo-berlin.de/en/terms-and-conditions) | allowed | closed path not read | 2026-12-22 |
| `zoo-krakow.pl` | Kraków Zoo | failing certificate | *not read* | refused | failing certificate, with `www.` as without | 2026-12-24 |
| `zoo.am` | Yerevan Zoo | some paths closed | rules for visitors only | allowed | facts only | 2026-12-24 |
| `www.zoo.gov.taipei` | Taipei Zoo (臺北市立動物園) | none (404) | [the city's open data declaration](https://www.gov.taipei/News_Content.aspx?n=10FDEA7683714512&sms=AA987E1C50412097&s=3B6C92FD22C01611): text may be used and passed on, its source named | allowed | nothing refuses | 2027-01-02 |
| `www.zoo.pt` | Jardim Zoológico | `ai-input=no` | not read | refused | its `robots.txt`; its address only | 2026-12-24 |
| `www.zooemporium.com.au` | Zoo Emporium | not reached | not read | not read | no answer in December 2026 | 2026-12-22 |
| `zoologico.gmsantacruz.gob.bo` | the city's zoo | open | none found (`/terms` is a 404) | allowed | nothing refuses | 2026-12-27 |
| `www.zr.ru` | Za Rulem | service paths closed | not read | not read | terms still owed; no page read | 2026-12-23 |
| `zsonamaco.com` | Zona Maco | closes /wp-admin/ | privacy notice only | allowed | the `www.` host fails its TLS check | 2026-12-23 |
| `zstt.org` | Zoological Society of Trinidad and Tobago | empty file | none found (404) | allowed | nothing bars reading | 2027-01-02 |
| `zvartnots.mus.am` | Zvartnots museum-reserve | not read: the certificate has expired | not read | refused | a certificate that fails is not worked around | 2026-12-24 |
| `zvenmuseum.ru` | Zvenigorod Museum-Reserve | open | rules of a visit only | allowed | — | 2026-12-23 |
| `zzm.krakow.pl` | Kraków Municipal Greenspace Authority | Joomla system paths closed | [privacy page](https://zzm.krakow.pl/pl/polityki-i-rodo/polityka-prywatnosci), silent on automated reading; no terms of use found | allowed | closed paths not read | 2026-12-24 |
| `гостиныйдвор.москва` | events of Gostiny Dvor; sells tickets | `/wp-admin/` and login paths closed, `ClaudeBot` allowed | a privacy and a cookie page only | allowed | one page read; also written `xn--b1abdpfxffsdl4i.xn--80adxhks` | 2026-12-23 |
| `новоспасский-монастырь.рф` | Novospassky Monastery | open | none linked | allowed | also written `xn----7sbbf5agftchdbghyfcaiu3qxa.xn--p1ai` | 2026-12-23 |
