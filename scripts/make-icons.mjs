// Draws every platform's app icon from build/icon-flat.svg. Run it after changing the design; the results
// are committed. macOS 26 draws its own from build/icon.icon, and icon.icns is what older macOS shows.

import fs from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";

const BUILD = path.join(import.meta.dirname, "..", "build");
const design = fs.readFileSync(path.join(BUILD, "icon-flat.svg"), "utf8");

function drawn(pixels) {
	return new Resvg(design, { fitTo: { mode: "width", value: pixels } }).render().asPng();
}

function fields(length, ...writes) {
	const bytes = Buffer.alloc(length);
	for (const [method, value, at] of writes) bytes[method](value, at);
	return bytes;
}

// https://learn.microsoft.com/en-us/previous-versions/ms997538(v=msdn.10): a 6-byte header, 16 bytes about
// each image, then the images. A size of 256 is written as 0.
function windowsIcon(sizes) {
	const images = sizes.map(drawn);
	let position = 6 + 16 * sizes.length;
	const directory = images.map((image, index) => {
		const size = sizes[index] % 256;
		const entry = fields(
			16,
			["writeUInt8", size, 0],
			["writeUInt8", size, 1],
			["writeUInt16LE", 1, 4],
			["writeUInt16LE", 32, 6],
			["writeUInt32LE", image.length, 8],
			["writeUInt32LE", position, 12],
		);
		position += image.length;
		return entry;
	});
	const header = fields(6, ["writeUInt16LE", 1, 2], ["writeUInt16LE", sizes.length, 4]);
	return Buffer.concat([header, ...directory, ...images]);
}

// https://en.wikipedia.org/wiki/Apple_Icon_Image_format: blocks of a four-letter name, a length that counts
// the 8 bytes of name and length, and the content. ic11 to ic14 are the double-density sizes.
function appleIcon(sizeByName) {
	const block = (name, content) =>
		Buffer.concat([Buffer.from(name, "ascii"), fields(4, ["writeUInt32BE", content.length + 8, 0]), content]);
	return block("icns", Buffer.concat(Object.entries(sizeByName).map(([name, size]) => block(name, drawn(size)))));
}

const icons = {
	"icon.png": drawn(512),
	"icon.ico": windowsIcon([16, 24, 32, 48, 64, 128, 256]),
	"icon.icns": appleIcon({
		icp4: 16,
		icp5: 32,
		icp6: 64,
		ic07: 128,
		ic08: 256,
		ic09: 512,
		ic10: 1024,
		ic11: 32,
		ic12: 64,
		ic13: 256,
		ic14: 512,
	}),
};

for (const [name, bytes] of Object.entries(icons)) {
	fs.writeFileSync(path.join(BUILD, name), bytes);
	console.log(`build/${name}  ${Math.round(bytes.length / 1024)} KB`);
}
