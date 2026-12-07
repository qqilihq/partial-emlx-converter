#!/bin/sh
# Installs the packed package with npm into an empty project and uses it the
# way its users do, with the `node` on the PATH: CI runs this on the oldest
# supported Node.js versions, which the development tools do not support.
#
# usage: test/package-smoke.sh <path to the .tgz from `pnpm pack`>
set -eu

tarball=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
testdata=$(cd "$(dirname "$0")" && pwd)/__testdata/input
consumer=$(mktemp -d)
output=$(mktemp -d)
cd "$consumer"

echo "Node.js $(node --version), npm $(npm --version)"
echo '{ "name": "consumer", "version": "1.0.0", "private": true }' > package.json
npm install --no-audit --no-fund "$tarball"

node --eval "
  const { processEmlx, EmlxFlagNames } = require('partial-emlx-converter');
  if (typeof processEmlx !== 'function' || !Object.isFrozen(EmlxFlagNames)) throw new Error('unexpected exports');
"
node --input-type=module --eval "
  import { processEmlx } from 'partial-emlx-converter';
  if (typeof processEmlx !== 'function') throw new Error('unexpected exports');
"
node --eval "
  try {
    require('partial-emlx-converter/dist/converter.js');
  } catch (error) {
    if (error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED') process.exit(0);
    throw error;
  }
  throw new Error('a file which is not exported could be imported');
"

./node_modules/.bin/partial-emlx-converter convert --ignoreErrors "$testdata" "$output" 2>/dev/null
converted=$(ls "$output" | wc -l | tr -d ' ')
if [ "$converted" -ne 10 ]; then
  echo "expected 10 converted messages, got $converted" >&2
  exit 1
fi

if ./node_modules/.bin/partial-emlx-converter convert "$consumer/does-not-exist" "$output" 2>/dev/null; then
  echo 'expected the CLI to fail for an input directory which does not exist' >&2
  exit 1
fi

echo 'The package works.'
