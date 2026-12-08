/**
 * The names of the entries a zip file lists (#2075), read from its central
 * directory at the file's end: what tells GADM's GeoPackage zip from an error
 * page its host answered with a 200 before the first download's sha256 is
 * recorded for good (`wrongWith` in `catalog.ts`). Reads the first four bytes,
 * the last 64 KiB and the directory they point at, never the entries' data,
 * so a 1.4 GB zip costs a few small reads.
 */

import { open, type FileHandle } from 'node:fs/promises';

/** `PK\x03\x04`, the local header every zip starts with. */
const LOCAL_HEADER = 0x04034b50;
/** `PK\x05\x06`, the end of the central directory. */
const END_OF_DIRECTORY = 0x06054b50;
/** `PK\x06\x07` and `PK\x06\x06`: where an offset or a count overflows 32 bits, the zip64 record holds the real ones. */
const ZIP64_LOCATOR = 0x07064b50;
const ZIP64_END = 0x06064b50;
/** `PK\x01\x02`, one entry of the central directory. */
const DIRECTORY_ENTRY = 0x02014b50;
const END_BYTES = 22;
const ZIP64_LOCATOR_BYTES = 20;
const ZIP64_END_BYTES = 56;
const ENTRY_BYTES = 46;
/** The end record, after a comment of at most 65 535 bytes. */
const TAIL_BYTES = END_BYTES + 0xffff;
/** A directory past this is not GADM's, which lists one entry: refused rather than read into memory. */
const MAX_DIRECTORY_BYTES = 1 << 20;

interface Directory { count: number; bytes: number; offset: number }

async function bytesAt(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead);
}

/** Where the central directory is, from the end record, or from the zip64 record it points at; or what is wrong. */
async function directoryOf(handle: FileHandle, size: number): Promise<Directory | string> {
  const tailStart = Math.max(0, size - TAIL_BYTES);
  const tail = await bytesAt(handle, tailStart, size - tailStart);
  let end = tail.length - END_BYTES;
  while (end >= 0 && tail.readUInt32LE(end) !== END_OF_DIRECTORY) end -= 1;
  if (end < 0) return 'it has no zip directory at its end';
  const directory = { count: tail.readUInt16LE(end + 10), bytes: tail.readUInt32LE(end + 12), offset: tail.readUInt32LE(end + 16) };
  if (directory.count !== 0xffff && directory.bytes !== 0xffffffff && directory.offset !== 0xffffffff) return directory;
  const locator = end - ZIP64_LOCATOR_BYTES;
  if (locator < 0 || tail.readUInt32LE(locator) !== ZIP64_LOCATOR) return 'its zip64 directory cannot be found';
  const record = await bytesAt(handle, Number(tail.readBigUInt64LE(locator + 8)), ZIP64_END_BYTES);
  if (record.length < ZIP64_END_BYTES || record.readUInt32LE(0) !== ZIP64_END) return 'its zip64 directory cannot be found';
  return { count: Number(record.readBigUInt64LE(32)), bytes: Number(record.readBigUInt64LE(40)), offset: Number(record.readBigUInt64LE(48)) };
}

/** The names the directory's entries carry, or what is wrong with it. */
function namesIn(directory: Buffer, count: number): string[] | string {
  const names: string[] = [];
  for (let at = 0; names.length < count;) {
    if (at + ENTRY_BYTES > directory.length || directory.readUInt32LE(at) !== DIRECTORY_ENTRY) return 'its zip directory is damaged';
    const nameBytes = directory.readUInt16LE(at + 28);
    names.push(directory.toString('utf8', at + ENTRY_BYTES, at + ENTRY_BYTES + nameBytes));
    at += ENTRY_BYTES + nameBytes + directory.readUInt16LE(at + 30) + directory.readUInt16LE(at + 32);
  }
  return names;
}

/** The names of the entries the zip at `path` lists, or, as a string, why it is not a zip that can be read. */
export async function zipEntryNames(path: string): Promise<string[] | string> {
  const handle = await open(path, 'r');
  try {
    const { size } = await handle.stat();
    const head = await bytesAt(handle, 0, 4);
    if (head.length < 4 || head.readUInt32LE(0) !== LOCAL_HEADER) return 'it does not start as a zip does';
    const directory = await directoryOf(handle, size);
    if (typeof directory === 'string') return directory;
    if (directory.bytes > MAX_DIRECTORY_BYTES || directory.offset + directory.bytes > size) return 'its zip directory lies outside the file';
    return namesIn(await bytesAt(handle, directory.offset, directory.bytes), directory.count);
  } finally {
    await handle.close();
  }
}
