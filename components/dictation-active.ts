let dictationActiveFlag = false;

export function isDictationActive(): boolean {
	return dictationActiveFlag;
}

export function setDictationActive(active: boolean): void {
	dictationActiveFlag = active;
}
