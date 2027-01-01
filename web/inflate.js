// Unpacks a gzip file. Browsers do this themselves (DecompressionStream) since Chrome 80, Firefox 113 and
// Safari 16.4; the few that can't use the plain version below, which is slower but gives the same bytes.
const LENGTHS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCES = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DISTANCE_BITS = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** A lookup by the next 15 bits: (symbol << 4) | how many of them belong to it. */
function table(sizes) {
  const count = new Uint16Array(16), next = new Uint16Array(16), codes = new Uint16Array(1 << 15);
  for (const size of sizes) count[size]++;
  count[0] = 0;
  for (let size = 1, code = 0; size < 16; size++) { code = (code + count[size - 1]) << 1; next[size] = code; }
  sizes.forEach((size, symbol) => {
    if (!size) return;
    let code = next[size]++, turned = 0;
    for (let bit = 0; bit < size; bit++) { turned = (turned << 1) | (code & 1); code >>= 1; }
    for (let at = turned; at < 1 << 15; at += 1 << size) codes[at] = (symbol << 4) | size;
  });
  return codes;
}

/** The plain version, for a gzip file as Uint8Array. */
export function inflate(packed) {
  const flags = packed[3], end = packed.length;
  let at = 10;
  if (flags & 4) at += 2 + packed[at] + (packed[at + 1] << 8);
  if (flags & 8) while (packed[at++]);
  if (flags & 16) while (packed[at++]);
  if (flags & 2) at += 2;
  const view = new DataView(packed.buffer, packed.byteOffset, packed.length);
  const out = new Uint8Array(view.getUint32(end - 4, true));   // the last four bytes say how long the result is
  let size = 0, hold = 0, held = 0;
  const need = (bits) => { while (held < bits) { hold |= (packed[at++] ?? 0) << held; held += 8; } };
  const take = (bits) => { need(bits); const value = hold & ((1 << bits) - 1); hold >>>= bits; held -= bits; return value; };
  const symbol = (codes) => { need(15); const entry = codes[hold & 32767]; if (!entry) throw new Error("A packed game file is damaged."); hold >>>= entry & 15; held -= entry & 15; return entry >> 4; };
  for (let last = 0; !last;) {
    last = take(1);
    const kind = take(2);
    if (kind === 0) {
      at -= held >> 3; hold = held = 0;
      const length = packed[at] | (packed[at + 1] << 8);
      out.set(packed.subarray(at + 4, at + 4 + length), size);
      at += 4 + length; size += length;
      continue;
    }
    let words, reach;
    if (kind === 1) {
      words = table([...Array(144).fill(8), ...Array(112).fill(9), ...Array(24).fill(7), ...Array(8).fill(8)]);
      reach = table(Array(30).fill(5));
    } else {
      const wordCount = take(5) + 257, reachCount = take(5) + 1, sizeCount = take(4) + 4, first = Array(19).fill(0);
      for (let n = 0; n < sizeCount; n++) first[ORDER[n]] = take(3);
      const codes = table(first), sizes = [];
      while (sizes.length < wordCount + reachCount) {
        const value = symbol(codes);
        if (value < 16) sizes.push(value);
        else {
          const again = value === 16 ? sizes.at(-1) : 0;
          for (let n = value === 16 ? take(2) + 3 : value === 17 ? take(3) + 3 : take(7) + 11; n > 0; n--) sizes.push(again);
        }
      }
      words = table(sizes.slice(0, wordCount));
      reach = table(sizes.slice(wordCount));
    }
    for (let value = symbol(words); value !== 256; value = symbol(words)) {
      if (value < 256) { out[size++] = value; continue; }
      let length = LENGTHS[value - 257] + take(LENGTH_BITS[value - 257]);
      const far = symbol(reach), from = size - DISTANCES[far] - take(DISTANCE_BITS[far]);
      if (from < 0) throw new Error("A packed game file is damaged.");
      for (let n = from; length > 0; length--) out[size++] = out[n++];
    }
  }
  if (size !== out.length) throw new Error("A packed game file is damaged.");
  return out;
}

/** The bytes of a file, unpacked if it is packed. A server that unpacked it on the way is fine too. */
export async function unpack(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return buffer;
  if (typeof DecompressionStream === "undefined") return inflate(bytes).buffer;
  return new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}
