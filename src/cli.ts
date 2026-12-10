#!/usr/bin/env node
import { Command, InvalidArgumentError, Option } from 'commander';
import util from 'node:util';
import ProgressBar from 'progress';
import { imapImport, processEmlxs, type Logger, type ProgressReporter } from './converter.ts';

function processCli(): void {
  const program = new Command();
  program.name('partial-emlx-converter').description('Read .emlx files and convert them to .eml files');

  program
    .command('convert', { isDefault: true })
    .description('convert .emlx-files from input folder to .eml files in output folder')
    .option('--ignoreErrors', "Don't abort the conversion on error (see the log output for details in this case)")
    .option('--skipDeleted', 'Skip messages marked as deleted')
    .argument('<input_directory>', 'input folder to read .emlx-files from')
    .argument('<output_directory>', 'output folder for .eml-files')
    .action((inputDir: string, outputDir: string, options: { ignoreErrors?: boolean; skipDeleted?: boolean }) => {
      const { progressReporter, logger, terminate } = createProgress();
      processEmlxs({ inputDir, outputDir, ...options, progressReporter, logger }).catch(error => {
        terminate();
        fail(error);
      });
    });

  program
    .command('imapImport')
    .description('Import mails from emlx to IMAP server')
    .option('-p,--port <port_number>', 'IMAP port', parsePort, 993)
    .requiredOption('-u,--user <username>', 'User for IMAP authentication')
    .addOption(
      new Option('--pass <password>', 'Password for IMAP authentication').makeOptionMandatory(true).env('IMAP_PASS')
    )
    .requiredOption('-h,--host <hostname>', 'IMAP server hostname')
    .requiredOption('-m,--mailbox <mailbox>', 'IMAP mailbox to import mails into', 'import')
    .addOption(
      new Option('--tls <mode>', 'Use `no` to disable TLS').choices(['yes', 'no']).default('yes', 'tls enabled')
    )
    .option('--skipDeleted', 'Skip messages marked as deleted')
    .option('--ignoreErrors', "Don't abort conversion on error (see the log output for details in this case)")
    .argument('<input_directory>', 'input folder to read .emlx-files from')
    .action((input: string, options) => {
      const { progressReporter, logger, terminate } = createProgress();
      imapImport(input, { ...options, progressReporter, logger }).catch(error => {
        terminate();
        fail(error);
      });
    });

  program.parse(process.argv);
}

/**
 * A progress bar on stderr, created when the conversion starts, and a logger
 * which writes the messages above it. When stderr is not a terminal
 * (redirected to a file or a pipe), `progress` draws nothing, but its
 * `interrupt` would still call the terminal-only `clearLine` and throw, so
 * messages are written as plain lines there instead.
 */
const debug = util.debuglog('converter');

function createProgress(): { progressReporter: ProgressReporter; logger: Logger; terminate: () => void } {
  const stream = process.stderr;
  let bar: ProgressBar | undefined;
  function write(message: string) {
    if (bar && stream.isTTY) {
      bar.interrupt(message);
    } else {
      stream.write(`${message}\n`);
    }
  }
  return {
    progressReporter: {
      onStart(total) {
        bar = new ProgressBar('Converting [:bar] :percent :etas :file', { total, width: 40, stream });
      },
      onProgress(_current, _total, fileName) {
        bar?.tick({ file: fileName });
      }
    },
    // the diagnostics only with NODE_DEBUG=converter; '%s', so that a `%` in
    // a path is written as it is
    logger: { info: write, warn: write, error: write, debug: message => debug('%s', message) },
    terminate() {
      bar?.terminate();
    }
  };
}

/**
 * Not `parseInt` itself: commander passes the previous value as a second
 * argument, which `parseInt` takes as the radix, and returns `NaN`.
 */
function parsePort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new InvalidArgumentError('Not a port number.');
  }
  return port;
}

function fail(err: unknown): void {
  console.error(err);
  // not `process.exit(1)`, which can cut off the error output above
  // when stderr is a pipe
  process.exitCode = 1;
}

processCli();
