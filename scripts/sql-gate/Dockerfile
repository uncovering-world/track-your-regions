# The image the database checks of the SQL gates run on (#2654): the test stack's PostGIS image, the
# one docker-compose.yml's db service runs (scripts/sql-db-check.test.mjs holds the two to one tag),
# with plpgsql_check added. Alpine carries no PGDG package, so the extension is built from its
# release, pinned by version and by the tarball's sha256, and the build tools leave in the same layer.
# scripts/sql-db-check.mjs builds it on first use, under a tag named for this file's content.
FROM postgis/postgis:17-3.5-alpine@sha256:894f570c0cf0664ed5576a8fd5d5bfb8fb1b19d592885b686c3a88c8bd90c41f

ARG PLPGSQL_CHECK_VERSION=2.10.16
ARG PLPGSQL_CHECK_SHA256=b4734ffac4110348e8b963abb5b4f97cf0ade819ab92a74f0ddd47c4141288e3

# The build tools follow the Alpine release of the base image and are deleted with the layer they
# build in, so they are not pinned one by one; what lands in the image is the pinned release.
# with_llvm=no: the server was built with LLVM, and the extension needs no JIT bitcode.
# hadolint ignore=DL3018
RUN apk add --no-cache --virtual .build-deps build-base curl icu-dev \
 && curl -fsSL -o /tmp/plpgsql_check.tar.gz \
      "https://github.com/okbob/plpgsql_check/archive/refs/tags/v${PLPGSQL_CHECK_VERSION}.tar.gz" \
 && echo "${PLPGSQL_CHECK_SHA256}  /tmp/plpgsql_check.tar.gz" > /tmp/plpgsql_check.sha256 \
 && sha256sum -c /tmp/plpgsql_check.sha256 \
 && mkdir /tmp/plpgsql_check \
 && tar -xzf /tmp/plpgsql_check.tar.gz -C /tmp/plpgsql_check --strip-components=1 \
 && make -C /tmp/plpgsql_check USE_PGXS=1 with_llvm=no \
 && make -C /tmp/plpgsql_check USE_PGXS=1 with_llvm=no install \
 && rm -rf /tmp/plpgsql_check /tmp/plpgsql_check.tar.gz /tmp/plpgsql_check.sha256 \
 && apk del .build-deps
