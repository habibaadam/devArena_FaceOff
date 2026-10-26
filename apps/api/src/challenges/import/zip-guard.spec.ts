import { BadRequestException } from '@nestjs/common';
import { deflateRawSync } from 'node:zlib';
import { declaredZipSize, extractText, MAX_UNCOMPRESSED_BYTES } from './document-text';

/// Builds a real zip, not a fixture.
///
/// The bomb has to be genuine for this to mean anything: the whole bug was that
/// the compressed length says nothing about the expanded one, so a test using a
/// hand-written buffer with an invented size field would prove nothing about
/// the archives mammoth is actually handed.
function makeZip(entries: { name: string; content: Buffer }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const deflated = deflateRawSync(entry.content);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt32LE(0, 14); // crc, unchecked by the guard
    local.writeUInt32LE(deflated.length, 18);
    local.writeUInt32LE(entry.content.length, 22);
    local.writeUInt16LE(name.length, 26);

    const localBlock = Buffer.concat([local, name, deflated]);
    locals.push(localBlock);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(deflated.length, 20);
    central.writeUInt32LE(entry.content.length, 24); // the declared size
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, name]));

    offset += localBlock.length;
  }

  const centralBlock = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBlock.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...locals, centralBlock, eocd]);
}

describe('declaredZipSize', () => {
  it('reads the uncompressed total from the central directory', () => {
    const zip = makeZip([
      { name: 'a.xml', content: Buffer.alloc(1000, 0x41) },
      { name: 'b.xml', content: Buffer.alloc(2000, 0x42) },
    ]);

    expect(declaredZipSize(zip)).toEqual({ bytes: 3000, entries: 2 });
  });

  it('refuses anything that is not a readable archive', () => {
    expect(declaredZipSize(Buffer.from('not a zip at all'))).toBeNull();
  });
});

describe('extractText — decompression bomb', () => {
  // The finding, reproduced: a file small enough to pass every byte-length
  // check whose contents expand far past what the importer should ever hold.
  it('refuses a small file that expands past the cap, without inflating it', async () => {
    const bomb = makeZip([
      { name: 'word/document.xml', content: Buffer.alloc(MAX_UNCOMPRESSED_BYTES * 4, 0x41) },
    ]);

    // The thing that made this dangerous: it sails under the upload limit.
    expect(bomb.length).toBeLessThan(1024 * 1024);

    await expect(extractText(bomb)).rejects.toBeInstanceOf(BadRequestException);
    await expect(extractText(bomb)).rejects.toThrow(/expands to more than/i);
  });

  it('lets an ordinary document through the guard', async () => {
    const ordinary = makeZip([
      { name: 'word/document.xml', content: Buffer.from('<w:p>A question</w:p>') },
    ]);

    // mammoth rejects it later for not being a real docx, which is the point:
    // the size guard is not what stopped it.
    await expect(extractText(ordinary)).rejects.not.toThrow(/expands to more than/i);
  });
});
