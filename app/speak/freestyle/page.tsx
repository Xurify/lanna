import { FreestylePlayer } from "@/components/speak/freestyle-player";
import { freestylePlan } from "@/src/server";

export const metadata = { title: "Freestyle · Speak" };

export const dynamic = "force-dynamic";

export default function FreestylePage() {
	return <FreestylePlayer initial={freestylePlan()} />;
}
