import Link from "next/link";
import { QIcon } from "@/components/quiet/icon";
import { DatedSceneCard } from "@/components/dated-scene-card";
import type { DatedSceneView } from "@/src/core";

export function WhereYouAre({ scene }: { scene: DatedSceneView }) {
	return (
		<section
			className="mt-6 q-rise @max-6xl:mt-5"
			style={{ animationDelay: "30ms" }}
			data-testid="where-you-are"
			aria-label="Where you are"
		>
			<h2 className="q-sh">
				<QIcon name="flag" />
				Where you are
			</h2>
			<div className="q-card">
				<div className="px-[18px] py-4">
					<DatedSceneCard scene={scene} />
				</div>
				<div className="flex items-center border-t border-[var(--q-line)] px-2.5 py-1.5">
					<Link href="/milestones" className="q-btn ghost">
						See the evidence
						<QIcon name="chev" />
					</Link>
				</div>
			</div>
		</section>
	);
}
