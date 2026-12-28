import {
    ConflictError,
    NAME_PROPOSAL_PAGE_LIMIT,
    NotFoundError,
    ValidationError,
    correctHandle,
    groupHandles,
    alreadyTagged,
    handleKnown,
    nearAlias,
    isMysteryLabel,
    likelyTag,
    normalizeName,
    normalizeText,
    proposalNames,
    type HandleKnown,
    type HandleProposal,
    type NameProposal,
    type NameProposalAddInput,
    type NameProposalDecideInput,
    type NameProposalKeyInput,
    type NameProposalPage,
    type NameProposalQuery,
    type NameProposalResult,
} from "@private-stock/core";
import {
    db,
    mediaTextRepo,
    nameProposalRepo,
    ocrTagMatchRepo,
    read,
    runOffThread,
    searchRepo,
    tagBatchRepo,
    tagRepo,
    type ReadPlan,
} from "@private-stock/db";

import type { AuthContext } from "../auth/withAuth";
import { undoBulkTag } from "./bulkTagService";
import { recountAfterCommit, vocabularyChanged } from "./ocrMatchHooks";
import { sampleOf } from "./ocrMatchService";
import { requireAdmin } from "./ocrReviewService";
import { roomOf } from "./room";
import { deleteTag } from "./tagService";

/**
 * New names (§5d "New names"): people and studios proposed from handles read on screen, and what
 * an administrator decides about each.
 *
 * A proposal is grouped afresh every time it is asked for (`groupHandles`), so it always says what
 * is read now; the decisions are the only rows. Every decision is reversible: Later and Not a name
 * are brought back, and adding is undone -- its tags, its corrections, the aliases it gave, a
 * rename, and the tag itself when adding coined it and nothing else carries it.
 */

/**
 * Every proposal in the request's room, known ones included, most items first.
 *
 * Its two walks of everything read on screen are ~5,800 pages, 32 s of the web's thread on a cold
 * NAS (2026-12-28, `[stall]`), so they are read on a reader thread, by the decisions too.
 */
function* proposalsReads(auth: AuthContext): ReadPlan<HandleProposal[]> {
    const room = roomOf(auth);
    const findings = yield* read("handleFindings", auth.accessibleRootIds);
    const carried = yield* read("tagsOnFindings", auth.accessibleRootIds, room);
    const matcher = ocrTagMatchRepo.loadMatcher();
    const inRoom = nameProposalRepo.roomTagIds(room);
    const tags = new Map<string, { name: string; kind: string }>();
    const tagOf = (tagId: string): { name: string; kind: string } => {
        if (!tags.has(tagId)) {
            const tag = tagRepo.findById(tagId);

            tags.set(tagId, { name: tag?.name ?? "", kind: tag?.kind ?? "performer" });
        }

        return tags.get(tagId)!;
    };

    const known = (handle: string): HandleKnown =>
        handleKnown(handle, matcher, (tagId) => inRoom.has(tagId), tagOf);

    return groupHandles(findings, known, (mediaId) => carried.get(mediaId) ?? []);
}

const proposalsFor = (auth: AuthContext, signal?: AbortSignal): Promise<HandleProposal[]> =>
    runOffThread(proposalsReads(auth), signal);

const toRow = (
    proposal: HandleProposal | undefined,
    decision: nameProposalRepo.DecisionRow | undefined,
    key: string
): NameProposal => {
    const itemCount = proposal?.itemCount ?? 0;
    const likely = proposal ? likelyTag(proposal) : null;
    const near = proposal?.near ?? [];
    const aliases = tagRepo.aliasesByTag(near.map((tag) => tag.tagId));

    return {
        key,
        handle: proposal?.handle ?? key,
        itemCount,
        domains: proposal?.domains.slice(0, 4) ?? [],
        names: proposal ? proposalNames(proposal) : [key],
        variants: proposal?.variants ?? [],
        misreadings: proposal?.misreadings ?? [],
        coTags: proposal?.coTags.slice(0, 3) ?? [],
        likely: likely && {
            tagId: likely.tagId,
            name: likely.name,
            kind: likely.kind,
            unnamed: likely.unnamed,
        },
        near: near.map((tag) => ({
            ...tag,
            matchedAlias: nearAlias(proposal?.handle ?? key, tag, aliases.get(tag.tagId) ?? []),
        })),
        sample: proposal ? sampleOf(proposal.textNorms[0]) : null,
        decision: decision
            ? {
                  state: decision.state,
                  note: decision.note,
                  decidedAt: decision.decidedAt,
                  since: Math.max(0, itemCount - decision.itemCount),
                  tag:
                      decision.tagId && decision.tagName && decision.tagKind
                          ? {
                                tagId: decision.tagId,
                                name: decision.tagName,
                                kind: decision.tagKind,
                            }
                          : null,
              }
            : null,
    };
};

