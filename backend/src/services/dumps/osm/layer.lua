-- The OpenStreetMap layer's flex style (ADR-0134): which objects of the cut
-- become rows of the layer, with every tag, and the full geometry of the
-- objects a kind draws, of the objects that carry an item `drawnItems`
-- lists, of the areas carrying a serial site's part's item that are no
-- administrative boundary, of the areas that are members of a World Heritage
-- site's site relation and of the lines of Squares & streets' candidates,
-- and a point for the rest (ADR-0136, ADR-0157, ADR-0194, ADR-0242, #2742).
--
-- The cut osm2pgsql reads holds the selected objects, the objects the
-- catalogue names and the World Heritage sites' site relations, the highway
-- and place ways and relations near a street item's point, and what those
-- are drawn from: a kept way's nodes and a kept relation's members. Only the
-- first two, the members of those site relations, and the ways and
-- multipolygons that are a street item's line or area, become rows. The
-- selection is the same expression file `osmium tags-filter` cut with
-- (layerSelection.ts), and the named objects are the file `osmium getid`
-- read, so the rows and the cut cannot disagree. The drawn rule, the drawn
-- items, the parts' items and the administrative tags are layerSelection.ts's
-- too, the street items layerStreets.ts's and the site relations' members
-- layerSites.ts's. layerBuild.ts names them all through the environment.

local function required(name)
  local value = os.getenv(name)
  if value == nil or value == '' then error(name .. ' is not set') end
  return value
end

-- key -> true for any value, or a set of the values that select.
local selected = {}
for line in io.lines(required('OSM_LAYER_SELECTION')) do
  local expression = line:match('^nwr/(.+)$')
  if expression then
    local key, values = expression:match('^([^=]+)=(.+)$')
    if key then
      local set = {}
      for value in values:gmatch('[^,]+') do set[value] = true end
      selected[key] = set
    else
      selected[expression] = true
    end
  end
end

-- key -> true where any value but 'no' draws, or a set of the values that do.
local drawn = {}
for line in io.lines(required('OSM_LAYER_DRAWN')) do
  local key, values = line:match('^([^=]+)=(.+)$')
  if key then
    local set = {}
    for value in values:gmatch('[^,]+') do set[value] = true end
    drawn[key] = set
  elseif line ~= '' then
    drawn[line] = true
  end
end

-- 'n123', 'w45', 'r6': the objects kept whatever their tags.
local pinned = {}
for line in io.lines(required('OSM_LAYER_PINS')) do
  if line ~= '' then pinned[line] = true end
end

-- 'Q123': the items whose objects are kept whole, which a world-view import
-- matches a region by: its own, and those its page's mapshapes list (ADR-0158);
-- and the items of the bridges, tunnels and dams whose line places them
-- (ADR-0212).
local drawnItems = {}
for line in io.lines(required('OSM_LAYER_DRAWN_ITEMS')) do
  if line ~= '' then drawnItems[line] = true end
end

-- 'Q123': the items of serial World Heritage sites' parts and of the places of
-- the kinds that read no outline of their own, whose areas are kept whole for
-- their outline unless they are an administrative boundary (ADR-0242 decision 2,
-- partOutlines.ts; ADR-0357, namedOutlines.ts).
local areaItems = {}
for line in io.lines(required('OSM_LAYER_AREA_ITEMS')) do
  if line ~= '' then areaItems[line] = true end
end

-- key -> true where any value is carried, or a set of the values: the tags
-- of an administrative or cadastral boundary (ADMINISTRATIVE_TAGS).
local administrative = {}
for line in io.lines(required('OSM_LAYER_ADMINISTRATIVE')) do
  local key, values = line:match('^([^=]+)=(.+)$')
  if key then
    local set = {}
    for value in values:gmatch('[^,]+') do set[value] = true end
    administrative[key] = set
  elseif line ~= '' then
    administrative[line] = true
  end
end

-- 'Q123\tlat\tlon\tname|name': Squares & streets' candidates, whose lines are
-- kept whole (ADR-0194, layerStreets.ts). A way is an item's line when its
-- wikidata tag is the item, or one of its names is the item's name, and it
-- lies within the reach of the item's point.
local streetReach = tonumber(required('OSM_LAYER_STREET_REACH_M'))
-- The highway values a street's line is drawn with (STREET_HIGHWAYS); a way
-- of a place (a square drawn as place=square) is one too.
local streetHighways = {}
for value in required('OSM_LAYER_STREET_HIGHWAYS'):gmatch('[^,]+') do streetHighways[value] = true end
local streetPoints = {}
local streetsNamed = {}
for line in io.lines(required('OSM_LAYER_STREETS')) do
  local qid, lat, lon, names = line:match('^(Q%d+)\t([^\t]+)\t([^\t]+)\t(.*)$')
  if qid then
    local point = { qid = qid, lat = tonumber(lat), lon = tonumber(lon) }
    streetPoints[qid] = streetPoints[qid] or {}
    table.insert(streetPoints[qid], point)
    for name in names:gmatch('[^|]+') do
      streetsNamed[name] = streetsNamed[name] or {}
      table.insert(streetsNamed[name], point)
    end
  end
end

-- 'w111389011' -> '{relation/16138006}': the members of the site relations
-- carrying a World Heritage number (layerSites.ts), kept whole where they are
-- an area and named with the relations they belong to (#2742, ADR-0233
-- decision 2), as a PostgreSQL array literal.
local siteMembers = {}
for line in io.lines(required('OSM_LAYER_SITE_MEMBERS')) do
  local member, relations = line:match('^([nwr]%d+)\t(.+)$')
  if member then siteMembers[member] = '{' .. relations .. '}' end
end

local objects = osm2pgsql.define_table({
  name = required('OSM_LAYER_TABLE'),
  schema = 'workbench',
  ids = { type = 'any', type_column = 'osm_type', id_column = 'osm_id' },
  columns = {
    { column = 'tags', type = 'jsonb', not_null = true },
    { column = 'wikidata', type = 'text' },
    { column = 'wikipedia', type = 'text' },
    { column = 'geom', type = 'geometry', projection = 4326 },
    -- The Squares & streets item a highway or a place way, or such an area
    -- relation, is the line or the area of.
    { column = 'street_item', type = 'text' },
    -- The site relations carrying a World Heritage number the object is a
    -- member of (#2742).
    { column = 'site_relations', type = 'text', sql_type = 'text[]' },
  },
  -- The build gives the table the live table's indexes once it is loaded.
  indexes = {},
  -- No spatial clustering: the layer is read by item and by tag, and by
  -- nearness only for the venues near a point (ADR-0191), which the GiST index
  -- answers; clustering copies the whole loaded table into a sorted one (22 GB
  -- on the first build, 2026-10-22).
  cluster = 'no',
})

local function selects(tags)
  for key, values in pairs(selected) do
    local value = tags[key]
    if value ~= nil and (values == true or values[value]) then return true end
  end
  return false
end

local function draws(tags)
  for key, values in pairs(drawn) do
    local value = tags[key]
    if value ~= nil then
      if values == true then
        if value ~= 'no' then return true end
      elseif values[value] then
        return true
      end
    end
  end
  return false
end

-- Whether the object carries one of the administrative tags.
local function isAdministrative(tags)
  for key, values in pairs(administrative) do
    local value = tags[key]
    if value ~= nil and (values == true or values[value]) then return true end
  end
  return false
end

-- Whether the geometry is an area: a closed way's polygon, an area relation's
-- multipolygon.
local function isArea(geometry)
  if geometry == nil or geometry:is_null() then return false end
  local shape = geometry:geometry_type()
  return shape == 'POLYGON' or shape == 'MULTIPOLYGON'
end

-- Whether the object is kept whole: a kind draws it, it carries an item
-- drawn for a region, a line or a surface, or it is an area carrying a part's
-- item and no administrative boundary, which is never a part's ground, or an
-- area that is a member of a World Heritage site's site relation. A part's
-- route, open way or closed way its mapper says is a line (`area=no`) stays a
-- point: only an area is a part's or a site's outline.
local function whole(tags, geometry, member)
  local item = tags.wikidata
  local area = isArea(geometry) and tags.area ~= 'no'
  return draws(tags) or drawnItems[item]
    or (areaItems[item] and area and not isAdministrative(tags))
    or (member and area)
end

-- Where an object no kind draws is: a point inside its largest area, which
-- lies on the object, or else the centre of its line or of its members, which
-- may not. A reader locates the object by it and never places anything by it.
local function locator(geometry)
  if geometry == nil or geometry:is_null() then return geometry end
  local shape = geometry:geometry_type()
  if shape == 'POINT' then return geometry end
  if shape == 'POLYGON' then return geometry:pole_of_inaccessibility() end
  if shape == 'MULTIPOLYGON' or shape == 'GEOMETRYCOLLECTION' then
    local largest, size = nil, 0
    for part in geometry:geometries() do
      if part:geometry_type() == 'POLYGON' and part:area() > size then
        largest, size = part, part:area()
      end
    end
    if largest ~= nil then return largest:pole_of_inaccessibility() end
  end
  return geometry:centroid()
end

-- Whether a point lies within the reach of the box west, south, east, north.
local function within(point, west, south, east, north)
  local dLat = streetReach / 111000
  local dLon = dLat / math.max(0.05, math.cos(math.rad(point.lat)))
  return point.lat >= south - dLat and point.lat <= north + dLat and point.lon >= west - dLon and point.lon <= east + dLon
end

-- The item a highway or a place way, or a multipolygon of either, is the
-- line or the area of: its own wikidata tag's where that item is near, else
-- the first item of one of its names that is. A square mapped as a
-- multipolygon (Leipzig's Naschmarkt, relation 1067725) is matched as its way
-- would be.
local function streetOf(object)
  local tags = object.tags
  if not (streetHighways[tags.highway] or tags.place) then return nil end
  local west, south, east, north = object:get_bbox()
  if west == nil then return nil end
  for _, point in ipairs(streetPoints[tags.wikidata] or {}) do
    if within(point, west, south, east, north) then return point.qid end
  end
  for key, value in pairs(tags) do
    if key == 'name' or key:sub(1, 5) == 'name:' then
      for _, point in ipairs(streetsNamed[value] or {}) do
        if within(point, west, south, east, north) then return point.qid end
      end
    end
  end
  return nil
end

local function keep(object, kind, geometry, street)
  local member = siteMembers[kind .. object.id]
  if not (street or member or selects(object.tags) or pinned[kind .. object.id]) then return end
  objects:insert({
    tags = object.tags,
    wikidata = object.tags.wikidata,
    wikipedia = object.tags.wikipedia,
    geom = (street or whole(object.tags, geometry, member ~= nil)) and geometry or locator(geometry),
    street_item = street,
    site_relations = member,
  })
end

function osm2pgsql.process_node(object)
  keep(object, 'n', object:as_point())
end

-- A closed way is drawn as the area it encloses, and as its line where that
-- area is not valid; an open way as its line, and so is a street's closed
-- highway that is no area.
function osm2pgsql.process_way(object)
  local street = streetOf(object)
  -- A closed highway is a line (a roundabout, a looped path) unless it is
  -- drawn as an area; a square's own way encloses it.
  local area = object.is_closed and (street == nil or object.tags.place ~= nil or object.tags.area == 'yes')
  local geometry = nil
  if area then geometry = object:as_polygon() end
  if geometry == nil or geometry:is_null() then geometry = object:as_linestring() end
  keep(object, 'w', geometry, street)
end

-- An area relation as its multipolygon; any other (a site, a route) as the
-- collection of its members' geometries. A multipolygon may be a square's or
-- a street's area; a boundary never is.
function osm2pgsql.process_relation(object)
  local kind = object.tags.type
  local geometry
  local street = nil
  if kind == 'multipolygon' or kind == 'boundary' then
    geometry = object:as_multipolygon()
    if kind == 'multipolygon' then street = streetOf(object) end
  else
    geometry = object:as_geometrycollection()
  end
  keep(object, 'r', geometry, street)
end
