import { db } from "../db.js";

/**
 * Shuffles the home page draws from, kept between visits (§20 "Home draws from decks").
 *
 * A deck is a roll, never a fact: ids and pictures dealt some time ago, each checked again before
 * it is shown. `deck` names the shuffle, and a changed filter or a changed set of libraries is
 * another name, so the old one simply stops being asked for and ages out.
 */

/** A deck nobody has renewed for this long belongs to a shelf that is gone. */
const FORGET_AFTER_MS = 30 * 24 * 60 * 60_000;

export interface HomeDeckRow {
    dealtAt: number;
    cardsJson: string;
}

export const find = (userId: string, deck: string): HomeDeckRow | undefined =>
    db
        .prepare(`SELECT "dealtAt", "cardsJson" FROM "HomeDeck" WHERE "userId" = ? AND "deck" = ?`)
        .get(userId, deck) as HomeDeckRow | undefined;

export const save = (userId: string, deck: string, cardsJson: string, now: number): void => {
    db.transaction(() => {
        db.prepare(
            `INSERT INTO "HomeDeck" ("userId", "deck", "dealtAt", "cardsJson")
             VALUES (?, ?, ?, ?)
             ON CONFLICT("userId", "deck") DO UPDATE
                SET "dealtAt" = excluded."dealtAt", "cardsJson" = excluded."cardsJson"`
        ).run(userId, deck, now, cardsJson);
        db.prepare(`DELETE FROM "HomeDeck" WHERE "userId" = ? AND "dealtAt" < ?`).run(
            userId,
            now - FORGET_AFTER_MS
        );
    })();
};
