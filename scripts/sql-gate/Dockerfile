# The image the database checks of the SQL gates run on (#2654): the test stack's PostGIS image, the
# one docker-compose.yml's db service runs (scripts/sql-db-check.test.mjs holds the two to one digest),
# with plpgsql_check added. It is the PostgreSQL project's own package for this major version and Debian
# release, taken from their archive, which keeps every version (their repository keeps the newest
# only), and pinned by its sha256. scripts/sql-db-check.mjs builds the image on first use, under a tag
# named for this file's content.
FROM postgis/postgis:18-3.7@sha256:5444531ee802df86c55f9c9b36f95b1c56b99768278c48105e9e927fe8359a7a

ADD --checksum=sha256:5147817d32633a5215e2564d0938c0dd3f7e3c3881e028ed0a64c948e23ef47d \
  https://apt-archive.postgresql.org/pub/repos/apt/pool/main/p/plpgsql-check/postgresql-18-plpgsql-check_2.10.16-1.pgdg13%2B2_amd64.deb \
  /tmp/plpgsql_check.deb
RUN dpkg -i /tmp/plpgsql_check.deb && rm /tmp/plpgsql_check.deb
