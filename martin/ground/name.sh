#!/bin/sh
# The name of the release that holds the ground this folder draws: it changes
# with anything the picture is made of, so a release is never drawn over.
cd "$(dirname "$0")" || exit 1
echo "ground-$(cat draw.py requirements.txt sources.sha256 | sha256sum | cut -c1-12)"
