import { LinePage } from "@/components/line/line-page";
import { lineState } from "@/src/server";

export const metadata = { title: { absolute: "Today's line · Lanna" } };

export const dynamic = "force-dynamic";

export default function LineRoute() {
	return <LinePage initial={lineState()} />;
}