/**
 * One list, a page at a time. Waiting is the proposals nobody decided that would tag something,
 * most items first; Already tagged the ones whose items all carry where they would go.
 */
export const listProposals = async (
    query: NameProposalQuery,
    auth: AuthContext,
    signal?: AbortSignal
): Promise<NameProposalPage> => {
    requireAdmin(auth);

    const proposals = await proposalsFor(auth, signal);
    const decisions = nameProposalRepo.listDecisions(roomOf(auth));
    const decided = new Map(decisions.map((decision) => [decision.nameKey, decision]));
    const byKey = new Map(proposals.map((proposal) => [proposal.key, proposal]));
    const undecided = proposals.filter((proposal) => !proposal.known && !decided.has(proposal.key));
    const waiting = undecided.filter((proposal) => !alreadyTagged(proposal));
    const tagged = undecided.filter((proposal) => alreadyTagged(proposal));

    const keys =
        query.list === "waiting" || query.list === "tagged"
            ? (query.list === "waiting" ? waiting : tagged).map((proposal) => proposal.key)
            : decisions
                  .filter((decision) => decision.state === query.list)
                  .map((decision) => decision.nameKey);
    const page = keys.slice(query.offset, query.offset + NAME_PROPOSAL_PAGE_LIMIT);
    const end = query.offset + page.length;

    return {
        rows: page.map((key) => toRow(byKey.get(key), decided.get(key), key)),
        next: end < keys.length ? end : null,
        counts: {
            waiting: waiting.length,
            tagged: tagged.length,
            later: decisions.filter((decision) => decision.state === "later").length,
            notName: decisions.filter((decision) => decision.state === "notName").length,
            added: decisions.filter((decision) => decision.state === "added").length,
        },
    };
};

const gone = (): NotFoundError =>
    new NotFoundError("That name is no longer proposed. Reload the list.");

/** Later, or Not a name, with a note for Later. Replaces any decision but adding. */
export const decideProposal = async (
    input: NameProposalDecideInput,
    auth: AuthContext
): Promise<void> => {
    requireAdmin(auth);

    const room = roomOf(auth);
    // Before the decision is looked up, so nothing is waited for between that and the write.
    const proposal = (await proposalsFor(auth)).find((row) => row.key === input.key);
    const existing = nameProposalRepo.findDecision(room, input.key);

    if (existing?.state === "added") {
        throw new ConflictError("That name was added. Undo it from Added first.");
    }

    if (!proposal && !existing) {
        throw gone();
    }

    nameProposalRepo.record({
        domain: room,
        nameKey: input.key,
        state: input.state,
        note: input.state === "later" ? input.note || null : null,
        itemCount: proposal?.itemCount ?? existing?.itemCount ?? 0,
        userId: auth.userId,
    });
};

/** Back to Waiting from Later or Not a name. */
export const bringBackProposal = (input: NameProposalKeyInput, auth: AuthContext): void => {
    requireAdmin(auth);

    const room = roomOf(auth);
    const existing = nameProposalRepo.findDecision(room, input.key);

    if (!existing) {
        return;
    }

    if (existing.state === "added") {
        throw new ConflictError("That name was added. Undo it instead.");
    }

    nameProposalRepo.remove(room, input.key);
};

const sameName = (a: string, b: string): boolean => normalizeName(a) === normalizeName(b);

/**
 * Adds a proposed name: a new performer or source, or names given to one that exists, and every
 * item that shows the handle tagged with it as one batch, the strings' pairs accepted as rules.
 *
 * Misreadings left on are corrected to the handle first, as an accept corrects one (§5d "A
 * misreading is corrected, not aliased"), and the corrections are the batch's, so undoing it puts
 * them back. Refused when the handle is read on more items than the row said.
 */
