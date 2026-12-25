import { useEffect, useState } from "react";

export function usePageTitleInView() {
	const [pageTitle, setPageTitle] = useState<HTMLHeadingElement | null>(null);
	const [pageTitleInView, setPageTitleInView] = useState(false);

	useEffect(() => {
		if (!pageTitle) {
			setPageTitleInView(false);
			return;
		}
		const observer = new IntersectionObserver((entries) => setPageTitleInView(entries.at(-1)?.isIntersecting ?? false));
		observer.observe(pageTitle);
		return () => observer.disconnect();
	}, [pageTitle]);

	return { pageTitleInView, setPageTitle };
}
