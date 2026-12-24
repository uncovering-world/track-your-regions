FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt ./
# The lockfile names every library by version and hash, torch as its CPU build
# (ADR-0297). pip refuses one it does not name, and a source package, whose
# build would run code and fetch tools no file pins.
RUN pip install --no-cache-dir --require-hashes --only-binary :all: -r requirements.txt
# Pull Debian security patches at build time so the image isn't pinned to
# whatever package set Docker Hub last baked into python:3.12-slim. See #393.
# A cached layer keeps the patches of the day it was built, so the local scan
# sets PATCHES_AS_OF to rerun this step (#565); it sits after the pip install so
# that rerun costs the upgrade alone, not the wheels. The archive is read over
# HTTPS (ADR-0297).
ARG PATCHES_AS_OF=
RUN sed -i 's|^URIs: http:|URIs: https:|' /etc/apt/sources.list.d/*.sources \
    && apt-get update && apt-get upgrade -y \
    && apt-get clean && rm -rf /var/lib/apt/lists/*
COPY app/ ./app/
# The models' folder exists here, appuser's, so that the volume compose mounts on
# it starts as appuser's too.
RUN useradd --create-home --shell /usr/sbin/nologin appuser && chown -R appuser:appuser /app \
    && install -d -o appuser -g appuser /home/appuser/.EasyOCR
USER appuser
EXPOSE 8000
# `--limit-concurrency 8` caps in-flight requests; excess connections get a
# 503 instead of stacking unbounded threads (asvs-checklist.yaml V5.2.1_cvpy). The body-size cap
# is enforced via app/middleware.py (CV_MAX_BODY_BYTES, default 100 MB).
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--limit-concurrency", "8"]