export const addProposal = async (
    input: NameProposalAddInput,
    auth: AuthContext
): Promise<NameProposalResult> => {
    requireAdmin(auth);

    const room = roomOf(auth);
    const proposal = (await proposalsFor(auth)).find((row) => row.key === input.key);

    if (!proposal) {
        throw gone();
    }

    if (nameProposalRepo.findDecision(room, input.key)?.state === "added") {
        throw new ConflictError("That name was added already.");
    }

    if (proposal.itemCount > input.expectedCount) {
        throw new ConflictError(
            `${input.key} is read on ${proposal.itemCount} items now, not ${input.expectedCount}. Reload the list.`
        );
    }

    const existing = "tagId" in input.target ? tagRepo.findById(input.target.tagId) : undefined;

    if (
        "tagId" in input.target &&
        (!existing ||
            existing.ownerId !== null ||
            existing.domain !== room ||
            (existing.kind !== "performer" && existing.kind !== "source"))
    ) {
        throw new NotFoundError("That performer or source is not in this room.");
    }

    const kind = existing ? existing.kind : (input.target as { kind: string }).kind;
    const clash = tagRepo.resolveName(room, kind, input.name, null);

    if (clash && clash.tag.id !== existing?.id) {
        throw new ConflictError(tagRepo.nameTakenMessage(clash, input.name));
    }

    // A handle on a mystery performer's items is the name they are missing (§6).
    const namesMystery = existing?.unnamed === 1;

    if (namesMystery && (sameName(input.name, existing.name) || isMysteryLabel(input.name))) {
        throw new ValidationError(
            `${existing.name} has no name yet: give them one from the handle.`
        );
    }

    const aliases = input.aliases.filter((alias) => !sameName(alias, input.name));
    const misread = proposal.misreadings.filter((row) => input.misreadings.includes(row.text));

    const outcome = db.transaction(() => {
        // The tag and its names.
        let tagId: string;
        let added: string[];
        let renamedFrom: string | null = null;

        if (existing) {
            const had = tagRepo.aliasesByTag([existing.id]).get(existing.id) ?? [];
            const renamed = !sameName(input.name, existing.name);

            if (renamed) {
                tagRepo.updateTag(existing.id, {
                    name: input.name,
                    unnamed: namesMystery ? false : undefined,
                });
                renamedFrom = existing.name;
            }

            const wanted = [
                ...had,
                ...aliases,
                ...(renamed && !namesMystery ? [existing.name] : []),
            ];

            tagRepo.setAliases(existing.id, wanted, auth.userId);
            tagId = existing.id;
            added = wanted.filter((name) => !had.some((old) => sameName(old, name)));

            // A new name it did not answer to before is this add's too: an undo renames it back
            // and lets that name go. One it was an alias already stays one.
            if (renamed && !had.some((old) => sameName(old, input.name))) {
                added.push(input.name);
            }
        } else {
            tagId = tagRepo.ensureTag(room, kind, input.name, null, auth.userId);
            tagRepo.setAliases(tagId, aliases, auth.userId);
            added = aliases;
        }

        // Misreadings corrected to the handle, row by row: each keeps its own domain and case.
        const rewritten: string[] = [];
        const correctedNorms: string[] = [];
        const touched: string[] = [];

        for (const row of misread) {
            const ids = mediaTextRepo
                .scopeStrings(proposal.misreadTextNorms[row.text] ?? [], "edit")
                .map((target) => target.id);
            const byText = new Map<string, string[]>();

            for (const found of mediaTextRepo.findByIds(ids)) {
                const text = correctHandle(found.text, row.text, proposal.handle);

                byText.set(text, [...(byText.get(text) ?? []), found.id]);
                touched.push(found.mediaId);
            }

            for (const [text, rowIds] of byText) {
                mediaTextRepo.editText(rowIds, text, auth.userId);
                rewritten.push(...rowIds);
                correctedNorms.push(normalizeText(text));
            }
        }

        // Every string that shows the handle names the tag now, by hand if matching disagrees.
        const strings = [...new Set([...proposal.textNorms, ...correctedNorms])];

        for (const textNorm of strings) {
            ocrTagMatchRepo.ensureManual(
                textNorm,
                tagId,
                ocrTagMatchRepo.stringText(textNorm) ?? textNorm
            );
        }

        const pairs = strings.flatMap((textNorm) => ocrTagMatchRepo.findPairIds(textNorm, [tagId]));
        const mediaIds = [
            ...new Set(pairs.flatMap((pair) => ocrTagMatchRepo.pendingMediaIds(pair.id))),
        ];
        const name = existing && !renamedFrom ? existing.name : input.name;
        const { batchId, assigned } = tagBatchRepo.applyAssignments({
            userId: auth.userId,
            summary:
                `Tagged ${mediaIds.length} item(s) ${name} (${kind}) from the handle "${proposal.handle}" read on screen`.slice(
                    0,
                    500
                ),
            assignments: mediaIds.map((mediaId) => ({ mediaId, tagId })),
            foundBy: "onScreen",
        });

        mediaTextRepo.markCorrectedBy(rewritten, batchId);
        ocrTagMatchRepo.decide(
            pairs.map((pair) => pair.id),
            "accepted",
            auth.userId,
            batchId
        );
        nameProposalRepo.record({
            domain: room,
            nameKey: proposal.key,
            state: "added",
            itemCount: proposal.itemCount,
            userId: auth.userId,
            tagId,
            batchId,
            coinedTag: !existing,
            addedAliases: added,
            renamedFrom,
            namedMystery: namesMystery,
        });
        searchRepo.requestReindex([
            ...new Set([...mediaIds, ...touched, ...tagRepo.mediaIdsWithTag(tagId)]),
        ]);

        return { tagId, assigned, mediaIds, pairIds: pairs.map((pair) => pair.id) };
    })();

    recountAfterCommit([
        ...outcome.pairIds,
        ...ocrTagMatchRepo.pairsTouching(outcome.mediaIds, [outcome.tagId]),
    ]);
    vocabularyChanged(kind, null);

    return { tagged: outcome.assigned, tagId: outcome.tagId };
};

