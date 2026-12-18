'use strict';
// ============================================================================
// zip.js — reads files straight out of a ZIP archive without unpacking it.
// Flashpoint stores each game as a ZIP ("GameZIP") whose files sit under
// content/<original web address>/... We read the archive's table of contents
// once, then stream any single file from it on request.
//
// The ZIP format in short: at the very end is the "end of central directory"
// record, which says where the central directory (the table of contents) is.
// Each table entry gives a file's name, size, compression method and where
// its "local header" is; the compressed bytes follow that local header.
// Large archives use the ZIP64 extensions for sizes and offsets over 4 GB.
// ============================================================================
const fs = require('fs');
const zlib = require('zlib');

// Signatures that start each kind of record (little-endian numbers).
const SIG_EOCD = 0x06054b50;          // end of central directory
const SIG_EOCD64_LOC = 0x07064b50;    // ZIP64 end-of-central-directory locator
const SIG_EOCD64 = 0x06064b50;        // ZIP64 end of central directory
const SIG_CENTRAL = 0x02014b50;       // central directory entry
const SIG_LOCAL = 0x04034b50;         // local file header

// Read `length` bytes at `position` from an open file.
function readAt(fd, position, length) {
  const buf = Buffer.alloc(length);
  const n = fs.readSync(fd, buf, 0, length, position);
  return buf.subarray(0, n);
}

// Read an archive's table of contents. Returns a Map of
// lower-cased path → { name, method, compressedSize, size, localOffset }.
function index(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const fileSize = fs.fstatSync(fd).size;
    // The EOCD record is 22 bytes plus a comment of up to 65535 bytes: search the tail.
    const tailLen = Math.min(fileSize, 22 + 65535);
    const tail = readAt(fd, fileSize - tailLen, tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === SIG_EOCD) { eocd = i; break; }
    if (eocd < 0) throw new Error('Not a ZIP file (no end record).');
    let count = tail.readUInt16LE(eocd + 10);          // number of entries
    let cdSize = tail.readUInt32LE(eocd + 12);         // size of the central directory
    let cdOffset = tail.readUInt32LE(eocd + 16);       // where it starts
    // ZIP64: the classic fields are maxed out and a locator sits just before the EOCD.
    if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
      const locPos = eocd - 20;
      if (locPos < 0 || tail.readUInt32LE(locPos) !== SIG_EOCD64_LOC) throw new Error('Broken ZIP64 archive.');
      const eocd64Pos = Number(tail.readBigUInt64LE(locPos + 8));
      const rec = readAt(fd, eocd64Pos, 56);
      if (rec.readUInt32LE(0) !== SIG_EOCD64) throw new Error('Broken ZIP64 archive.');
      count = Number(rec.readBigUInt64LE(32));
      cdSize = Number(rec.readBigUInt64LE(40));
      cdOffset = Number(rec.readBigUInt64LE(48));
    }
    // Read and walk the central directory.
    const cd = readAt(fd, cdOffset, cdSize);
    const entries = new Map();
    let p = 0;
    for (let n = 0; n < count && p + 46 <= cd.length; n++) {
      if (cd.readUInt32LE(p) !== SIG_CENTRAL) throw new Error('Damaged ZIP table of contents.');
      const flags = cd.readUInt16LE(p + 8);
      const method = cd.readUInt16LE(p + 10);           // 0 = stored, 8 = deflate
      let compressedSize = cd.readUInt32LE(p + 20);
      let size = cd.readUInt32LE(p + 24);
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      let localOffset = cd.readUInt32LE(p + 42);
      // Names are UTF-8 when flag bit 11 is set; otherwise old DOS code page (ASCII in practice).
      const name = cd.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + nameLen);
      // ZIP64 extra field (id 0x0001) holds the real values for any field set to 0xffffffff.
      let e = p + 46 + nameLen;
      const eEnd = e + extraLen;
      while (e + 4 <= eEnd) {
        const id = cd.readUInt16LE(e);
        const len = cd.readUInt16LE(e + 2);
        if (id === 0x0001) {
          let q = e + 4;
          if (size === 0xffffffff) { size = Number(cd.readBigUInt64LE(q)); q += 8; }
          if (compressedSize === 0xffffffff) { compressedSize = Number(cd.readBigUInt64LE(q)); q += 8; }
          if (localOffset === 0xffffffff) { localOffset = Number(cd.readBigUInt64LE(q)); }
        }
        e += 4 + len;
      }
      if (!name.endsWith('/')) {                          // skip folder entries
        entries.set(name.replace(/\\/g, '/').toLowerCase(), { name, method, compressedSize, size, localOffset, encrypted: Boolean(flags & 1) });
      }
      p += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  } finally {
    fs.closeSync(fd);
  }
}

// A readable stream of one entry's uncompressed contents.
function openEntry(file, entry) {
  if (entry.encrypted) throw new Error('Encrypted ZIP entries are not supported.');
  if (entry.method !== 0 && entry.method !== 8) throw new Error(`Unsupported ZIP compression (method ${entry.method}).`);
  // The local header repeats the name and has its own extra field, so its
  // length must be read to find where the data starts.
  const fd = fs.openSync(file, 'r');
  let start;
  try {
    const lh = readAt(fd, entry.localOffset, 30);
    if (lh.readUInt32LE(0) !== SIG_LOCAL) throw new Error('Damaged ZIP entry.');
    start = entry.localOffset + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
  } finally {
    fs.closeSync(fd);
  }
  if (entry.compressedSize === 0) return require('stream').Readable.from([]);  // empty file
  const raw = fs.createReadStream(file, { start, end: start + entry.compressedSize - 1 });
  if (entry.method === 0) return raw;                       // stored: bytes as they are
  const inflate = zlib.createInflateRaw();                   // deflate: decompress on the fly
  raw.on('error', (e) => inflate.destroy(e));
  return raw.pipe(inflate);
}

module.exports = { index, openEntry };
