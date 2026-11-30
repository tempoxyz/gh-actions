#!/usr/bin/env bash
set -euo pipefail

url=$1
destination=$2
partial=$(mktemp "${destination}.XXXXXXXXXX")
trap 'rm -f -- "$partial"' EXIT

# GitHub can serve a cached redirect whose release-asset JWT has expired.
# curl --retry doesn't cover HTTP 618. Request a fresh redirect from the
# original release URL with a distinct query on each retry.
request_url=$url
for attempt in 1 2 3; do
  : > "$partial"
  if http_status=$(curl -fsSL --retry 3 --write-out '%{http_code}' --output "$partial" -- "$request_url"); then
    mv -f -- "$partial" "$destination"
    exit 0
  else
    curl_status=$?
  fi
  if [[ "$curl_status" != 22 || "$http_status" != 618 || "$attempt" == 3 ]]; then
    exit "$curl_status"
  fi
  echo "setup-foundry: HTTP 618 for ${destination##*/}; requesting a fresh release redirect" >&2
  request_url="$url?setup_foundry_retry=${partial##*.}-$attempt"
done
