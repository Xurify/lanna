import { crc32 } from "node:zlib";

// PNG spec, section 5: an 8-byte signature, then chunks of length, type, data and CRC-32.
const SIGNATURE = Buffer.from("89504e470d0a1a0a", "hex");
const CHUNK_OVERHEAD = 12;

interface Chunk {
	type: string;
	data: Buffer;
}

function chunksOf(png: Buffer): Chunk[] {
	const chunks: Chunk[] = [];
	let at = SIGNATURE.length;
	while (at + CHUNK_OVERHEAD <= png.length) {
		const length = png.readUInt32BE(at);
		if (at + CHUNK_OVERHEAD + length > png.length) break;
		chunks.push({ type: png.toString("latin1", at + 4, at + 8), data: png.subarray(at + 8, at + 8 + length) });
		at += CHUNK_OVERHEAD + length;
	}
	return chunks;
}

function encode({ type, data }: Chunk): Buffer {
	const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
	const encoded = Buffer.alloc(CHUNK_OVERHEAD + data.length);
	encoded.writeUInt32BE(data.length, 0);
	body.copy(encoded, 4);
	encoded.writeUInt32BE(crc32(body), 4 + body.length);
	return encoded;
}

// Skia splits a large image over several IDAT chunks, and some vision APIs refuse such a file.
// The PNG spec makes the split arbitrary, so joining the chunks leaves the image unchanged.
export function withOneImageChunk(png: Buffer): Buffer {
	if (!png.subarray(0, SIGNATURE.length).equals(SIGNATURE)) return png;
	const chunks = chunksOf(png);
	const image = chunks.filter((chunk) => chunk.type === "IDAT");
	if (image.length < 2) return png;
	const joined: Chunk = { type: "IDAT", data: Buffer.concat(image.map((chunk) => chunk.data)) };
	const ordered = chunks.flatMap((chunk) => (chunk.type !== "IDAT" ? [chunk] : chunk === image[0] ? [joined] : []));
	return Buffer.concat([SIGNATURE, ...ordered.map(encode)]);
}
