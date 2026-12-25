export interface TextPiece {
	text: string;
	line: number;
}

export interface FoundSpan {
	from: { piece: number; offset: number };
	to: { piece: number; offset: number };
}

function plainLetters(text: string): string {
	return Array.from({ length: text.length }, (_, index) => {
		const letter = text[index]!;
		const plain = letter.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
		if (plain.length !== 1) return letter;
		return /\s/.test(plain) ? " " : plain;
	}).join("");
}

export function findInPieces(pieces: readonly TextPiece[], query: string): FoundSpan[] {
	const wanted = plainLetters(query.trim());
	if (wanted === "") return [];
	let page = "";
	const starts: number[] = [];
	for (const [index, piece] of pieces.entries()) {
		if (index > 0 && pieces[index - 1]!.line !== piece.line) page += "\n";
		starts.push(page.length);
		page += plainLetters(piece.text);
	}
	const placeOf = (position: number) => {
		const piece = starts.findLastIndex((start) => start <= position);
		return { piece, offset: position - starts[piece]! };
	};
	const found: FoundSpan[] = [];
	for (let at = page.indexOf(wanted); at >= 0; at = page.indexOf(wanted, at + wanted.length)) {
		const last = placeOf(at + wanted.length - 1);
		found.push({ from: placeOf(at), to: { piece: last.piece, offset: last.offset + 1 } });
	}
	return found;
}