/**
 * Undoes adding a name, back to Waiting: its batch (tags and corrections), the pairs it made, the
 * aliases it gave and a rename, and the tag itself if adding coined it and nothing else carries it.
 */
export const undoProposal = (input: NameProposalKeyInput, auth: AuthContext): void => {
    requireAdmin(auth);

    const room = roomOf(auth);
    const decision = nameProposalRepo.findDecision(room, input.key);

    if (!decision || decision.state !== "added") {
        throw new NotFoundError("That name is not among the added ones. Reload the list.");
    }

    if (decision.batchId) {
        const pairIds = ocrTagMatchRepo.pairIdsOfBatch(decision.batchId);

        const batch = tagBatchRepo.findById(decision.batchId, auth.userId, room, true);

        // Withdrawn already from the bulk history, perhaps: what is left is the rest.
        if (batch && !batch.undoneAt) {
            undoBulkTag(decision.batchId, auth);
        }

        ocrTagMatchRepo.dropOpenManual(pairIds);
    }

    const tag = decision.tagId ? tagRepo.findById(decision.tagId) : undefined;

    if (tag) {
        if (decision.coinedTag && tagRepo.mediaIdsWithTag(tag.id).length === 0) {
            deleteTag(tag.id, auth);
        } else {
            const added = decision.addedAliases
                ? (JSON.parse(decision.addedAliases) as string[])
                : [];

            db.transaction(() => {
                const from = decision.renamedFrom;
                const holder = from ? tagRepo.resolveName(room, tag.kind, from, null) : undefined;
                // Its old name is one of its own aliases now; taken by another tag since, the
                // rename stays rather than failing the undo.
                const back = from !== null && (!holder || holder.tag.id === tag.id);

                if (back) {
                    tagRepo.updateTag(tag.id, {
                        name: from,
                        unnamed: decision.namedMystery === 1 ? true : undefined,
                    });
                }

                const had = tagRepo.aliasesByTag([tag.id]).get(tag.id) ?? [];
                const kept = had.filter((alias) => !added.some((name) => sameName(name, alias)));

                tagRepo.setAliases(
                    tag.id,
                    // Renamed back from a name it answered to before: that name is an alias again.
                    back && !added.some((name) => sameName(name, tag.name))
                        ? [...kept, tag.name]
                        : kept,
                    auth.userId
                );
            })();

            searchRepo.requestReindex(tagRepo.mediaIdsWithTag(tag.id));
            vocabularyChanged(tag.kind, null);
        }
    }

    nameProposalRepo.remove(room, input.key);
};
