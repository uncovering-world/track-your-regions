-- How wide and how high the pictures the catalogue shows are, so that a list lays out its rows before a picture
-- has loaded and cuts none (#3700). A shape is the file's and not the place's: a place and a work may show one
-- picture, and a shape that changes is no change to either.
-- Writer: services/sync/commonsCredits.ts. Reader: db/pictureShapes.ts, for the lists of places and of works.
CREATE TABLE IF NOT EXISTS picture_shapes (
    -- the picture's address as the catalogue holds it:
    -- http://commons.wikimedia.org/wiki/Special:FilePath/FujiSunriseKawaguchiko2025WP.jpg
    image_url text NOT NULL CONSTRAINT picture_shapes_pkey PRIMARY KEY,
    width     integer NOT NULL CONSTRAINT picture_shapes_width_check CHECK (width > 0),
    height    integer NOT NULL CONSTRAINT picture_shapes_height_check CHECK (height > 0)
);

COMMENT ON TABLE picture_shapes IS 'The width and height of a picture on Wikimedia Commons, by the picture''s address (#3700): read with its credit, or from our copy of the Commons files, and again when the credit is renewed. A picture with no row has a shape nobody has read yet. Writer: services/sync/commonsCredits.ts.';
