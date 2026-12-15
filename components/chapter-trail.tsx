import { Sheet } from "@/components/lesson/ink";

const route = "M15 96 C34 93 37 82 56 82 S89 86 100 76 S106 63 128 62 S155 70 174 58 S200 38 225 36";

function Pine({ x, y, size }: { x: number; y: number; size: number }) {
	return (
		<path
			transform={`translate(${x} ${y}) scale(${size})`}
			d="M0 0 Q1 -14 0 -29 M-4 -20 L0 -28 L4 -20 M-6 -13 L0 -21 L6 -13 M-8 -5 L0 -15 L8 -5"
		/>
	);
}

export function ChapterTrail({ done, total }: { done: number; total: number }) {
	const fraction = total ? Math.min(1, done / total) : 0;
	return (
		<Sheet viewBox="0 0 260 112" className="chapter-trail w-full">
			<g strokeLinecap="round" strokeLinejoin="round" fill="none">
				<circle cx="81" cy="34" r="19" fill="var(--q-teal)" opacity=".16" />
				<g stroke="var(--q-ink-3)" strokeWidth="1.4" opacity=".6">
					<path d="M7 74L24 62L34 64L57 43L68 50L80 47L112 65M92 53L118 27L126 33L142 14L158 32L164 30L189 50" />
					<path d="M106 40L116 37L122 42L132 35L139 39L148 30L157 36L165 33 M142 15L136 29M57 44L63 53L68 51" />
					<path d="M19 40Q27 37 36 39M27 34Q39 32 49 35 M171 18Q182 16 191 18" />
				</g>
				<path
					d="M6 90 Q37 65 58 67 T100 60 Q116 50 144 53 T187 45 Q218 20 256 45 L256 108 L6 108 Z"
					fill="var(--q-well)"
				/>
				<path
					d="M6 90 Q37 65 58 67 T100 60 Q116 50 144 53 T187 45 Q218 20 256 45"
					stroke="var(--q-ink-3)"
					opacity=".7"
					strokeWidth="1.5"
				/>
				<g stroke="var(--q-ink-2)" strokeWidth="1.8">
					<Pine x={31} y={79} size={0.78} />
					<Pine x={45} y={74} size={1.08} />
					<Pine x={192} y={89} size={0.72} />
					<Pine x={209} y={85} size={1.14} />
					<Pine x={227} y={80} size={0.9} />
					<path opacity=".6" d="M141 103 Q171 89 195 89 T254 67M66 101 Q80 95 89 97 M224 96Q235 92 242 93" />
					<path d="M225 36Q224 21 225 6" />
				</g>
				<path d="M226 6 Q234 3 244 10 L226 17 Z" fill="var(--q-teal)" />
				<path d={route} stroke="var(--q-ink-3)" strokeDasharray="3 5" strokeWidth="2" />
				<g className="chapter-location" stroke="var(--q-teal)">
					<path d={route} pathLength="1" strokeWidth="3" strokeDasharray="1 2" strokeDashoffset={1 - fraction} />
					<path
						d={route}
						pathLength="1"
						strokeWidth="16"
						stroke="var(--q-well)"
						strokeDasharray="0 2"
						strokeDashoffset={-fraction}
					/>
					<path d={route} pathLength="1" strokeWidth="10" strokeDasharray="0 2" strokeDashoffset={-fraction} />
				</g>
			</g>
		</Sheet>
	);
}
