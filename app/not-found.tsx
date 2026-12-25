import { BlankPage } from "@/components/blank-page";

export default function NotFound() {
	return (
		<BlankPage
			testid="not-found"
			title="This page is blank"
			line="Nothing lives at this address. The link may be old, or a letter in it may be wrong."
		/>
	);
}
