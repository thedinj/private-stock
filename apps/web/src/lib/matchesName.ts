const words = (text: string): string[] =>
    text
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean);

/**
 * Whether what is typed names something: every word typed begins one of its words. "pe" is
 * Performers and not Reopened, and "sum best" still finds "Best of the summer".
 */
export const matchesName = (name: string, typed: string): boolean => {
    const wanted = words(typed);
    const have = words(name);

    return wanted.length > 0 && wanted.every((word) => have.some((part) => part.startsWith(word)));
};
