# The smoke's image plus plpgsql_check (R14-23): the pinned Debian one, nothing else changed.
# Build: docker build -t tyr-postgis-plpgsqlcheck:18-3.7 . (the build needs the network for apt); IMAGE holds the digest built.
FROM postgis/postgis:18-3.7@sha256:32d4f36c5ac6f109f99f0292d5cabb2a224e066f300046078fa71a9660e3c5bd
# PGDG's package, pinned: the repository keeps the newest builds only, so a pin that has aged out fails the build
# loudly and is moved to the current one with a re-run of the measurement.
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-18-plpgsql-check=2.10.16-1.pgdg13+2 \
 && rm -rf /var/lib/apt/lists/*
