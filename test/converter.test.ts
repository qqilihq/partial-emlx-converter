import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import path from 'node:path';
import { EmlxFlagNames, processEmlx, processEmlxs, SkipEmlxTransform, testImapConnection } from '../src/converter.ts';
import fs from 'node:fs';
import os from 'node:os';
import { Readable, Writable } from 'node:stream';
import { spawnSync } from 'node:child_process';

/** enable to write results to home dir. */
const debug = false;

describe('converter', () => {
  describe('.partial.emlx (contains external attachments)', () => {
    let result: string;
    let expectedResult: string;

    beforeAll(async () => {
      const stream = new BufferWritable();
      await processEmlx(path.join(import.meta.dirname, '__testdata/input/Messages/114892.partial.emlx'), stream);
      const buffer = stream.toBuffer();
      result = buffer.toString('utf8');
      expectedResult = fs.readFileSync(
        path.join(import.meta.dirname, '__testdata/expected_results/114892.eml'),
        'utf-8'
      );
      writeForDebugging(buffer, '114892.eml');
    });

    it('encodes quoted-printable in text.txt attachment', () => {
      // 'glücklichen' gets encoded to the following value
      expect(result).toContain('gl=C3=BCcklichen');
    });

    it('encodes base64 in image001.png attachment', () => {
      expect(result).toContain('iVBORw0KGgoAAAANSUhE');
    });

    it('encodes 7bit in short.txt attachment', () => {
      expect(result).toContain('Short text.');
    });

    it('result has 2169 lines', () => {
      // three lines less in generated eml, b/c of different quoted-printable encoding
      expect(result.split('\n').length).toEqual(2169);
    });

    it('headers are equal', () => {
      const resultHeader = extractHeader(result);
      const expectedHeader = extractHeader(expectedResult);
      expect(resultHeader).toEqual(expectedHeader);
    });

    it('boundaries are at expected lines', () => {
      const tempLines = result.split(/\r?\n/);
      expect(tempLines[19]).toEqual('--Apple-Mail=_F073CB14-2AA7-40E0-88F6-8C1A8748438B');
      expect(tempLines[92]).toEqual('--Apple-Mail=_F073CB14-2AA7-40E0-88F6-8C1A8748438B');
      expect(tempLines[112]).toEqual('--Apple-Mail=_199BBC0B-37DE-426E-862E-2207565E5886');
      expect(tempLines[157]).toEqual('--Apple-Mail=_199BBC0B-37DE-426E-862E-2207565E5886');
      expect(tempLines[633]).toEqual('--Apple-Mail=_199BBC0B-37DE-426E-862E-2207565E5886');
      expect(tempLines[698]).toEqual('--Apple-Mail=_199BBC0B-37DE-426E-862E-2207565E5886');
      // from here, offset -1 compared to original because
      // of different quoted-printable encoding
      expect(tempLines[737]).toEqual('--Apple-Mail=_199BBC0B-37DE-426E-862E-2207565E5886');
      expect(tempLines[814]).toEqual('--Apple-Mail=_199BBC0B-37DE-426E-862E-2207565E5886');
      expect(tempLines[2139]).toEqual('--Apple-Mail=_199BBC0B-37DE-426E-862E-2207565E5886');
      expect(tempLines[2165]).toEqual('--Apple-Mail=_199BBC0B-37DE-426E-862E-2207565E5886--');
      expect(tempLines[2167]).toEqual('--Apple-Mail=_F073CB14-2AA7-40E0-88F6-8C1A8748438B--');
    });
  });

  describe('.emlx', () => {
    let result: string;
    let expectedResult: string;

    beforeAll(async () => {
      const stream = new BufferWritable();
      await processEmlx(path.join(import.meta.dirname, '__testdata/input/Messages/114862.emlx'), stream);
      const buffer = stream.toBuffer();
      result = buffer.toString('utf8');
      expectedResult = fs.readFileSync(
        path.join(import.meta.dirname, '__testdata/expected_results/114862.eml'),
        'utf-8'
      );
      writeForDebugging(buffer, '114862.eml');
    });

    it('result has 61 lines', () => {
      expect(result.split('\n').length).toEqual(61);
    });

    it('exactly equals the expected result', () => {
      expect(result).toEqual(expectedResult);
    });
  });

  describe('issue 1', () => {
    // https://github.com/qqilihq/partial-emlx-converter/issues/1
    let result: string;
    beforeAll(async () => {
      const stream = new BufferWritable();
      await processEmlx(path.join(import.meta.dirname, '__testdata/input/Messages/465622.partial.emlx'), stream);
      const buffer = stream.toBuffer();
      result = buffer.toString('utf8');
      writeForDebugging(buffer, '465622.emlx');
    });

    it('result has more than 2000 lines', () => {
      expect(result.split('\n').length).toBeGreaterThan(2000);
    });
  });

  describe('.partial.emlx with missing attachment file -- #3', () => {
    // https://github.com/qqilihq/partial-emlx-converter/issues/3
    it('fails per default', async () => {
      await expect(
        processEmlx(
          path.join(import.meta.dirname, '__testdata/input/Messages/114893.partial.emlx'),
          new BufferWritable(),
          false
        )
      ).rejects.toThrow('Could not get attachment file');
    });

    it('does not fail when flag is set', async () => {
      const stream = new BufferWritable();
      const { messages } = await processEmlx(
        path.join(import.meta.dirname, '__testdata/input/Messages/114893.partial.emlx'),
        stream,
        true
      );
      expect(messages).toHaveLength(4);
      expect(messages).toContain('Could not get attachment file (tried short.txt)');
      expect(messages).toContain('Could not get attachment file (tried original.doc)');
      expect(messages).toContain('Could not get attachment file (tried text.txt)');
      expect(messages).toContain('Could not get attachment file (tried image001.png)');
      const buffer = stream.toBuffer();
      writeForDebugging(buffer, '114863.eml');
    });
  });

  describe('.partial.emlx with attachments without given filename -- #3', () => {
    let result: string;

    beforeAll(async () => {
      const stream = new BufferWritable();
      await processEmlx(path.join(import.meta.dirname, '__testdata/input/Messages/114894.partial.emlx'), stream);
      const buffer = stream.toBuffer();
      result = buffer.toString('utf8');
      writeForDebugging(buffer, '114894.eml');
    });

    it('encodes base64 in image001.png attachment', () => {
      expect(result).toContain('iVBORw0KGgoAAAANSUhE');
    });
  });

  describe('.partial.emlx with missing line break after boundary string -- #5', () => {
    // actually, this fix is about correcting an invalid end boundary string;
    // according to the specification, it should be: close-delimiter := delimiter "--",
    // however, the test data used only a single hyphen, which caused parsing errors
    // https://github.com/qqilihq/partial-emlx-converter/issues/5

    let result: string;

    beforeAll(async () => {
      const stream = new BufferWritable();
      await processEmlx(path.join(import.meta.dirname, '__testdata/input/Messages/114895.partial.emlx'), stream, true);
      const buffer = stream.toBuffer();
      result = buffer.toString('utf8');
      writeForDebugging(buffer, '114895.eml');
    });

    it('fixes end boundary string with one hyphen to two hyphens', () => {
      expect(result).toMatch(/.*--Apple-Mail=_F073CB14-2AA7-40E0-88F6-8C1A8748438B--\s*$/);
    });
  });

  describe('.partial.emlx with filename without extension', () => {
    let result: string;

    beforeAll(async () => {
      const stream = new BufferWritable();
      await processEmlx(path.join(import.meta.dirname, '__testdata/input/Messages/229417.partial.emlx'), stream);
      const buffer = stream.toBuffer();
      result = buffer.toString('utf8');
      writeForDebugging(buffer, '229417.eml');
    });

    it('contains encoded attachment', () => {
      expect(result).toContain('iVBORw0KGgoAAAANSUhE');
    });
  });

  describe('different boundary strings -- #10', () => {
    // https://github.com/qqilihq/partial-emlx-converter/issues/10
    it('does not fail', async () => {
      // used to throw error before,
      // but since switching to `mailsplit`,
      // this is handled gracefully
      const stream = new BufferWritable();
      await processEmlx(path.join(import.meta.dirname, '__testdata/input/Messages/11507.emlx'), stream, false);
      const buffer = stream.toBuffer();
      const result = buffer.toString('utf8');
      writeForDebugging(buffer, '11507.eml');
      expect(result).toMatch(/^X-Antivirus: avg.*/);
      expect(result).toMatch(/------=_NextPart_7ae48436ccb4c946256817a6c56cb01c--\n\n$/);
      expect(result.length).toEqual(3685);
    });
  });

  describe('SkipEmlxTransform', () => {
    // https://stackoverflow.com/questions/19906488/convert-stream-into-buffer
    it('small file', async () => {
      const fileStream = fs.createReadStream(path.join(import.meta.dirname, '__testdata/skip-emlx/test-small.txt'));
      const resultStream = fileStream.pipe(new SkipEmlxTransform());
      const buffer = await streamToBuffer(resultStream);
      expect(buffer.toString('utf8')).toEqual('la\nle\nli');
    });

    it('large file', async () => {
      const readStream = fs.createReadStream(path.join(import.meta.dirname, '__testdata/skip-emlx/test-large.txt'));
      const resultStream = readStream.pipe(new SkipEmlxTransform());
      const buffer = await streamToBuffer(resultStream);
      const result = buffer.toString('utf8');
      expect(result).toMatch(/^ab.*/);
      expect(result).toMatch(/.*bc$/);
      expect(result.length).toEqual(537723);
    });
  });

  it('throws error on invalid structure', async () => {
    await expect(
      processEmlx(path.join(import.meta.dirname, '__testdata/skip-emlx/invalid.emlx'), new BufferWritable())
    ).rejects.toThrow('Invalid structure; content did not start with payload length');
  });

  // the test data is encrypted, see `__testdata/encrypted/readme.md`;
  // without decrypting it (e.g. on CI or for others), these tests are skipped
  const latin1TestFile = path.join(import.meta.dirname, '__testdata/encrypted/258310/Messages/258310.partial.emlx');

  describe.skipIf(!fs.existsSync(latin1TestFile))('message with Latin 1 encoding -- #17', () => {
    // https://github.com/qqilihq/partial-emlx-converter/issues/17
    let result: string;
    let expectedResult: string;

    beforeAll(async () => {
      const stream = new BufferWritable();
      await processEmlx(latin1TestFile, stream);
      const buffer = stream.toBuffer();
      // nb: deliberately use 'binary' and not 'utf8' here
      // https://stackoverflow.com/a/40775633/388827
      result = buffer.toString('binary');
      writeForDebugging(buffer, '258310.eml');
      expectedResult = fs.readFileSync(
        path.join(import.meta.dirname, '__testdata/encrypted/258310/expected_results/258310.eml'),
        'binary'
      );
    });

    it('properly preserves accented characters', () => {
      expect(result).toContain('-------- Message transféré --------');
      expect(result).toContain('Délégation');
    });

    it('exactly equals the expected result', () => {
      expect(result).toEqual(expectedResult);
    });
  });

  it('cannot change EmlxFlagNames, which the flags are decoded with', () => {
    expect(Object.isFrozen(EmlxFlagNames)).toBe(true);
  });

  it('parses additional flags', async () => {
    const result = await processEmlx(
      path.join(import.meta.dirname, '__testdata/input/Messages/114892.partial.emlx'),
      new BufferWritable()
    );

    expect(result.flags).toHaveLength(3);
    expect(result.flags).toContain('read');
    expect(result.flags).toContain('initial');
    expect(result.flags).toContain('notJunk');

    expect(result.plData).toEqual({
      color: '000000',
      'date-last-viewed': 1517000482,
      'date-received': 1517000478,
      flags: 8623689857,
      'remote-id': '50758'
    });
  });

  describe('processEmlxs with a progress reporter and a logger', () => {
    const inputDir = path.join(import.meta.dirname, '__testdata/input');
    let outputDir: string;

    beforeEach(() => {
      outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'partial-emlx-converter-'));
    });

    afterEach(() => {
      fs.rmSync(outputDir, { recursive: true, force: true });
    });

    it('reports the start, each file in order, and the end', async () => {
      const calls: string[] = [];
      await processEmlxs({
        inputDir,
        outputDir,
        ignoreErrors: true,
        progressReporter: {
          onStart: total => calls.push(`start ${total}`),
          onProgress: (current, total, fileName) => calls.push(`${current}/${total} ${fileName}`),
          onComplete: () => calls.push('complete')
        }
      });
      expect(calls).toEqual([
        'start 10',
        '1/10 Messages/114862.emlx',
        '2/10 Messages/114892.partial.emlx',
        '3/10 Messages/114893.partial.emlx',
        '4/10 Messages/114894.partial.emlx',
        '5/10 Messages/114895.partial.emlx',
        '6/10 Messages/11507.emlx',
        '7/10 Messages/136153.partial.emlx',
        '8/10 Messages/207046.partial.emlx',
        '9/10 Messages/229417.partial.emlx',
        '10/10 Messages/465622.partial.emlx',
        'complete'
      ]);
    });

    it('stops before the next file when cancelled', async () => {
      let started = 0;
      const info: string[] = [];
      await processEmlxs({
        inputDir,
        outputDir,
        progressReporter: {
          onProgress: () => started++,
          isCancelled: () => started >= 1
        },
        logger: { info: message => info.push(message) }
      });
      expect(started).toBe(1);
      expect(fs.readdirSync(outputDir)).toEqual(['114862.eml']);
      expect(info).toEqual(['Conversion cancelled by user']);
    });

    it('logs each skipped attachment once, as a warning', async () => {
      const warn: string[] = [];
      const error: string[] = [];
      await processEmlxs({
        inputDir,
        outputDir,
        ignoreErrors: true,
        logger: { warn: message => warn.push(message), error: message => error.push(message) }
      });
      expect(warn.filter(message => message.startsWith('Messages/114893.partial.emlx: '))).toEqual([
        'Messages/114893.partial.emlx: Could not get attachment file (tried short.txt)',
        'Messages/114893.partial.emlx: Could not get attachment file (tried original.doc)',
        'Messages/114893.partial.emlx: Could not get attachment file (tried text.txt)',
        'Messages/114893.partial.emlx: Could not get attachment file (tried image001.png)'
      ]);
      expect(error).toEqual([]);
    });

    it('logs the file which failed as an error', async () => {
      const error: string[] = [];
      await expect(
        processEmlxs({ inputDir, outputDir, logger: { error: message => error.push(message) } })
      ).rejects.toThrow('Could not get attachment file');
      expect(error).toEqual([
        "Encountered error when processing Messages/114893.partial.emlx -- run with '--ignoreErrors' argument to avoid aborting the conversion."
      ]);
    });

    it('tells the logger with debug why an attachment could not be found', async () => {
      const debug: string[] = [];
      await processEmlxs({
        inputDir,
        outputDir,
        ignoreErrors: true,
        logger: { debug: message => debug.push(message) }
      });
      expect(debug).toContain(`Couldn’t read attachments in '${path.join(inputDir, 'Attachments/114893/2.2')}'`);
      expect(debug).toHaveLength(8);
    });

    it('still takes its arguments one by one', async () => {
      const warn: string[] = [];
      await processEmlxs(inputDir, outputDir, true, false, undefined, { warn: message => warn.push(message) });
      expect(fs.readdirSync(outputDir)).toHaveLength(10);
      expect(warn).toContain('Messages/114893.partial.emlx: Could not get attachment file (tried short.txt)');
    });
  });

  describe('processEmlxs finding the files', () => {
    let inputDir: string;
    let outputDir: string;

    beforeEach(() => {
      inputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'partial-emlx-converter-'));
      outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'partial-emlx-converter-'));
      const message = path.join(import.meta.dirname, '__testdata/input/Messages/114862.emlx');
      fs.mkdirSync(path.join(inputDir, 'Messages'));
      fs.mkdirSync(path.join(inputDir, '.hidden'));
      fs.copyFileSync(message, path.join(inputDir, 'Messages/1.emlx'));
      fs.copyFileSync(message, path.join(inputDir, 'Messages/.2.emlx'));
      fs.copyFileSync(message, path.join(inputDir, '.hidden/3.emlx'));
      // a loop, which must not be followed
      fs.symlinkSync('..', path.join(inputDir, 'Messages/loop'));
    });

    afterEach(() => {
      fs.rmSync(inputDir, { recursive: true, force: true });
      fs.rmSync(outputDir, { recursive: true, force: true });
    });

    it('skips names starting with a dot, and does not follow links to directories', async () => {
      await processEmlxs(inputDir, outputDir);
      expect(fs.readdirSync(outputDir)).toEqual(['1.eml']);
    });
  });

  describe('testImapConnection without a server', () => {
    const options = { host: '127.0.0.1', port: 993, user: 'user', pass: 'pass', mailbox: 'INBOX', tls: false };

    it('says when the connection is refused', async () => {
      // nothing listens on port 9 (discard)
      await expect(testImapConnection({ ...options, port: 9 })).rejects.toThrow(
        'Connection refused to 127.0.0.1:9. Please check the server address and port number.'
      );
    });

    it('says when the host name does not resolve', async () => {
      // .invalid never resolves (RFC 6761)
      await expect(testImapConnection({ ...options, host: 'imap.invalid' })).rejects.toThrow(
        'Cannot resolve hostname "imap.invalid". Please check the IMAP server address.'
      );
    });
  });

  describe('CLI exit code', () => {
    let outputDir: string;

    beforeEach(() => {
      outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'partial-emlx-converter-'));
    });

    afterEach(() => {
      fs.rmSync(outputDir, { recursive: true, force: true });
    });

    function runCli(...args: string[]) {
      return runCliWithEnv({}, ...args);
    }

    function runCliWithEnv(env: Record<string, string>, ...args: string[]) {
      // not inherited, so that the output does not depend on how the tests were started
      const inherited = { ...process.env };
      delete inherited['NODE_DEBUG'];
      return spawnSync(process.execPath, [path.join(import.meta.dirname, '../src/cli.ts'), ...args], {
        encoding: 'utf8',
        env: { ...inherited, ...env }
      });
    }

    it('is 1 when the conversion fails', () => {
      // contains files with missing attachments, which fail without `--ignoreErrors`
      const result = runCli('convert', path.join(import.meta.dirname, '__testdata/input'), outputDir);
      expect(result.stderr).toContain('Could not get attachment file');
      expect(result.status).toBe(1);
    });

    it('is 0 when the conversion succeeds', () => {
      const result = runCli('convert', '--ignoreErrors', path.join(import.meta.dirname, '__testdata/input'), outputDir);
      expect(result.status).toBe(0);
    });

    it('writes why an attachment could not be found with NODE_DEBUG=converter, and only then', () => {
      const input = path.join(import.meta.dirname, '__testdata/input');
      const message = `: Couldn’t read attachments in '${path.join(input, 'Attachments/114893/2.2')}'`;
      const withDebug = runCliWithEnv({ NODE_DEBUG: 'converter' }, 'convert', '--ignoreErrors', input, outputDir);
      expect(
        withDebug.stderr.split('\n').filter(line => /^CONVERTER \d+: /.test(line) && line.endsWith(message))
      ).toHaveLength(1);
      expect(runCli('convert', '--ignoreErrors', input, outputDir).stderr).not.toContain(message);
    });

    it('writes the messages once each, as plain lines when stderr is not a terminal', () => {
      // stderr is a pipe here, which has no `clearLine` for the progress bar
      const result = runCli('convert', '--ignoreErrors', path.join(import.meta.dirname, '__testdata/input'), outputDir);
      const message = 'Messages/114893.partial.emlx: Could not get attachment file (tried short.txt)\n';
      expect(result.stderr.split(message)).toHaveLength(2);
    });

    it('is 1 when the input directory does not exist', () => {
      const result = runCli('convert', path.join(import.meta.dirname, '__testdata/does-not-exist'), outputDir);
      expect(result.stderr).toContain('Input directory not found');
      expect(result.status).toBe(1);
    });

    it('is 1 when the input is a file', () => {
      const result = runCli('convert', import.meta.filename, outputDir);
      expect(result.stderr).toContain('Input directory not found');
      expect(result.status).toBe(1);
    });

    it('is 1 for the IMAP import when the input directory does not exist, before connecting', () => {
      // nothing listens on port 9 (discard), so connecting would fail with a different error
      const result = runCli(
        'imapImport',
        ...['--user', 'user', '--pass', 'pass', '--host', '127.0.0.1', '--port', '9', '--tls', 'no'],
        path.join(import.meta.dirname, '__testdata/does-not-exist')
      );
      expect(result.stderr).toContain('Input directory not found');
      expect(result.status).toBe(1);
    });

    it('connects the IMAP import to the given port', () => {
      // nothing listens on port 9 (discard), so the connection is refused
      const result = runCli(
        'imapImport',
        ...['--user', 'user', '--pass', 'pass', '--host', '127.0.0.1', '--port', '9', '--tls', 'no'],
        path.join(import.meta.dirname, '__testdata/input')
      );
      expect(result.stderr).toContain('ECONNREFUSED 127.0.0.1:9\n');
      expect(result.status).toBe(1);
    });

    it('is 1 for the IMAP import when the port is not a number', () => {
      const result = runCli(
        'imapImport',
        ...['--user', 'user', '--pass', 'pass', '--host', '127.0.0.1', '--port', 'imap'],
        path.join(import.meta.dirname, '__testdata/input')
      );
      expect(result.stderr).toContain('Not a port number.');
      expect(result.status).toBe(1);
    });
  });
});

/**
 * The header lines, without their line endings: the converter keeps the LF
 * of the `.emlx` file, while the expected results were saved with CRLF.
 */
function extractHeader(input: string): string[] {
  return input.substring(0, input.search(/\r?\n\r?\n/)).split(/\r?\n/);
}

function writeForDebugging(result: Buffer, filename: string): void {
  if (debug) {
    fs.writeFileSync(path.join(os.homedir(), filename), result);
  }
}

/**
 * Collects what is written to it, without limit: the tests read the result
 * only after the conversion has finished.
 */
class BufferWritable extends Writable {
  private readonly chunks: Buffer[] = [];

  override _write(chunk: Buffer, _encoding: string, callback: (error?: Error | null) => void): void {
    this.chunks.push(chunk);
    callback();
  }

  toBuffer(): Buffer {
    return Buffer.concat(this.chunks);
  }
}

async function streamToBuffer(readable: Readable): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const buffers: Buffer[] = [];
    readable.on('error', error => reject(error));
    readable.on('data', (b: Buffer) => buffers.push(b));
    readable.on('end', () => resolve(Buffer.concat(buffers)));
  });
}
