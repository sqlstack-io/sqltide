/** A status the maps do not know, such as one a newer server sends, in sentence case. */
export function sentenceCase(status: string): string {
	const words: string = status.replace(/_/g, ' ');
	return words.charAt(0).toUpperCase() + words.slice(1);
}
