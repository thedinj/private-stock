/** The alias a match was made by, as every list says it beside the tag's name; empty for none. */
export const aliasWords = (alias: string | null): string => (alias ? `alias “${alias}”` : "");
