import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { Writable } from 'node:stream';
import { ImapFlow, type FetchMessageObject } from 'imapflow';
import { processEmlx, testImapConnection } from '../src/converter.ts';

// an IMAP server which accepts any user and password, such as GreenMail
// (see readme.md); without one, these tests are skipped
const host = process.env['IMAP_TEST_HOST'];
const port = Number(process.env['IMAP_TEST_PORT'] ?? 3143);

// the import stops at a message without `date-received`, which these lack
const withoutDateReceived = ['136153.partial.emlx', '207046.partial.emlx', '229417.partial.emlx'];

describe.skipIf(!host)('imapImport against an IMAP server', () => {
  // GreenMail creates a user at the first login, so the mailbox starts empty
  const user = `partial-emlx-converter-${Date.now()}`;
  let inputDir: string;
  let files: string[];
  let messages: FetchMessageObject[];

  function connect() {
    // not upgraded to TLS, as GreenMail's certificate is self-signed
    return new ImapFlow({
      host: host!,
      port,
      secure: false,
      doSTARTTLS: false,
      auth: { user, pass: 'pass' },
      logger: false
    });
  }

  beforeAll(async () => {
    inputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'partial-emlx-converter-'));
    fs.cpSync(path.join(import.meta.dirname, '__testdata/input'), inputDir, { recursive: true });
    for (const file of withoutDateReceived) {
      fs.rmSync(path.join(inputDir, 'Messages', file));
    }
    files = fs.readdirSync(path.join(inputDir, 'Messages')).sort();

    const client = connect();
    await client.connect();
    await client.mailboxCreate('import');
    await client.logout();

    const result = spawnSync(
      process.execPath,
      [
        path.join(import.meta.dirname, '../src/cli.ts'),
        'imapImport',
        ...['--host', host!, '--port', String(port), '--tls', 'no', '--user', user, '--pass', 'pass'],
        ...['--mailbox', 'import', '--ignoreErrors', inputDir]
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          // imapflow upgrades to TLS when the server offers it, even with
          // `--tls no`, and GreenMail's certificate is self-signed
          NODE_TLS_REJECT_UNAUTHORIZED: '0',
          // a time zone other than UTC, where the date received was off
          TZ: 'America/Los_Angeles'
        }
      }
    );
    expect(result.stderr).not.toContain('Error');
    expect(result.status).toBe(0);

    const reader = connect();
    await reader.connect();
    const lock = await reader.getMailboxLock('import');
    try {
      messages = [];
      for await (const message of reader.fetch('1:*', { uid: true, flags: true, internalDate: true, source: true })) {
        messages.push(message);
      }
    } finally {
      lock.release();
      await reader.logout();
    }
  }, 60_000);

  afterAll(() => {
    fs.rmSync(inputDir, { recursive: true, force: true });
  });

  it('imports every message', () => {
    expect(messages).toHaveLength(files.length);
  });

  it('imports each message as converted', async () => {
    for (const file of files) {
      expect(await findMessage(file), file).toBeDefined();
    }
  });

  it('marks the messages read in Mail as seen, and only those', async () => {
    for (const file of files) {
      const { flags } = await convert(file);
      expect((await findMessage(file))?.flags?.has('\\Seen'), file).toBe(flags.includes('read'));
    }
  });

  it('dates the messages as received', async () => {
    for (const file of files) {
      const { plData } = await convert(file);
      expect((await findMessage(file))?.internalDate, file).toEqual(
        new Date((plData['date-received'] as number) * 1000)
      );
    }
  });

  /**
   * The message with the content of the converted file. Not by position, as
   * the files are not necessarily imported in the order of their names.
   */
  async function findMessage(file: string) {
    // IMAP has CRLF line endings, where the .emlx files often have LF
    const normalize = (source: Buffer) => source.toString('utf8').replaceAll('\r\n', '\n');
    const { source } = await convert(file);
    return messages.find(message => message.source && normalize(message.source) === normalize(source));
  }

  async function convert(file: string) {
    const chunks: Buffer[] = [];
    const collector = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        chunks.push(chunk);
        callback();
      }
    });
    const result = await processEmlx(path.join(inputDir, 'Messages', file), collector, true);
    return { ...result, source: Buffer.concat(chunks) };
  }
});

describe.skipIf(!host)('testImapConnection against an IMAP server', () => {
  const options = { host: host!, port, user: 'partial-emlx-converter', pass: 'pass', mailbox: 'INBOX', tls: false };

  it('says when the certificate is not trusted', async () => {
    // GreenMail offers STARTTLS, which imapflow takes even without TLS
    await expect(testImapConnection(options)).rejects.toThrow(
      `TLS/SSL error connecting to ${host}:${port}: self-signed certificate`
    );
  });

  it('says when the port does not expect TLS', async () => {
    await expect(testImapConnection({ ...options, tls: true })).rejects.toThrow(
      `TLS/SSL error connecting to ${host}:${port}: wrong version number.`
    );
  });

  describe('with the certificate accepted', () => {
    let saved: string | undefined;

    beforeAll(() => {
      saved = process.env['NODE_TLS_REJECT_UNAUTHORIZED'];
      process.env['NODE_TLS_REJECT_UNAUTHORIZED'] = '0';
    });

    afterAll(() => {
      if (saved === undefined) {
        delete process.env['NODE_TLS_REJECT_UNAUTHORIZED'];
      } else {
        process.env['NODE_TLS_REJECT_UNAUTHORIZED'] = saved;
      }
    });

    it('resolves when it can open the mailbox', async () => {
      await expect(testImapConnection(options)).resolves.toEqual({
        success: true,
        message: `Successfully connected to ${host} and accessed mailbox "INBOX".`
      });
    });

    it('says when the mailbox does not exist', async () => {
      await expect(testImapConnection({ ...options, mailbox: 'does-not-exist' })).rejects.toThrow(
        'Mailbox "does-not-exist" does not exist on the server. Please check the mailbox name.'
      );
    });
  });
});
