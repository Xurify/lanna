const PAGE_OBJECTS = 2;
const FIRST_PAGE = 4;

export function pdfWith(pageTexts: readonly string[]): Uint8Array {
	const pageIds = pageTexts.map((_, index) => FIRST_PAGE + index * PAGE_OBJECTS);
	const objects = [
		"<</Type/Catalog/Pages 2 0 R>>",
		`<</Type/Pages/Kids[${pageIds.map((id) => `${id} 0 R`).join(" ")}]/Count ${pageIds.length}>>`,
		"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
		...pageTexts.flatMap((text, index) => {
			const drawing = text ? `BT /F1 12 Tf 72 720 Td (${text.replace(/[()\\]/g, "\\$&")}) Tj ET` : "";
			return [
				`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents ${pageIds[index]! + 1} 0 R/Resources<</Font<</F1 3 0 R>>>>>>`,
				`<</Length ${drawing.length}>>\nstream\n${drawing}\nendstream`,
			];
		}),
	];
	let file = "%PDF-1.4\n";
	const offsets = objects.map((object, index) => {
		const offset = file.length;
		file += `${index + 1} 0 obj\n${object}\nendobj\n`;
		return offset;
	});
	const table = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
	const size = objects.length + 1;
	file += `xref\n0 ${size}\n0000000000 65535 f \n${table}trailer\n<</Size ${size}/Root 1 0 R>>\nstartxref\n${file.length}\n%%EOF\n`;
	return new TextEncoder().encode(file);
}
