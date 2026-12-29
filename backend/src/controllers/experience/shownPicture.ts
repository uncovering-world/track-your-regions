/**
 * The picture a museum's link shows a work by (#1733): its own copy's, where
 * the link holds one, and the work's otherwise. One work hangs in several
 * museums where it is a print or a cast, so the Rijksmuseum shows its own
 * *Great Wave*, and the MAK, which has no picture of its own, the one every
 * museum shares, said to be of another impression.
 */

import { shapeOfPictureSql } from '../../db/pictureShapes.js';

/**
 * The columns of a list of works that say which picture is shown, for the work
 * `t` through its link `et`, which may be null where several museums show it.
 */
export const shownPictureColumns = (t: string, et: string): string => `
      COALESCE(${et}.copy_image_url, ${t}.image_url) AS image_url,
      CASE WHEN ${et}.copy_image_url IS NULL THEN ${t}.metadata->'imageCredit' ELSE ${et}.copy_image_credit END AS image_credit,
      ${shapeOfPictureSql(`COALESCE(${et}.copy_image_url, ${t}.image_url)`)} AS image_shape,
      CASE WHEN ${et}.copy_image_url IS NOT NULL THEN 'own'
           WHEN ${et}.holds_copy AND ${t}.image_url IS NOT NULL THEN 'another' END AS pictured_copy`;
