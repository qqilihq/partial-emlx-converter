import fs from 'node:fs';
import path from 'node:path';
import { parse as parsePlist } from 'plist';
import { ImapFlow, type ImapFlowError } from 'imapflow';

import { Splitter, Joiner, Rewriter } from '@zone-eu/mailsplit';
import { Transform, type TransformCallback, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

// The types of the property list at the end of an `.emlx` file: those of
// `plist`, but read-only, and with a name for the dictionary.
export type PlistValue = string | number | boolean | Date | Uint8Array | PlistObject | readonly PlistValue[];
export interface PlistObject {
  readonly [x: string]: PlistValue;
}

class DeletedMessageError extends Error {
  constructor(...args: string[] | undefined[]) {
    super(...args);
    this.name = 'DeletedMessageError';
  }
}

/**
 * Receives the progress of `processEmlxs` and `imapImport`, and can cancel
 * them between two files.
 */
export interface ProgressReporter {
  /**
   * Called before the first file.
   * @param total The number of files to process.
   */
  onStart?(total: number): void;

  /**
   * Called before each file.
   * @param current The number of the file, from 1.
   * @param total The number of files to process.
   * @param fileName The path of the file, relative to the input directory.
   */
  onProgress?(current: number, total: number, fileName: string): void;

  /**
   * Called after the last file, and after a cancellation.
   */
  onComplete?(): void;

  /**
   * Called before each file; `true` stops before it.
   */
  isCancelled?(): boolean;
}

/**
 * Receives the messages of `processEmlxs` and `imapImport`, such as the
 * attachments which `ignoreErrors` skipped, and with `debug` why an
 * attachment could not be found.
 */
export interface Logger {
  info?(message: string): void;
  warn?(message: string): void;
  error?(message: string): void;
  debug?(message: string): void;
}

async function setupEnv(inputDir: string, progressReporter?: ProgressReporter) {
  // checked first, so that the error names the input directory
  const stats = await fs.promises.stat(inputDir).catch(() => undefined);
  if (!stats?.isDirectory()) {
    throw new Error(`Input directory not found: ${inputDir}`);
  }
  const files = await findEmlxFiles(inputDir);
  progressReporter?.onStart?.(files.length);
  return files;
}

/**
 * The paths of the `.emlx` and `.partial.emlx` files in the directory and
 * its subdirectories, relative to it and sorted. As the `glob` package did
 * before, it leaves out names which start with a dot and does not descend into
 * symbolic links to directories (which could form a loop), but includes
 * symbolic links to files.
 */
async function findEmlxFiles(directory: string): Promise<string[]> {
  // one list for the whole walk: spreading a subdirectory's files into it,
  // as push(...files), fails with a RangeError for a few 100,000 of them
  const files: string[] = [];
  async function walk(subdirectory: string) {
    for (const entry of await fs.promises.readdir(path.join(directory, subdirectory), { withFileTypes: true })) {
      if (entry.name.startsWith('.')) {
        continue;
      }
      const entryPath = path.join(subdirectory, entry.name);
      if (entry.isDirectory()) {
        await walk(entryPath);
      } else if (entry.name.endsWith('.emlx') && (entry.isFile() || entry.isSymbolicLink())) {
        files.push(entryPath);
      }
    }
  }
  await walk('');
  return files.sort();
}

/**
 * The options of `processEmlxs`.
 */
export interface ProcessEmlxsOptions {
  inputDir: string;
  outputDir: string;
  ignoreErrors?: boolean;
  skipDeleted?: boolean;
  progressReporter?: ProgressReporter;
  logger?: Logger;
}

export async function processEmlxs(options: ProcessEmlxsOptions): Promise<void>;
export async function processEmlxs(
  inputDir: string,
  outputDir: string,
  ignoreErrors?: boolean,
  skipDeleted?: boolean,
  progressReporter?: ProgressReporter,
  logger?: Logger
): Promise<void>;
export async function processEmlxs(
  inputDirOrOptions: string | ProcessEmlxsOptions,
  outputDir?: string,
  ignoreErrors?: boolean,
  skipDeleted?: boolean,
  progressReporter?: ProgressReporter,
  logger?: Logger
): Promise<void> {
  const options: ProcessEmlxsOptions =
    typeof inputDirOrOptions === 'string'
      ? { inputDir: inputDirOrOptions, outputDir: outputDir!, ignoreErrors, skipDeleted, progressReporter, logger }
      : inputDirOrOptions;
  const { inputDir, progressReporter: reporter, logger: log } = options;
  const files = await setupEnv(inputDir, reporter);
  for (const [index, file] of files.entries()) {
    if (reporter?.isCancelled?.()) {
      log?.info?.('Conversion cancelled by user');
      break;
    }
    reporter?.onProgress?.(index + 1, files.length, file);
    const resultPath = path.join(options.outputDir, `${stripExtension(path.basename(file))}.eml`);
    try {
      const writeStream = fs.createWriteStream(resultPath);
      const res = await processEmlx(
        path.join(inputDir, file),
        writeStream,
        options.ignoreErrors,
        options.skipDeleted,
        log
      );
      res.messages.forEach(message => log?.warn?.(`${file}: ${message}`));
    } catch (e) {
      if (e instanceof DeletedMessageError && e.message == 'DELETED') {
        log?.info?.(`${file}: Message is marked as deleted (skipped)`);
        await fs.promises.unlink(resultPath);
        continue;
      }
      log?.error?.(
        `Encountered error when processing ${file} -- run with '--ignoreErrors' argument to avoid aborting the conversion.`
      );
      throw e;
    }
  }
  reporter?.onComplete?.();
}

/**
 * Checks the IMAP settings: connects, logs in and opens the mailbox. Resolves
 * with a message saying so, or rejects with one saying what to check, with
 * imapflow's error as `cause`.
 */
export async function testImapConnection(options: {
  host: string;
  port: number;
  user: string;
  pass: string;
  mailbox: string;
  tls: boolean;
}): Promise<{ success: true; message: string }> {
  const conn = new ImapFlow({
    host: options.host,
    port: options.port,
    auth: {
      user: options.user,
      pass: options.pass
    },
    secure: options.tls,
    logger: false
  });
  try {
    try {
      await conn.connect();
    } catch (error) {
      throw new Error(describeConnectionError(error as ImapFlowError, options), { cause: error });
    }
    try {
      await conn.mailboxOpen(options.mailbox);
    } catch (error) {
      throw new Error(describeMailboxError(error as ImapFlowError, options.mailbox), { cause: error });
    }
    return {
      success: true,
      message: `Successfully connected to ${options.host} and accessed mailbox "${options.mailbox}".`
    };
  } finally {
    // also after a failed connection, which leaves nothing to log out of
    await conn.logout().catch(() => undefined);
  }
}

// By imapflow's properties, rather than its messages, which do not say
// what happened: a missing mailbox is "Command failed".
function describeConnectionError(error: ImapFlowError, options: { host: string; port: number; tls: boolean }): string {
  const address = `${options.host}:${options.port}`;
  if (error.code === 'ENOTFOUND' || error.code === 'EAI_AGAIN') {
    return `Cannot resolve hostname "${options.host}". Please check the IMAP server address.`;
  }
  if (error.code === 'ECONNREFUSED') {
    return `Connection refused to ${address}. Please check the server address and port number.`;
  }
  if (
    error.code === 'ETIMEDOUT' ||
    error.code === 'CONNECT_TIMEOUT' ||
    error.code === 'GREETING_TIMEOUT' ||
    error.code === 'UPGRADE_TIMEOUT' ||
    error.code === 'ETIMEOUT'
  ) {
    // without TLS, a port which expects it waits for a handshake
    const tlsHint = options.tls ? '' : ' If the port expects TLS, please enable it.';
    return `Connection timeout to ${address}. The server may be unreachable or behind a firewall.${tlsHint}`;
  }
  // with TLS, a port which does not expect it fails the handshake with an
  // OpenSSL error, such as ERR_SSL_WRONG_VERSION_NUMBER
  if (error.tlsFailed || error.code?.startsWith('ERR_SSL_')) {
    // without TLS, imapflow still upgrades with STARTTLS when the server offers it
    return `TLS/SSL error connecting to ${address}: ${error.reason ?? error.message}. Please check the TLS setting and the port, and that the server's certificate is trusted.`;
  }
  if (error.authenticationFailed) {
    return 'Authentication failed. Please check your username and password.';
  }
  return `Connection failed: ${error.message}`;
}

function describeMailboxError(error: ImapFlowError, mailbox: string): string {
  if (error.mailboxMissing) {
    return `Mailbox "${mailbox}" does not exist on the server. Please check the mailbox name.`;
  }
  if (error.serverResponseCode === 'NOPERM') {
    return `Access denied to mailbox "${mailbox}". Please check your permissions.`;
  }
  return `Cannot access mailbox "${mailbox}": ${error.responseText ?? error.message}`;
}

export async function imapImport(
  inputDir: string,
  options: {
    port: number;
    ignoreErrors?: boolean;
    skipDeleted?: boolean;
    tls: 'yes' | 'no';
    host: string;
    user: string;
    pass: string;
    mailbox: string;
    progressReporter?: ProgressReporter;
    logger?: Logger;
  }
): Promise<void> {
  const conn = new ImapFlow({
    host: options.host,
    port: options.port,
    auth: {
      user: options.user,
      pass: options.pass
    },
    secure: options.tls == 'yes',
    logger: false
  });
  // before connecting, so that a wrong input directory does not connect first
  const { progressReporter: reporter, logger: log } = options;
  const files = await setupEnv(inputDir, reporter);
  await conn.connect();
  try {
    for (const [index, file] of files.entries()) {
      if (reporter?.isCancelled?.()) {
        log?.info?.('Conversion cancelled by user');
        break;
      }
      reporter?.onProgress?.(index + 1, files.length, file);
      try {
        let writeStream: Writable;
        const writeStreamCollector = new Promise<Buffer>(resolve => {
          writeStream = new (class extends Writable {
            // _write(chunk: any, encoding: string, callback: (error?: Error | null) => void): void;
            _buf: Buffer[] = [];
            override _write(chunk: Buffer, _encoding: string, callback: (error?: Error | null) => void): void {
              this._buf.push(chunk);
              callback();
            }
            override _final(callback: (error?: Error | null) => void): void {
              resolve(Buffer.concat(this._buf));
              callback();
            }
          })();
        });
        const res = await processEmlx(
          path.join(inputDir, file),
          writeStream!,
          options.ignoreErrors,
          options.skipDeleted,
          log
        );
        res.messages.forEach(message => log?.warn?.(`${file}: ${message}`));
        const msgData = await writeStreamCollector;
        const dateRecvTS = res.plData['date-received'] as number | undefined;
        if (!dateRecvTS) {
          throw new Error('no date-received in plist!'); // we could get 'Date' from message headers als fallback when this happens.
        }
        // seconds since 1970 in UTC, as the Date header of the messages shows
        const dateRecv = new Date(dateRecvTS * 1000);
        // map emlx flags to imap flags
        const imapFlags: string[] = [];
        for (const flag of res.flags) {
          if (flag == 'read') imapFlags.push('\\Seen');
          else if (flag == 'answered') imapFlags.push('\\Answered');
          else if (flag == 'deleted') imapFlags.push('\\Deleted');
          else if (flag == 'draft') imapFlags.push('\\Draft');
          else if (flag == 'flagged') imapFlags.push('\\Flagged');
        }
        await conn.append(options.mailbox, msgData, imapFlags, dateRecv);
      } catch (e) {
        if (e instanceof DeletedMessageError && e.message == 'DELETED') {
          log?.info?.(`${file}: Message is marked as deleted (skipped)`);
          continue;
        }
        if (e instanceof Error) {
          log?.error?.(`Caught Error: ${e.message}`);
          if (e.message.startsWith('Could not get attachment')) {
            log?.error?.(
              `Encountered error when processing ${file} -- run with '--ignoreErrors' argument to avoid aborting the conversion.`
            );
          }
        }
        throw e;
      }
    }
    reporter?.onComplete?.();
  } finally {
    await conn.logout();
  }
}

// 'X-Apple-Content-Length' denotes an external attachment in case of .partial.emlx
const appleContentLengthHeader = 'X-Apple-Content-Length';

/**
 * Process a single .emlx or .partial.emlx file.
 *
 * @param emlxFile Path to the file.
 * @param resultStream The stream to which to write the result as `.eml`.
 * @param ignoreErrors `true` to report a missing attachment in `messages`
 * instead of rejecting.
 * @param skipDeleted `true` to reject with an error whose message is
 * `DELETED` when the message is marked as deleted.
 * @param logger Receives with `debug` why an attachment could not be found.
 * @returns `messages`: the errors which `ignoreErrors` suppressed;
 * `flags`: the message's flags, such as `read` or `flagged`; `plData`: the
 * property list at the end of the file, empty when it cannot be parsed.
 */
export async function processEmlx(
  emlxFile: string,
  resultStream: Writable,
  ignoreErrors = false,
  skipDeleted = false,
  logger?: Logger
): Promise<{ messages: string[]; flags: EmlxFlags[]; plData: PlistObject }> {
  const messages: string[] = [];
  // see here for a an example how to implement the Rewriter:
  // https://github.com/andris9/mailsplit/blob/master/examples/rewrite-html.js

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rewriter = new Rewriter((node: any) => node.headers.hasHeader(appleContentLengthHeader));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rewriter.on('node', (data: any) => {
    data.node.headers.remove(appleContentLengthHeader);
    data.decoder.on('data', () => {
      // no op (callback needs to be here though!)
    });
    data.decoder.on('end', () => {
      // console.log(`\n\n${emlxFile} ${JSON.stringify(data.node.parentNode.headers.lines, null, 2)}\n\n`);
      integrateAttachment(emlxFile, data, logger).catch(err => {
        // propagate error event
        if (ignoreErrors) {
          // just store in `messages`
          messages.push(err.message);
        } else {
          // emit (and then throw); as a `Transform`, because the types of
          // `@zone-eu/mailsplit` declare only the rewriter's own events
          (rewriter as Transform).emit('error', err);
        }
      });
    });
  });
  const emlxTransform = new SkipEmlxTransform(skipDeleted);
  await pipeline(fs.createReadStream(emlxFile), emlxTransform, new Splitter(), rewriter, new Joiner(), resultStream);
  return { messages: messages, flags: emlxTransform.flags, plData: emlxTransform.plData };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function integrateAttachment(emlxFile: string, data: any, logger: Logger | undefined): Promise<void> {
  const attachmentDirectoryPath = path.join(
    path.dirname(emlxFile),
    '..',
    'Attachments',
    stripExtension(path.basename(emlxFile)),
    data.node.partNr.join('.') // e.g. array [1, 1, 2]
  );
  // first try to get the name as explicitly specified in the email text
  // (this seems like the most reliable way), but if that does not work,
  // check the `Attachments` directory structure. See:
  // https://github.com/qqilihq/partial-emlx-converter/issues/3
  const fileNames = [data.node.filename, await getFilenameFromFileSystem(attachmentDirectoryPath, logger)].filter(
    (f): f is string => !!f
  );
  let processedAttachment = false;
  for (const fileName of fileNames) {
    const filePath = path.join(attachmentDirectoryPath, fileName);
    try {
      await new Promise<void>((resolve, reject) => {
        const stream = fs.createReadStream(filePath);
        stream.on('error', (error: Error) => reject(error));
        stream.on('close', () => resolve());
        stream.pipe(data.encoder);
      });
      processedAttachment = true;
      break;
    } catch {
      // ignore here, keep trying
    }
  }
  if (!processedAttachment) {
    data.encoder.end();
    let message = 'Could not get attachment file';
    if (fileNames.length > 0) {
      message += ` (tried ${fileNames.join(', ')})`;
    }
    throw new Error(message);
  }
}

/**
 * In case we cannot extract the attachment filename from the
 * email, we detrmine it by looking into the file system. We
 * expect, that the corresponding attachment directory
 * (e.g. `1.2`) contains exactly *one* file (ignoring `.DS_Store`).
 *
 * This is necessary, because Mail.app uses a language-specific
 * default name for attachments without explicitly given
 * file name (e.g. 'Mail-Anhang.jpeg' on a German system).
 *
 * @param pathToDirectory Path to the attachment directory (e.g. `.../1.2`)
 * @returns The filname, or `null` in case it could not be determined.
 */
async function getFilenameFromFileSystem(pathToDirectory: string, logger: Logger | undefined): Promise<string | null> {
  try {
    // ignore `.DS_Store`
    const files = (await fs.promises.readdir(pathToDirectory)).filter(file => !file.startsWith('.DS_Store'));
    if (files.length !== 1) {
      const filenames = files.length > 0 ? `(${files.join(', ')})` : '';
      logger?.debug?.(
        `Couldn’t determine attachment; expected '${pathToDirectory}' ` +
          `to contain one file, but there were: ${files.length} ${filenames}`
      );
      return null;
    } else {
      return files[0] ?? null;
    }
  } catch {
    logger?.debug?.(`Couldn’t read attachments in '${pathToDirectory}'`);
    return null;
  }
}

function stripExtension(fileName: string): string {
  return fileName.replace(/\..*/, '');
}

// frozen, because `as const` makes it read-only for TypeScript only, and
// the converter reads this very array to decode the flags
export const EmlxFlagNames = Object.freeze([
  'read', // 0
  'deleted',
  'answered',
  'encrypted',
  'flagged',
  'recent',
  'draft',
  'initial',
  'forwarded',
  'redirected', // 9
  'signed', // 23
  'junk',
  'notJunk'
] as const);

export type EmlxFlags = (typeof EmlxFlagNames)[number];

// emlx file contain the length of the 'payload' in the first line;
// this allows to strip away the plist epilogue at the end of the
// files easily
export class SkipEmlxTransform extends Transform {
  private bytesToRead: number | undefined = undefined;
  private bytesRead = 0;
  private skipDeleted: boolean;
  private plistChunks: Buffer[] = [];
  public readonly flags: EmlxFlags[] = [];
  public plData: PlistObject = {};

  constructor(skipDeleted = false) {
    super();
    this.skipDeleted = skipDeleted;
  }

  override _transform(chunk: Buffer, _encoding: string, callback: TransformCallback): void {
    let offset: number;
    let length: number;
    if (!this.bytesToRead) {
      const payloadLengthMatch = /^(\d+)\s+/.exec(chunk.toString('utf8'));
      if (!payloadLengthMatch?.[1]) {
        // XXX first chunk could theoretically be smaller,
        // then we’d need to buffer the chunks until the
        // first linebreak -- seems unlikely though.
        return callback(new Error('Invalid structure; content did not start with payload length'));
      }
      this.bytesToRead = parseInt(payloadLengthMatch[1], 10);
      offset = payloadLengthMatch[0].length;
      length = Math.min(this.bytesToRead + offset, chunk.length);
    } else {
      offset = 0;
      length = Math.min(this.bytesToRead - this.bytesRead, chunk.length);
    }
    let slicedChunk = chunk.subarray(offset, length);
    this.bytesRead += slicedChunk.length;
    if (this.bytesRead === this.bytesToRead) {
      // fix for #5 -- an end boundary string which is only terminated
      // with a single '-' is corrected to double '--' here
      const temp = slicedChunk.toString('utf8');
      if (temp.endsWith('-') && !temp.endsWith('--')) {
        const nextChars = chunk.subarray(length, length + 5).toString('utf8');
        if (nextChars === '<?xml') {
          slicedChunk = Buffer.concat([slicedChunk, Buffer.from('-')]);
        }
      }
      this.plistChunks.push(chunk.subarray(length, chunk.length));
    }
    callback(undefined, slicedChunk);
  }

  override _flush(callback: TransformCallback): void {
    // we parse & process the trailing plist data from the emlx file
    const plistDict = Buffer.concat(this.plistChunks).toString('utf8');
    try {
      this.plData = parsePlist(plistDict) as PlistObject;

      // the flags are documented here: https://docs.fileformat.com/email/emlx/
      const flagsVal = this.plData['flags'] as number;
      let flagBit = 0;
      for (const flagName of EmlxFlagNames) {
        const mask = 1 << flagBit;
        if (flagsVal & mask) {
          this.flags.push(flagName);
        }
        if (flagBit == 9) {
          // flags jump from bit 9 to bit 23 (10-15: attachment count; 16-22: prio)
          flagBit = 23;
        } else {
          flagBit++;
        }
      }
    } catch {
      // ignore plist parsing errors
    }

    // skip deleted messages
    if (this.skipDeleted && this.flags.includes('deleted')) {
      callback(new DeletedMessageError('DELETED'));
    } else {
      callback();
    }
  }
}
