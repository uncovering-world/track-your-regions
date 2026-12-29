/**
 * What a traveller does on each page the runner uses (`use.mjs`), step by step.
 * The world, a large region and a city are played with different things on the
 * map: nothing chosen, the shading that shows where places are many, the
 * places' dots, an open place, and a city's streets and buildings.
 */
const REGION_ROWS = '[data-region-index] [role="button"]';
const PLACE_ROWS = '[data-place]';
const HOVER_CARD = '[data-hover-card]';
const HEATS = ['exp-heatmap', 'world-points-heat'];
/** Near enough for every place to be a dot, and far enough for many of them to be in sight. */
const DOTS_ZOOM = 6;
const NEAR_ZOOM = 15.5;

const lit = {
  region: ({ id }) => ({ row: { appears: `[data-region-index="${id}"] [data-lit]` }, map: { map: 'region' } }),
  place: ({ id }) => ({ row: { appears: `[data-place="${id}"]:hover` }, map: { map: 'ring' }, card: { changes: HOVER_CARD } }),
  dot: () => ({ map: { map: 'ring' }, card: { changes: HOVER_CARD } }),
};

const PAGES = {
  world: { path: ({ worldView }) => `/wv/${worldView}`, play: playWorld },
  region: { path: ({ worldView, region }) => `/wv/${worldView}/r/${region}`, play: playRegion },
  city: { path: ({ worldView, city }) => `/wv/${worldView}/r/${city}`, play: playCity },
};
export const PAGE_NAMES = Object.keys(PAGES);
export const pathOfPage = (name, ids) => PAGES[name].path(ids);
/** `dotsAt` is the middle of the map where the world's and the region's dots are pointed at, as [longitude, latitude]. */
export const playPage = (name, player, dotsAt) => PAGES[name].play(player, dotsAt);

async function playWorld(player, dotsAt) {
  player.setShows('shading');
  await expectShading(player);
  await useRegions(player);
  await useMap(player);
  const choice = player.page.getByRole('group', { name: 'Places on the map' }).getByRole('button').first();
  await chooseKind(player, choice, '[aria-label="Places on the map"] button');
  await player.press(choice);
  await player.press(player.page.getByRole('menuitemcheckbox', { name: 'No places' }));
  player.setShows('nothing');
  await useMap(player);
  await player.press(choice);
  await player.press(player.page.getByRole('menuitemcheckbox', { name: 'All kinds of places' }));
  await player.moveCamera({ center: dotsAt, zoom: DOTS_ZOOM });
  player.setShows('dots');
  await player.hover('point at dots', await player.dots(), lit.dot);
}

async function playRegion(player, dotsAt) {
  player.setShows('nothing');
  await useRegions(player);
  await useMap(player);
  await openPlaces(player);
  player.setShows('shading');
  await expectShading(player);
  await usePlaces(player);
  await useMap(player);
  await chooseKindOfList(player);
  await player.moveCamera({ center: dotsAt, zoom: DOTS_ZOOM });
  player.setShows('dots');
  await player.hover('point at dots', await player.dots(), lit.dot);
  await useOpenPlace(player);
}

async function playCity(player) {
  player.setShows('nothing');
  await useRegions(player);
  await openPlaces(player);
  player.setShows('dots');
  await usePlaces(player);
  const dots = await player.dots();
  await player.hover('point at dots', dots, lit.dot);
  await useMap(player);
  await chooseKindOfList(player);
  // Round a place, so that there is one to open.
  await player.moveCamera({ center: dots[0].place, zoom: NEAR_ZOOM });
  if ((await player.drawn(['buildings', 'roads'])).length < 2) throw new Error('the map drew no streets or no buildings close by');
  player.setShows('streets, buildings');
  await useMap(player);
  await useOpenPlace(player);
}

async function useRegions(player) {
  const rows = await player.rows(REGION_ROWS);
  await player.hover('point at regions in the list', rows, lit.region);
  await player.sweepList('sweep down the regions', rows);
}

async function usePlaces(player) {
  const rows = await player.rows(PLACE_ROWS);
  await player.hover('point at places in the list', rows, lit.place);
  await player.sweepList('sweep down the places', rows);
  await player.scroll('scroll the places', player.page.locator('[role="tabpanel"] [tabindex="-1"]').first());
}

async function useMap(player) {
  await player.sweepMap('sweep over the map');
  await player.drag('drag the map');
  await player.zoom('zoom in and out');
}

async function openPlaces(player) {
  await player.click('go to the Places tab', player.page.getByRole('tab', { name: /^Places/ }), { shown: { appears: PLACE_ROWS } });
  await player.settle();
}

async function chooseKind(player, choice, button) {
  await player.press(choice);
  const kind = player.page.getByRole('menuitemcheckbox').nth(1);
  await player.click('choose a kind', kind, { shown: { changes: button } });
  await player.settle();
}

async function chooseKindOfList(player) {
  const choice = player.page.getByRole('group', { name: 'What to list' }).getByRole('button').first();
  await chooseKind(player, choice, PLACE_ROWS);
  await player.press(choice);
  await player.press(player.page.getByRole('menuitemcheckbox', { name: 'All kinds' }));
  await player.settle();
}

async function useOpenPlace(player) {
  await player.click('open a place', player.page.locator(PLACE_ROWS).first(), { shown: { appears: '[data-place-page]' } });
  await player.settle();
  player.setShows('an open place');
  await useMap(player);
  const back = player.page.locator('[data-experience-panel] button').first();
  await player.click('close the place', back, { shown: { goes: '[data-place-page]' } });
}

/** The shading may come a moment after the list, which the page answers with first. */
async function expectShading(player) {
  for (let look = 0; look < 10; look += 1) {
    if ((await player.drawn(HEATS)).length > 0) return;
    await player.settle();
  }
  throw new Error('the map drew no shading');
}
