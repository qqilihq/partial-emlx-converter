# API Usage Guide

How to use `partial-emlx-converter` as a library, for example in a GUI application which shows the progress and the messages of a conversion in its own way.

## Installation

```shell
npm install partial-emlx-converter
```

## Converting

```typescript
import { processEmlxs } from 'partial-emlx-converter';

await processEmlxs({
  inputDir: '/path/to/input',
  outputDir: '/path/to/output',
  ignoreErrors: false,
  skipDeleted: false
});
```

The arguments can also be given one by one, as in earlier versions: `processEmlxs(inputDir, outputDir, ignoreErrors, skipDeleted, progressReporter, logger)`.

## Progress, cancellation and messages

Both `processEmlxs` and `imapImport` take an optional `progressReporter` and an optional `logger`. Every method of both is optional.

```typescript
import { processEmlxs, type Logger, type ProgressReporter } from 'partial-emlx-converter';

let cancelled = false;

const progressReporter: ProgressReporter = {
  // before the first file
  onStart: total => console.log(`Converting ${total} files`),
  // before each file; `current` counts from 1, `fileName` is relative to the input directory
  onProgress: (current, total, fileName) => console.log(`${current}/${total}: ${fileName}`),
  // after the last file, and after a cancellation
  onComplete: () => console.log('Done'),
  // before each file; `true` stops before it
  isCancelled: () => cancelled
};

const logger: Logger = {
  info: message => console.log(message), // such as a message skipped as deleted, or the cancellation
  warn: message => console.warn(message), // such as an attachment skipped with `ignoreErrors`
  error: message => console.error(message), // the file at which the conversion failed
  debug: message => console.debug(message) // why an attachment could not be found
};

await processEmlxs({ inputDir: '/path/to/input', outputDir: '/path/to/output', progressReporter, logger });
```

A conversion which fails still rejects, after the logger has received the name of the file.

## IMAP import

```typescript
import { imapImport } from 'partial-emlx-converter';

await imapImport('/path/to/input', {
  host: 'imap.example.com',
  port: 993,
  tls: 'yes',
  user: 'username',
  pass: 'password',
  mailbox: 'INBOX',
  progressReporter,
  logger
});
```
