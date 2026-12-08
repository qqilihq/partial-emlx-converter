# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- `processEmlxs` and `imapImport` take an optional `progressReporter`, which receives the progress and can cancel the conversion between two files, and an optional `logger`, which receives the messages; the CLI's progress bar is built on them. `processEmlxs` also takes its arguments as one options object. See [API_USAGE.md](API_USAGE.md)
- `testImapConnection` checks IMAP settings before an import: it connects, logs in and opens the mailbox, and rejects with a message saying what to check

### Changed

- Minimum Node.js version raised from 10 to 22.12
- `processEmlxs` and `imapImport` no longer draw a progress bar or write messages to stderr; a `logger` receives the messages instead. The CLI shows both as before
- The package declares an `exports` map, so only its main entry and `package.json` can be imported. Imports of other files, such as `partial-emlx-converter/dist/converter`, fail with `ERR_PACKAGE_PATH_NOT_EXPORTED`
- `EmlxFlagNames` is frozen. It was read-only for TypeScript only, so changing it changed how the flags of every following message were decoded; it now throws in strict mode
- The package is an ES module. CommonJS code can still `require()` it on the supported Node.js versions (on 22.12, Node.js prints an `ExperimentalWarning` for this). TypeScript code compiled to CommonJS needs `"module": "nodenext"` to import it
- The CLI’s debug output is enabled with `NODE_DEBUG=converter` instead of `DEBUG=converter`, as it uses Node.js’s `util.debuglog` instead of the `debug` package. Code using the package receives the same messages with the `debug` method of a `logger`
- Updated `plist` from 3 to 5. Its `data` values are `Uint8Array`s rather than `Buffer`s, so `PlistValue` names `Uint8Array` instead of `Buffer`
- Replaced `mailsplit`, which was renamed and is deprecated, with `@zone-eu/mailsplit` 5.4.31. Quoted-printable text in the converted messages may be wrapped at different positions; the decoded content is the same

### Removed

- The `processCli` export. It started the command line interface and was meant only for the `partial-emlx-converter` command, which works as before
- The `postinstall` script, and with it the `patch-package` and `postinstall-postinstall` dependencies

### Fixed

- Crash with `TypeError: this.stream.clearLine is not a function` when a message was reported while stderr was not a terminal (redirected to a file or a pipe). The fix for this was a patch to `progress` applied in the `postinstall` script, which current npm versions do not run for dependencies by default, so installed copies never had it
- The CLI exited with status 0 when the conversion or import failed; it now exits with 1
- The published package contained `eslint.config.js`
- TypeScript projects without `skipLibCheck` failed to compile with `TS7016: Could not find a declaration file for module 'plist'`, unless they installed `@types/plist` themselves. The types of the property list are now declared by this package and exported as `PlistObject` and `PlistValue`
- An input directory which does not exist, or a file given as the input directory, ended the conversion as a success without converting anything. It is now reported as an error, and the IMAP import checks it before connecting
- The `--port` option of `imapImport` had no effect: the import connected to port 993, or 143 with `--tls no`. A value which is not a port number is now rejected
- The IMAP import gave the messages a received date which was off by as many seconds as the local time zone is minutes off UTC, such as 1 minute later in Central European Time. It now uses the date the `.emlx` file records

## [3.1.0] - 2025-02-17

### Added

- Add new `imapImport` mode which allows importing `.emlx` files directly to an IMAP server (thank you to [marvkis](https://github.com/marvkis) for the [contribution](https://github.com/qqilihq/partial-emlx-converter/pull/44)!)
- Add `--skipDeleted` option (thank you to [marvkis](https://github.com/marvkis) for the [contribution](https://github.com/qqilihq/partial-emlx-converter/pull/44)!)

### Changed

- Use `commander` for CLI parsing (thank you to [marvkis](https://github.com/marvkis) for the [contribution](https://github.com/qqilihq/partial-emlx-converter/pull/44)!)

## [3.0.4] - 2023-01-06

### Fixed

- Update mailsplit to avoid [error on Node 18](https://github.com/andris9/mailsplit/pull/16)

## [3.0.3] - 2022-01-02

### Fixed

- Prevent `TypeError: this.stream.clearLine is not a function` (see [#29](https://github.com/qqilihq/partial-emlx-converter/issues/29))

## [3.0.2] - 2020-12-30

### Fixed

- Filename in `bin` section in `package.json`
- Buffer offsets when fixing boundary strings

## [3.0.1] - 2020-12-30

### Changed

- Use dedicated `bin` directory for CLI

## [3.0.0] - 2020-12-30

### Fixed

- Ensure compatibility with various encodings (see [#17](https://github.com/qqilihq/partial-emlx-converter/issues/17))

### Changed

- Replaced individual libs (`content-disposition`, `content-type`, `eml-format]`, `libqp`, `rfc2047`) with [`mailsplit`](https://github.com/andris9/mailsplit) and completely rewrite conversion logic

## [2.0.1] - 2019-05-16

## [2.0.0] - 2019-05-05

## [1.3.1] - 2019-03-30

## [1.3.0] - 2019-03-24

## [1.2.0] - 2019-03-24

## [1.1.0] - 2019-03-24

[Unreleased]: https://github.com/qqilihq/partial-emlx-converter/compare/v3.1.0...HEAD
[3.1.0]: https://github.com/qqilihq/partial-emlx-converter/compare/v3.0.4...v3.1.0
[3.0.4]: https://github.com/qqilihq/partial-emlx-converter/compare/v3.0.3...v3.0.4
[3.0.3]: https://github.com/qqilihq/partial-emlx-converter/compare/v3.0.2...v3.0.3
[3.0.2]: https://github.com/qqilihq/partial-emlx-converter/compare/v3.0.1...v3.0.2
[3.0.1]: https://github.com/qqilihq/partial-emlx-converter/compare/v3.0.0...v3.0.1
[3.0.0]: https://github.com/qqilihq/partial-emlx-converter/compare/v2.0.1...v3.0.0
[2.0.1]: https://github.com/qqilihq/partial-emlx-converter/compare/v2.0.0...v2.0.1
[2.0.0]: https://github.com/qqilihq/partial-emlx-converter/compare/v1.3.1...v2.0.0
[1.3.1]: https://github.com/qqilihq/partial-emlx-converter/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/qqilihq/partial-emlx-converter/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/qqilihq/partial-emlx-converter/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/qqilihq/partial-emlx-converter/releases/tag/v1.1.0
