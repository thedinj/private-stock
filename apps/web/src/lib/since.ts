const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How long ago a SQLite time was, as a card says it: "11 mo", "3 wk", "never". Rough on
 * purpose -- a last view is a feeling of how long it has been, not a date to look up.
 */
export const since = (sqlite: string | null, now = Date.now()): string => {
    if (sqlite === null) return "never";

    const days = Math.round((now - Date.parse(`${sqlite.replace(" ", "T")}Z`)) / DAY_MS);

    if (days < 14) return `${days} d`;
    if (days < 60) return `${Math.round(days / 7)} wk`;
    if (days < 730) return `${Math.round(days / 30)} mo`;

    return `${Math.round(days / 365)} yr`;
};
