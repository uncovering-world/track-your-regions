---
slug: br-iphan-sicg
name: Bens protegidos do IPHAN (SICG, the Sistema Integrado de Conhecimento e Gestão)
publisher: Instituto do Patrimônio Histórico e Artístico Nacional (IPHAN), a federal autarquia of Brazil's Ministry of Culture
urls:
  home: https://www.gov.br/iphan/
  dataset: https://geoserver.iphan.gov.br/geoserver/wfs (layer SICG:Bem_Protecao; SICG:sitios, SICG:bem_poligono and SICG:sitios_pol beside it)
  api: https://geoserver.iphan.gov.br/geoserver/wfs?service=WFS&version=2.0.0&request=GetCapabilities
  terms: https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2016/decreto/d8777.htm
family: registry
kinds: [places-of-worship, architecture, castles-and-fortresses, monuments-and-memorials, archaeology]
tier: regional
unit: { level: country, code: BR, name: Brazil }
row:
  identity: "the IPHAN code (co_iphan, AL2706703BIED00001: the state, the IBGE municipality code, the nature and type, a sequence); no Wikidata property carries it. P5500 (IPHAN ID) is the running number of a 2018 list of listing processes, on 634 items"
  wikidata_link: none
  coordinates: all
  languages: [pt]
  signal: "the protection and its kind: a federal listing (tombamento), the railway heritage list, the registration of an archaeological site"
terms:
  licence: "no licence named on the service; federal open data under Decreto 8.777/2016, whose art. 3 IV grants 'permissão irrestrita de reuso das bases de dados publicadas em formato aberto'"
  database_right: unknown
  attribution: "IPHAN, Sistema Integrado de Conhecimento e Gestão (SICG), <date read>"
  agent: allowed
  agent_rests_on: "site-access.md, geoserver.iphan.gov.br, read 2026-12-13: no robots.txt, and the service states no access constraint"
  program: allowed
  program_rests_on: "a documented OGC service under its publisher's rules (ADR-0148): the WFS publishes AccessConstraints and Fees empty, and the decree makes the data free to reuse with credit"
  model: none
access:
  mode: api
  format: "WFS 2.0, GeoJSON output, paged; the protected-assets layer with its chosen fields is 12.5 MB"
  cadence: unknown
  volume: "19,230 protected rows in SICG:Bem_Protecao; 32,984 archaeological site records in SICG:sitios (2026-12-13)"
  rate: none
scorecard:
  date: 2026-12-13
  completeness: 2
  identity: 1
  coordinates: 2
  names: 1
  signal: 1
  terms: 1
  access: 2
  cadence: 1
  total: 11
  verdict: adoptable
status: looked-at
issue: 1337
looked_at: 2026-12-13
---

# IPHAN's protected assets, Brazil

Brazil's federal register of what IPHAN protects: listed buildings, ensembles and landscapes, the
railway heritage, and the registered archaeological sites. It is published as layers of an OGC
web feature service. #1337 looked at it as the first register outside Europe for the national
register connector (ADR-0256), chosen by the two tests the maintainer set on 2026-11-16: its terms
allow automated reading and reuse, and it adds the most places Wikidata does not hold.

**What was measured (2026-12-13).** The layer `SICG:Bem_Protecao` was read whole once, with chosen
fields, as GeoJSON:

| Protection | Rows |
|---|---:|
| Registro de sítio arqueológico | 14,079 |
| Tombamento | 4,463 |
| Inscrição na lista do patrimônio cultural ferroviário | 618 |
| Registro | 39 |
| Tombamento § 5º do Art. 216 da Constituição Federal | 31 |
| **All** | **19,230** |

19,227 rows carry a point. The two listing classes (*Tombamento* and *Tombamento § 5º*) hold
4,494 rows between them: 4,053 immovable (`ds_natureza` "Bem Imóvel"), 377 movable or integrated (an
altarpiece, a ceremonial object: not a place), 40 landscapes, 23 archaeological and 1
palaeontological. By `ds_classificacao`, the 4,053 immovables are:
- civil architecture, 3,228;
- religious architecture, 326;
- buildings with no finer class (*Edificação*), 150;
- unclassified, 100;
- military architecture, 51;
- architectural ensembles, 48;
- transport architecture, 48;
- official architecture, 37;
- urban ensembles, 21;
- smaller classes, 44.

**What Wikidata holds of it.** No Wikidata property carries the IPHAN code, so no row can be
matched by an id. By count:
- 2,872 items carry the designation "listed by IPHAN" (Q45823285), against 4,053 listed immovable
  rows. So at least 1,181 listed places are not on Wikidata *as listed*: an item may stand for one
  without the designation. It is a count and not a match, on the premise of one item per listed place.
- Of the 4,053 listed immovables, 979 have no designated or archaeological Wikidata item within
  200 m, and 224 none within 1 km. That is a coarse measure, since any such item nearby counts, so it
  is a floor on what the register adds.
- Of the 326 listed churches and convents, 43 have no designated item within 200 m, such as the
  Igreja Matriz de Guaratuba (PR4109609BIED00001) and the Igreja de Nossa Senhora das Batalhas
  (PB2513703BIED00002). For Places of worship, the register brings the cut more than new places:
  which of Brazil's churches the state has listed.
- Wikidata holds 113 archaeological sites in all of Brazil, against 14,079 registered here and
  32,984 records in `SICG:sitios`.

**What a row carries.**
- The code (`co_iphan`), the name in Portuguese (`identificacao_bem`), and the protection with its
  condition (`ds_tipo_protecao`, `ds_condicao_protecao`).
- The nature, classification and type (`ds_natureza`, `ds_classificacao`, `ds_tipo_bem`), the date
  of entry (`dt_cadastro`), an address and a point. Areas are in `bem_poligono` and `sitios_pol`.
- No national page per asset and no picture.
- A prose summary (`sintese_bem`), missing on 14,183 of the 32,984 site records, sits under the
  same uncertainty as the site text of gov.br, which its footer licenses CC BY-ND 3.0. As with
  Mérimée, a connector reads the facts and not the prose.

**The archaeological records are not places to show.** Most of the register's depth is the
registration of archaeological sites: sherd scatters, rock shelters and shell middens that are the
Union's property and are not open to visitors. Their exact points are what protects them from
looting. A connector does not make places of them (ADR-0256 decision 6).

**Terms.**
- The service publishes no access constraint and no fee.
- IPHAN is a federal autarquia, so Decreto 8.777/2016 covers it (art. 1 I: "administração pública
  federal direta, autárquica e fundacional"). The decree defines open data as made available
  "sob licença aberta que permita sua livre utilização, consumo ou cruzamento", limited to
  crediting the source (art. 2 III). It grants "permissão irrestrita de reuso das bases de dados
  publicadas em formato aberto" (art. 3 IV). Data the federal executive publishes "são de livre
  utilização pelos Poderes Públicos e pela sociedade" (art. 4, as amended in 2019).
- IPHAN's 2017 open-data plan names SICG's listed assets among the data to open.
- The licence is the decree's, not one named on the dataset, which is why terms scores 1.

**Neighbours looked at the same day, none adoptable before it** (ADR-0256 § Context has the table):
- Mexico's archaeological zones open to the public (`mx-sic-zonas-arqueologicas`): open, but 195 rows;
- Colombia, Argentina, Cuba, South Africa, Morocco, Senegal, Ethiopia, Tunisia, Trinidad and Tobago,
  Barbados: refused or unreachable to an agent;
- Chile and Jamaica: no open licence;
- Peru: a viewer behind a captcha;
- Kenya, Namibia, Ghana and Nigeria: no list reached.
