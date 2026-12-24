import { normalizeName } from "./domain.js";
import { domainKinds, domainProfiles, type DomainKind } from "./libraryDomains.js";

/**
 * Performers nobody can name yet (§6 "Mystery performers"): grouped by their faces under a label
 * that is not a name, so nothing matches text against it.
 */

/** "Mystery Performer 14", in the room's own word for one. */
export const mysteryLabel = (domain: DomainKind, number: number): string =>
    `Mystery ${domainProfiles[domain].facets.performer.one} ${number}`;

const LABELS = new RegExp(
    `^mystery (${domainKinds
        .map((domain) => normalizeName(domainProfiles[domain].facets.performer.one))
        .join("|")}) \\d+$`
);

/** Whether a name is one of the app's own labels, which can never be somebody's real name. */
export const isMysteryLabel = (name: string): boolean => LABELS.test(normalizeName(name));
