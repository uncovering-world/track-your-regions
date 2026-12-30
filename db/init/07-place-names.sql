-- Whether two names are of one place (ADR-0188, ADR-0352): the comparison that finds a ruin OpenStreetMap maps
-- under a place's name (backend/src/services/sync/osm/namedRuinsNear.ts), and that tells the outline of the place
-- from another place's (place_own_outline(), 08-ground.sql). No table is created here.

-- Words two names share without naming one place: what it is, never which, in the languages the Wikidata copy
-- keeps labels in (English, German, French, Spanish, Italian, Dutch), and the regional words a class of sites is
-- named by (a nuraghe, a castro, a huaca, a tepe). *Temple of Montu* and *Temple of Zeus* share a word, and no
-- place. Folded as name_match_key() folds a name.
-- Class (b): read by the derivation of where a place stands, on every write of its outline or its name.
CREATE OR REPLACE FUNCTION generic_site_words() RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT ARRAY[
    -- what a site is
    'temple', 'tempio', 'templo', 'tempel', 'ruins', 'ruin', 'ruine', 'ruinen', 'ruinas', 'ruines', 'rovine', 'site', 'sito',
    'sitio', 'park', 'parco', 'parque', 'national', 'nazionale', 'nacional', 'nationaal', 'monument', 'monumento', 'denkmal',
    'archaeological', 'archeological', 'archeologica', 'archeologico', 'arqueologico', 'arqueologica', 'archeologique',
    'archaologische', 'archeologische', 'archaeology', 'scavi', 'yacimiento', 'fouilles', 'ausgrabung', 'opgraving',
    'ancient', 'antica', 'antico', 'antiguo', 'antigua', 'antike', 'antique', 'cave', 'cueva', 'grotta', 'grotte', 'hohle',
    'fortress', 'fortezza', 'fortaleza', 'festung', 'castle', 'castello', 'castillo', 'chateau', 'burg', 'kasteel', 'church',
    'chiesa', 'iglesia', 'eglise', 'kirche', 'kerk', 'mosque', 'moschea', 'mezquita', 'mosquee', 'moschee', 'city', 'citta',
    'ciudad', 'ville', 'stadt', 'stad', 'bridge', 'ponte', 'puente', 'pont', 'brucke', 'brug', 'tomb', 'tomba', 'tumba',
    'tombe', 'grab', 'graf', 'area', 'zona', 'zone', 'palace', 'palazzo', 'palacio', 'palais', 'palast', 'paleis', 'gate',
    'porta', 'puerta', 'porte', 'island', 'isola', 'isla', 'insel', 'eiland', 'fort', 'forte', 'fuerte', 'tumulus', 'tumulo',
    'theatre', 'theater', 'teatro', 'historic', 'historical', 'storico', 'historico', 'historique', 'historisch', 'roman',
    'romano', 'romana', 'romain', 'romisch', 'romeins', 'necropolis', 'necropoli', 'necropole', 'nekropole', 'village',
    'villaggio', 'pueblo', 'dorf', 'dorp', 'settlement', 'insediamento', 'mound', 'hill', 'colle', 'cerro', 'colline',
    'hugel', 'heuvel', 'tower', 'torre', 'tour', 'turm', 'toren', 'wall', 'walls', 'mura', 'muralla', 'mauer', 'muur',
    'house', 'casa', 'maison', 'haus', 'huis', 'villa', 'abbey', 'abbazia', 'abadia', 'abbaye', 'abtei', 'abdij',
    'cathedral', 'cattedrale', 'catedral', 'cathedrale', 'kathedrale', 'monastery', 'monastero', 'monasterio', 'kloster',
    'klooster', 'museum', 'museo', 'musee', 'tell', 'tepe', 'culture', 'cultura', 'kultur', 'cultuur',
    -- a class of sites named by its regional word
    'nuraghe', 'nuraghi', 'castro', 'huaca', 'candi', 'pyramid', 'piramide']
$$;

