const ONE_YEAR = 31_536_000;

export function rememberInCookie(name: string, value: string | number | null): void {
	document.cookie = `${name}=${value ?? ""}; path=/; max-age=${value === null ? 0 : ONE_YEAR}; samesite=lax`;
}
