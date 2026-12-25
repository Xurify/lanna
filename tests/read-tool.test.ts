import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { PATHS } from "../config.ts";
import { readTool } from "../src/agent/tools/read.ts";
import { pdfWith } from "./fixtures/pdf-with.ts";
import { unsend } from "./fixtures/sent-files.ts";

const FOLDER = "read-tool";
const SENTENCE = "The locative follows the prepositions v and na, as in the examples below.";

function send(name: string, content: string | Uint8Array): string {
	const file = path.join(PATHS.sentFiles, FOLDER, name);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, content);
	return fs.realpathSync.native(file);
}

async function read(input: { path: string; from_line?: number }) {
	const { content } = await readTool.execute("call", input);
	return { text: content[0]!.type === "text" ? content[0]!.text : "", image: content[1] };
}

describe("opening a file the learner sent", () => {
	after(() => unsend(FOLDER));

	it("shows a text file, from its full path or its name", async () => {
		const file = send("notes.txt", "dom\ndoma\ndomov");
		assert.equal((await read({ path: file })).text, "dom\ndoma\ndomov");
		assert.equal((await read({ path: path.join(FOLDER, "notes.txt"), from_line: 3 })).text, "domov");
		await assert.rejects(read({ path: file, from_line: 4 }), /has 3 lines/);
	});

	it("shows a long file in parts that join up", async () => {
		const lines = Array.from({ length: 3000 }, (_, index) => `${index + 1} ${"slovo ".repeat(6)}`);
		const file = send("long.txt", lines.join("\n"));
		const first = (await read({ path: file })).text;
		const next = Number(/from_line: (\d+)/.exec(first)![1]);
		assert.ok(first.includes(`\n${next - 1} slovo`));
		assert.ok((await read({ path: file, from_line: next })).text.startsWith(`${next} slovo`));
	});

	it("shows a picture as a picture", async () => {
		const file = send("menu.png", Buffer.from("pixels"));
		assert.deepEqual((await read({ path: file })).image, {
			type: "image",
			data: Buffer.from("pixels").toString("base64"),
			mimeType: "image/png",
		});
	});

	it("reads a short PDF in place and leaves long and scanned ones to the pdf tool", async () => {
		const short = await read({ path: send("handout.pdf", pdfWith([SENTENCE, `${SENTENCE} More.`])) });
		assert.match(short.text, /--- Page 1 ---\nThe locative[\s\S]*--- Page 2 ---\n.*More\./);
		const long = await read({ path: send("book.pdf", pdfWith(Array.from({ length: 11 }, () => SENTENCE))) });
		assert.match(long.text, /has 11 pages.*Call pdf/);
		const scan = await read({ path: send("scan.pdf", pdfWith([SENTENCE, ""])) });
		assert.match(scan.text, /little or no text on page 2.*Call pdf/);
	});

	it("opens nothing else on the computer", async () => {
		send("notes.txt", "dom");
		const elsewhere = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lanna-read-")), "secret.txt");
		fs.writeFileSync(elsewhere, "secret");
		const climbing = path.relative(PATHS.sentFiles, path.join(PATHS.root, "package.json"));
		for (const file of [elsewhere, climbing, path.join(PATHS.root, "package.json")])
			await assert.rejects(read({ path: file }), /Only the PDFs and images the learner sends/, file);
		await assert.rejects(read({ path: path.join(FOLDER, "missing.txt") }), /No such file/);
		fs.rmSync(path.dirname(elsewhere), { recursive: true });
	});
});
