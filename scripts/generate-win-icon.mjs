import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const source = 'build/icon.icns';
const png = join(tmpdir(), `kokincrypto-icon-${process.pid}.png`);
const output = 'build/icon.ico';

if (!existsSync(source)) {
  throw new Error(`Missing source icon: ${source}`);
}

mkdirSync('build', { recursive: true });
execFileSync('sips', ['-z', '256', '256', '-s', 'format', 'png', source, '--out', png], {
  stdio: 'ignore',
});

const data = readFileSync(png);
rmSync(png, { force: true });

// ICO container with one PNG image. Windows and Electron accept PNG-compressed ICO entries.
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(1, 4);

const directory = Buffer.alloc(16);
directory.writeUInt8(0, 0); // 0 means 256px or larger in ICO directory entries.
directory.writeUInt8(0, 1);
directory.writeUInt8(0, 2);
directory.writeUInt8(0, 3);
directory.writeUInt16LE(1, 4);
directory.writeUInt16LE(32, 6);
directory.writeUInt32LE(data.length, 8);
directory.writeUInt32LE(header.length + directory.length, 12);

writeFileSync(output, Buffer.concat([header, directory, data]));
console.log(`Wrote ${output}`);
