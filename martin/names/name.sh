#!/bin/sh
# The name of the release that holds the names: that of the file itself, since
# it is worked out in a minute and may be worked out again to be compared.
echo "ground-names-$(cut -c1-12 "$(dirname "$0")/names.sha256")"