-- The words of generic_name_words() in Latin letters.
-- Class (b): read by the derivation of where a place stands, on every write of its outline or its name.
CREATE OR REPLACE FUNCTION generic_latin_words() RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT string_to_array(btrim(regexp_replace('
    abou acropolis acueducto agora agricola agricole agricultural aire aires alani aldea aldeas alrededores alta altar
    alto altstadt amphitheater amphitheatre ancien ancienne anciennes anciens anejos antiguas antiguos aqueduc
    aqueduct arch archeologiques archeologisch archipel archipelago archipielago architectural architecture arco areas
    arena arqueologicos arquitectonico arquitectura arrecife arte asentamiento asociados associated associees associes
    atoll atolon avec avenue baie barrier barriere barrio basilica basilique basin basse bassin bath baths batiments
    benedictine between biodiversidad biodiversite biodiversity biosfera biosphere bird birthplace bois bosque bosques
    botanic botanical botanico botanique botaniques bouddhiques bourse broadel bronce bronze buddhist budistas
    building buildings burgruine burial camp campo canal canon canyon capital capitale carbon carvings casas castell
    castelo castillos castles castra catacombs caves caza cemetery center central centrale centre centres centro
    centros centrum century ceremonial chaine charbon chasse chateaux chemin chemins chinoise christian churches
    cidade cimetiere circle circles circus citadel citadelle cite cities ciudadela ciudades civitas coal coast colina
    colonial column complejo complex complexe compounds conexos conjunto conjuntos conmemorativos conservacion
    conservation convent convento corte costa cote cour court couvent creusees cuevas cultural culturales culturel
    culturels dame dans decorated defensa deir dell della delle delta derechos desde desembarco desert deserto
    desierto dinastia district distrito dolmen dolmens dome duomo dwellings dynastie dynasty early east ecological
    edad edificio edificios eglises empire ensemble ensembles entorno entre environnement environs episcopal estacion
    estado estatal estatua este etat evolucion evolution excavadas fabrica famille family fauna faune ferrocarril
    field fields first flora flore forest forestal forestier forests foret forets former formerly fortalezas
    forteresse forteresses fortificaciones fortificada fortifications fortified fortifiee fortresses forts forum
    fossil four from fronteras frontieres frontiers funeraire funeraires funerarios garden gardens gebied gestion
    golfe golfo gory grad gran grand grande grandes grands grave great greater grottes grottoes group gruta grutas
    gulf gunung hall hanseatic hasta haut hauts heilige heraion heritage hewn hispanic historica historicas historicos
    historiques historische holy homme hotel hrad human humanos humides hunting hydraulic hydraulique iglesias iles
    ilha imperial imperiales imperio including industrial industriel insular interes interest interet internacional
    international iron ironworks islands islas isole jame jardin jardines jardins jesuit jesuites jesuiticas jewish
    jinja juif kansallispuisto karst katedrala kingdom klasztor kofun kompleks kremlin lacs lago lagoon lagos laguna
    lake lakes land landscape landscapes largo lieu lieux lignes lineas lines linna lluviosos long lower lugar lugares
    macizo madera mahavihara main management marine marino maritime market markt massif mausolee mausoleo mausoleum
    mayor medieval medievale medina megalithic megalithiques memoria memorial mercado meridional mesto mezquitas
    miasto mico migratory mill milli mina minas mine minera mines minier miniere mining misiones mission missions
    mithraeum modern moderne modernist modernista moderniste moderno monastere monasteres monasteries monasterios
    monastic monastique mont montagne montagnes montana montanas monte montes monti monts monumental monumentales
    monumentaux monumentos monuments mortuary mosquees mosques most mosteiro mounded mounds mount mountain mountains
    mundial murallas nacimiento nacionales nacionalinis nacionalni naissance namesti narodni narodny narodowy nasional
    nationalpark nationaux natural naturale naturales nature naturel naturelle nemzeti neolithic neolitico network
    nord norte north northern notre nouvelle nucleo nuestra nueva obra obras observatory occidental oeste oeuvres
    office oiseaux opera oppidum orillas oude ouest pais paisaje paisajes paix palaces palacios panoramique panori
    parc parcs parcul parkas parki parks parques patriarcale patrimoine patrimonio pays paysage paysages peace
    pelerinage peregrinacion persa persian petroglifos petroglyphes petroglyphs piazza piedras pierre pierres
    pilgrimage pilis pinturas placa place places plads plain plaine plateau platz plaza point pond port praca
    prehispanica prehispanique prehistoric prehistoricos prehistorique prehistoriques priory prirodni protected
    protegee protegees protegida protegidas puerto pyramids qasr quarter quartier quoc railway rainforests range real
    reale reales reef reefs refuge refugio region regional reino related remains remparts reseau reserva reservas
    reserve reserves residence residencia resort rezervace rice ring rios riserva river rives riviere roca rock
    romains route routes royal royale royales royaume royaux rupestre rupestres ruta sacre sacred sacree sacres
    sagrada sagrado sagrados saint sainte saints salt sanctuaire sanctuaires sanctuaries sanctuary sant santa santo
    santuario santuarios sauvages scenic schloss senora serra settlements shrine siecle sierra siglo sistema sites
    sitios slott south southern square stadhuis stadium stare stari state station stato statte statue stone stones
    sudeste surroundings svateho system systeme taman tectonique temoignage temples templos terme terrace terraces
    terre tertres testimonio testimony thrace thracian three tierra tombeau tombes tombs torg town towns tracia
    tradition tres trois tumbas tumulos uadi unesco universidad universitaria universite university upper urbaine
    urban urbano usine valle vallee valley vanha vestiges vestigios vieille vieja viejo vieux villages villes vinedos
    vineyard viticola viticole volcanes volcanoes volcans vuon wadi walled water west western wildlife wine with wood
    wooden works world xvii zamek zentrum zonas zones', '\s+', ' ', 'g')), ' ')
$$;

-- The words of generic_name_words() in Cyrillic, in Arabic letters and in the other scripts, one after another.
-- Class (b): read by the derivation of where a place stands, on every write of its outline or its name.
CREATE OR REPLACE FUNCTION generic_other_script_words() RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT string_to_array(btrim(regexp_replace('
    аббатство акведук ансамбли ансамбль археологические археологический архипелаг архитектура архитектурный атолл
    базилика башня бенедиктинский берега биосферный большая большой ботанический буддийские бывший вади валь века
    великая вилла винодельческий возрождения восточного вулканы гора горах горе горная горнопромышленный горные город
    города городах городе городов городок горы государственный гранд гробница гробницы группа дворец дворцово
    дворцовый дворцом дворцы дель дельта деревне деревни деревня деревянные дикой династии династий доиспанский
    доисторические долина долине долины дорога дороги достопримечательная древнего древней древнеримские древнеримский
    древние древний древняя духовный железная живопись жилища жилой завод замак замки замок западного западный
    заповедник заповедника земли земля зона зоны иезуитские империи индейской индейцев историко историческая
    исторические исторический исторических историческом кафедральный комплекс комплексы королевские королевский кремль
    крепости крепостные крепость культурный культуры курганы ландшафт ландшафты леса лесной мавзолей маршрут маунтинс
    мегалитические медина мемориальные места место мечети мечеть мира миссии монастир монастыре монастыри монастырский
    монастырь монастыря монте морской моря мост музейный наскальная наскальные наследие находки национални
    национальные национальный національний некрополь ними области область объект объекты озера озеро окрестности
    окружение оперный остров острова островах острове островов охотничий охотничьи охраняемая охраняемые паломническая
    памятник памятники памятников парк парки пейзаж пейзажная персидский петроглифы пещера пещерные пещеры плато
    площади площадь побережье побережья порт поселение поселения поселок постройки природные природный природы
    провинции провинция пустыня путь пьяцца район района районе районы раннехристианские резерват резерваты резиденция
    реки римской рисунки рубежи руины сады санта связанные святилища святилище святого святої священная священные
    священный севере северной села сент серра система скальные собор сооружения соседние старая старинные старый
    статуя стены стиле театр территории тропические угодья укрепления укрепленные укрепленный университет фабрика
    фабричный фаунистический форт фракийская холм холмы храм храмовый храмы центр центра центральной центре центры
    церкви церковь цитадель части часть человека шахтерский штат эпохи южной
    آثار أديرة أرخبيل أسوار أطلال أعمال إدارة الآثار الأثري الأثرية الأثريّة الأديرة الأعلى الإمبراطورية الإنسان
    الاسباني البحر البحري البحرية البدائي البركانية البرونزي البرية البعثات البوذية التاريخ التاريخي التاريخية
    التاريخيّة التذكاري التراث التراقي التي الثقافي الثقافية الجبال الجبل الجديدة الجزر الجليدية الحجاج الحجر الحجري
    الحجرية الحديث الحديد الحديقة الخاصة الخشبية الروضة الرومانية الزراعي الساحل السيدة الشرقية الصخر الصخري الصخرية
    الصخور الصناعي الصناعية الضخمة الطبيعي الطبيعية العذراء العربية العشرين العصر العصور الغابات الغابة الغربي الغربية
    الغزو الفارسية القديس القديسة القديم القديمة القرن القرون القرية القلعة الكبرى الكبير الكبيرة الكروم الكنائس
    المجموعة المحصنة المحمية المحيط المحيطة المدينة المرجانية المركز المسيحية المشهد المعالم المعمارية المقدس المقدسة
    الملحقة الملك الملكي الملكية المناجم المنتزه المنجمية المنطقة المنظر المواقع الموقع النباتية النصب النظام النقش
    النقوش الوسط الوسطى الوطني الوطنية الوطنيّة اليسوعية اليهودي بحيرات بحيرة براكين تعود تلال جامع جبال جزيرة جنوب
    حاضرة حدائق حدود حديقة حصون حفاظت خليج روضة ساحة ساحل سانت سانتا سلسلة سيدة شمال صحراء ضريح غابات غابة فيلاّ قرية
    قصور قلعة قلعه قناة كاتدرائية كاثدرائية كنائس كنيسة كهوف لجبال للحيوانات للسلام للقرن لمدينة لمنطقة مبنى متحف مجمع
    مجمعات مجموعة مجمَّع مجمّع محطة محميات محمية محميّات مدافن مدينة مرفأ مركز مشهد معابد معبد مقابر مقاطعة مملكة
    مناطق منتزه منطقة منطقه منظر مواقع موقع مونتي میدان نظام وادي والثقافي والساحة والمشهد والمناظر والمواقع وجزيرة
    وحدائق وحديقة ودير وقصر وكاتدرائية وكنيسة ولادة ومجموعة ومحيطها ومقبرتها ومواقع ونظام پارک
    αρχαιολογικος εθνικο μονη παρκο χωρος העתיקה טירת לאומי שמורת निकुञ लेणी জাতীয ദേശീയോദ യാനം ეროვნული პარკი', '\s+', ' ', 'g')), ' ')
$$;

-- What the names of World Heritage sites and of the objects OpenStreetMap maps carry beside: in the list's six
-- languages (English, French, Spanish, Arabic, Russian, Chinese) and the object's own, words for what a place is,
-- where it lies by compass, its age or size, articles and numbers. Read from the names the catalogue held on
-- 2026-12-30: the words three sites or more share, or a site shares with another's object, less those that name a
-- place or a person (Porto, Iguazu, Santiago). Without them Lushan and Simien are one place by
-- "Parc national", "Национальный парк" and "المنتزه الوطني". Only the question whether an outline is the place's
-- reads them: the search for a ruin near a place keeps to generic_site_words().
-- Class (b): read by the derivation of where a place stands, on every write of its outline or its name.
CREATE OR REPLACE FUNCTION generic_name_words() RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT generic_site_words() || generic_latin_words() || generic_other_script_words()
$$;

-- Class (b): the words of a name that say which place it is: of four letters or more, folded, and not one that
-- says only what it is, the words of generic. "Temple of Gerf Hussein" is gerf and hussein.
CREATE OR REPLACE FUNCTION telling_words(name text, generic text[]) RETURNS SETOF text
LANGUAGE sql IMMUTABLE AS $$
  SELECT w FROM regexp_split_to_table(name_match_key(name), ' ') w WHERE length(w) >= 4 AND w <> ALL (generic)
$$;

-- Class (b): whether one of an object's names is the place's (ADR-0352 decision 2): the same name, folded; or a
-- telling word in common (telling_words()), read of what the object's name says before its first comma, since
-- what follows says where it is: "Umm Balad, Mons Porphyrites" is the quarry of Umm Balad, not the one of Mons
-- Porphyrites. A place's own name is read whole: a World Heritage title parts a list by its commas.
CREATE OR REPLACE FUNCTION names_one_place(place_names text[], object_names text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  WITH words AS MATERIALIZED (SELECT generic_name_words() AS generic)
  SELECT EXISTS (SELECT name_match_key(p) FROM unnest(place_names) p WHERE name_match_key(p) <> ''
                 INTERSECT SELECT name_match_key(o) FROM unnest(object_names) o)
      OR EXISTS (SELECT w FROM words, unnest(place_names) p, telling_words(p, words.generic) w
                 INTERSECT SELECT w FROM words, unnest(object_names) o, telling_words(split_part(o, ',', 1), words.generic) w)
$$;

-- Class (b): the names a place is known by: the one it shows, the one accepted of each source, a site's own line of
-- its list left out (ADR-0200: it names a component), and its names in other languages. A name a source reports and
-- nobody has accepted is none of them.
CREATE OR REPLACE FUNCTION names_of_place(place integer) RETURNS text[]
LANGUAGE sql STABLE AS $$
  SELECT array_agg(DISTINCT known.name) FROM (
    SELECT e.name::text FROM experiences e WHERE e.id = place
    UNION ALL
    SELECT r.accepted_name::text FROM source_records r
     WHERE r.experience_id = place AND r.whole_id IS DISTINCT FROM r.experience_id
    UNION ALL
    SELECT other.name FROM experiences e
     CROSS JOIN LATERAL jsonb_each_text(CASE WHEN jsonb_typeof(e.name_local) = 'object' THEN e.name_local ELSE '{}' END) other(language, name)
     WHERE e.id = place) known(name)
   WHERE known.name <> ''
$$;

-- Class (b): what OpenStreetMap calls the objects of these tags: name, int_name, official_name and alt_name, plain
-- and in each language (name:en), a list of several parted by semicolons read as several. Never old_name, a name
-- the place no longer goes by, nor a subkey that is no language (name:etymology). NULL where they carry none.
CREATE OR REPLACE FUNCTION osm_object_names(VARIADIC tags jsonb[]) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT array_agg(DISTINCT btrim(one))
    FROM unnest(tags) t CROSS JOIN LATERAL jsonb_each_text(t) said(key, value)
   CROSS JOIN LATERAL regexp_split_to_table(said.value, ';') one
   WHERE said.key ~ '^(name|int_name|official_name|alt_name)(:[a-z]{2,3}([-_][A-Za-z]+)*)?$' AND btrim(one) <> ''
$$;
