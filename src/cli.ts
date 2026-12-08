#!/usr/bin/env node
import { Command, InvalidArgumentError, Option } from 'commander';
import { imapImport, processEmlxs } from './converter.ts';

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
      processEmlxs(inputDir, outputDir, options.ignoreErrors, options.skipDeleted).catch(fail);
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
      imapImport(input, options).catch(fail);
    });

  program.parse(process.argv);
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
