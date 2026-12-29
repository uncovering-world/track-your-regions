/**
 * The shape of a picture a list shows, its width over its height (`picture_shapes`,
 * `db/init/26-picture-shapes.sql`, #3700): 1.5 for a photograph three wide by two high.
 * Null where nobody has read it yet, or where the row has no picture.
 */
export const pictureShapeSql = (alias: string): string => shapeOfPictureSql(`${alias}.image_url`);

/** The same of the picture whose address the expression gives. */
export const shapeOfPictureSql = (address: string): string =>
  `(SELECT round(shape.width::numeric / shape.height, 2)::float8 FROM picture_shapes shape WHERE shape.image_url = ${address})`;
