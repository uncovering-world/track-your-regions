/**
 * A coordinate a curator sends is not 0°, 0° (#2766): that is the open sea off
 * West Africa, where a coordinate read from nothing lands, and no place stands
 * there (`experiences_pin_off_null_island`, `db/init/08-ground.sql`). A request
 * body is refused here, so the answer names the field rather than failing the
 * write. A place on the equator or the prime meridian alone is no such point.
 */

/** Whether a body's coordinate, where it sends one, stands somewhere other than 0°, 0°. */
export const offNullIsland = (body: { latitude?: number; longitude?: number }): boolean =>
  !(body.latitude === 0 && body.longitude === 0);

/** The refusal of a body at 0°, 0°, on its latitude. */
export const NULL_ISLAND_REFUSAL = {
  message: '0°, 0° is open sea off West Africa, not a place. Enter the place\'s own coordinate.',
  path: ['latitude'],
};
