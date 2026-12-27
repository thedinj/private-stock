/**
 * `pnpm audit:seed` — a throwaway library made to be awkward, for checking layouts.
 *
 * Every page looks fine with ten tidy items. This one has long unbroken names, five-digit counts,
 * tags with one fact and tags with six, and something waiting in every Review queue. It lives in
 * `.dev/audit` (git-ignored) with its own database, never the one `pnpm dev` uses, and is rebuilt
 * from nothing on each run.
 *
 * Every picture is a test pattern's: the artwork `pnpm dev:test-account` had made is copied once
 * and shared by all the items, so nothing needs processing. **No worker runs against it**: the
 * rows here are invented, and a worker would put them right.
 */

import { randomBytes, randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import Database from "better-sqlite3";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const AUDIT = path.join(ROOT, ".dev", "audit");
const DATA = path.join(AUDIT, "data");
const MEDIA = path.join(AUDIT, "media");
const DEV_DATA = path.join(ROOT, "data");
const DOMAIN = "cellar";
const ITEMS = 12_000;

if (process.env.NODE_ENV === "production") throw new Error("Development only.");

// ── The pictures, from the test patterns ────────────────────────────────────────────────────────

interface SourceArtifact {
    mediaId: string;
    mediaKind: "video" | "image";
    kind: string;
    ordinal: number;
    relPath: string;
    width: number | null;
    height: number | null;
    tileCount: number | null;
    intervalMs: number | null;
    bytes: number | null;
    atMs: number | null;
    generatorVersion: number;
    mediaWidth: number;
    mediaHeight: number;
}

const dev = new Database(path.join(DEV_DATA, "private-stock.db"), { readonly: true });
const art = dev
    .prepare(
        `SELECT a."mediaId", m."kind" AS "mediaKind", a."kind", a."ordinal", a."relPath", a."width",
                a."height", a."tileCount", a."intervalMs", a."bytes", a."atMs", a."generatorVersion",
                m."width" AS "mediaWidth", m."height" AS "mediaHeight"
           FROM "Artifact" a JOIN "Media" m ON m."id" = a."mediaId"
           JOIN "MediaRoot" r ON r."id" = m."listRootId"
          WHERE r."label" = 'Test patterns' AND a."kind" <> 'capture'`
    )
    .all() as SourceArtifact[];

dev.close();

if (art.length === 0) {
    throw new Error("No test patterns: run `pnpm dev:test-account` with `pnpm dev` up first.");
}

// Only ever this script's own folder.
rmSync(DATA, { recursive: true, force: true });
mkdirSync(path.join(MEDIA, "library"), { recursive: true });
mkdirSync(path.join(MEDIA, "phone"), { recursive: true });
mkdirSync(DATA, { recursive: true });

for (const row of art) {
    const from = path.join(DEV_DATA, row.relPath);

    if (existsSync(from)) cpSync(from, path.join(DATA, row.relPath));
}

const sources = [...new Set(art.map((row) => row.mediaId))].map((id) =>
    art.filter((row) => row.mediaId === id)
);
const videoArt = sources.filter(
    (rows) => rows[0]!.mediaKind === "video" && rows.some((row) => row.kind === "sprite")
);
const imageArt = sources.filter((rows) => rows[0]!.mediaKind === "image");

// ── The database ────────────────────────────────────────────────────────────────────────────────

process.env.PRIVATE_STOCK_DATA_DIR = DATA;
process.env.PRIVATE_STOCK_MEDIA_DIR = MEDIA;

const { db, initializeDatabase } = await import("@private-stock/db");
const { normalizeName } = await import("@private-stock/core");

if (path.resolve(db.name) !== path.join(DATA, "private-stock.db")) {
    throw new Error(`Refusing: the database opened is ${db.name}, not the audit one.`);
}

initializeDatabase(db);

/** The same library every run: a layout found broken once is found again. */
let seed = 7;
const random = (): number => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;

    return seed / 2_147_483_648;
};
const below = (n: number): number => Math.floor(random() * n);
const pick = <T,>(from: readonly T[]): T => from[below(from.length)]!;
const ago = (days: number): string =>
    new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 19).replace("T", " ");
const now = ago(0);

const statements = new Map<string, Database.Statement>();
const insert = (table: string, row: Record<string, string | number | null>): void => {
    const columns = Object.keys(row);
    const key = `${table}:${columns.join()}`;
    let statement = statements.get(key);

    if (!statement) {
        statement = db.prepare(
            `INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(", ")})
             VALUES (${columns.map((c) => `@${c}`).join(", ")})`
        );
        statements.set(key, statement);
    }

    statement.run(row);
};

const LONG_WORD = "Wolfeschlegelsteinhausenbergerdorffvoralternwarengewissenhaft";
const PERFORMERS = [
    "Marguerite Vanderbilt-Ashworth",
    "Al",
    LONG_WORD,
    "Hubert Blaine Wolfe the Younger of Saint-Germain-en-Laye",
    "Test Ada",
    "Test Bea",
    "Bartholomew Featherstonehaugh",
    "Wilhelmina Quartermaine",
    "Jo",
    "Maximiliana Konstantinopolitanskaya",
    "Test Cy",
    "Persephone Winterbottom",
    "Test Dot",
    "Ignatius Throckmorton",
    "Mystery Performer 14",
    "Mystery Performer 1482",
];
const SOURCES = [
    "Northwestern Amateur Cinematographers Collective",
    "BBC",
    "https://www.example-of-a-very-long-domain-name.test",
    "Uncle Wilfred's Super 8 Reels, 1962–1979 (digitised)",
];
const KEYWORDS = [
    "outdoors",
    "Interview",
    "slow-motion",
    "black and white",
    "supercalifragilisticexpialidocious",
    "Christmas at the lake house with everybody",
    "4K",
    "unsorted, needs another look before anything else happens to it",
    "test card",
    "colour bars",
    "low light",
    "handheld",
];
const TITLES = [
    "Counter 4x3",
    "IMG_20190714_183022_BURST001_COVER_TOP_edited_final_FINAL_v2(1)",
    "The long afternoon at the reservoir, with everybody, before the rain came in (part 2 of 7)",
    "a",
    "VID-20210903-WA0013",
    "northwestern.amateur.cinematographers.s04e11.1080p.web.h264-testpattern",
    `${LONG_WORD}${LONG_WORD}`,
    "Test card",
    "Mandelbrot zoom",
    "2014-08-21 14.33.07",
];

const password = randomBytes(18).toString("base64url");
const hash = await bcrypt.hash(password, 12);
const admin = randomUUID();
const email = "claude-audit@example.test";

const fill = db.transaction((): void => {
    const user = (id: string, address: string, name: string, scopes: string): void =>
        insert("User", {
            id,
            email: address,
            displayName: name,
            password: hash,
            scopes,
            updatedAt: now,
        });

    user(admin, email, "Claude (audit)", "admin,delete");
    user(
        randomUUID(),
        "maximiliana.konstantinopolitanskaya.the.second@a-long-mail-domain.example.test",
        "Maximiliana Konstantinopolitanskaya the Second",
        "delete"
    );
    user(randomUUID(), "al@example.test", "Al", "");

    insert("Invitation", {
        id: randomUUID(),
        code: randomBytes(16).toString("hex"),
        label: "For the cousins, before the reunion in August",
        maxUses: 12,
        createdById: admin,
    });

    const roots = [
        {
            id: randomUUID(),
            path: path.join(MEDIA, "library"),
            label: "Family videos 1998–2014 (copied from the old drive)",
            networkPath: "\\\\mediaserver\\Multimedia\\Family videos 1998-2014\\copied",
        },
        { id: randomUUID(), path: path.join(MEDIA, "phone"), label: "Phone", networkPath: null },
    ];

    for (const root of roots) {
        insert("MediaRoot", {
            ...root,
            enabled: 1,
            writable: 1,
            domain: DOMAIN,
            lastScanAt: now,
            updatedAt: now,
        });
        insert("Scan", {
            id: randomUUID(),
            rootId: root.id,
            state: "done",
            filesSeen: 18_204,
            filesAdded: 1_377,
            filesMoved: 212,
            startedAt: ago(1),
            finishedAt: now,
        });
    }

    // ── Tags ────────────────────────────────────────────────────────────────────────────────────

    const tag = (kind: string, name: string, extra: Record<string, string | number> = {}) => {
        const id = randomUUID();

        insert("Tag", {
            id,
            kind,
            name,
            nameNorm: normalizeName(name),
            domain: DOMAIN,
            createdById: admin,
            updatedAt: now,
            ...extra,
        });

        return id;
    };
    const performers = PERFORMERS.map((name, i) =>
        tag("performer", name, {
            ...(name.startsWith("Mystery") ? { unnamed: 1 } : {}),
            ...(i % 3 === 0
                ? { description: "Seen mostly at the lake house. ".repeat(1 + (i % 4)) }
                : {}),
        })
    );
    const makers = SOURCES.map((name) => tag("source", name));
    const keywords = KEYWORDS.map((name, i) =>
        tag("tag", name, i % 2 === 0 ? { ownerId: admin } : {})
    );

    // Enough more that the lists have a middle.
    for (let i = 0; i < 140; i += 1) {
        performers.push(tag("performer", `${pick(PERFORMERS).split(" ")[0]} ${i + 100}`));
        if (i < 60) keywords.push(tag("tag", `${pick(KEYWORDS)} ${i + 100}`));
    }

    performers.slice(0, 40).forEach((tagId, i) => {
        for (const name of [`${PERFORMERS[i % 14]} (${i})`, `alias${i}_${LONG_WORD}`].slice(
            0,
            i % 3
        )) {
            insert("TagAlias", {
                id: randomUUID(),
                tagId,
                name,
                nameNorm: normalizeName(name),
                createdById: admin,
            });
        }

        for (const keywordId of keywords.slice(0, i % 7)) {
            insert("TagKeyword", { tagId, keywordId, createdById: admin });
        }

        if (i % 2 === 0) {
            insert("TagLink", {
                tagId,
                url: `https://www.example.test/people/${normalizeName(LONG_WORD)}/profile?ref=${i}`,
                position: 0,
            });
        }

        insert("UserTag", {
            userId: admin,
            tagId,
            favorite: i % 3 === 0 ? 1 : null,
            favoritedAt: i % 3 === 0 ? now : null,
            honored: i % 6 === 0 ? 1 : null,
            honoredAt: i % 6 === 0 ? now : null,
            updatedAt: now,
        });
    });

    // ── Items ───────────────────────────────────────────────────────────────────────────────────

    interface Item {
        id: string;
        fileId: string;
        rootId: string;
        relPath: string;
        video: boolean;
        size: number;
        durationMs: number;
    }

    const items: Item[] = [];

    for (let i = 0; i < ITEMS; i += 1) {
        const video = i % 4 !== 3;
        const looks = pick(video ? videoArt : imageArt);
        const root = roots[i % 5 === 0 ? 1 : 0]!;
        const title = i < 40 ? TITLES[i % TITLES.length]! : `${pick(TITLES)} ${i}`;
        const folder =
            i % 3 === 0
                ? "Old computer/Desktop/New folder (2)/to sort/really this time"
                : `${2000 + (i % 24)}`;
        const relPath = `${folder}/${title} ${i}.${video ? "mp4" : "jpg"}`;
        const durationMs = pick([8_000, 61_000, 754_000, 3_905_000, 12_345_000]);
        const size = 1_000_000 + below(2_000_000_000);
        const id = randomUUID();
        const fileId = randomUUID();
        const added = ago(i / 20);

        insert("Media", {
            id,
            kind: video ? "video" : "image",
            title,
            durationMs: video ? durationMs : null,
            width: looks[0]!.mediaWidth,
            height: looks[0]!.mediaHeight,
            codec: video ? "h264" : null,
            container: video ? "mov,mp4,m4a,3gp,3g2,mj2" : null,
            bitrate: video ? 8_500_000 : null,
            fps: video ? 29.97 : null,
            videoProfile: video ? "High" : null,
            pixFmt: video ? "yuv420p" : null,
            audioCodec: video ? "aac" : null,
            audioChannels: video ? 2 : null,
            capturedAt: ago(400 + i),
            probedAt: added,
            addedAt: added,
            createdAt: added,
            updatedAt: added,
        });
        insert("MediaFile", {
            id: fileId,
            rootId: root.id,
            relPath,
            size,
            mtime: Date.now() - i * 1_000_000,
            quickHash: randomBytes(20).toString("hex"),
            firstSeenAt: added,
            lastSeenAt: now,
            updatedAt: now,
        });
        insert("MediaFileLink", { id: randomUUID(), mediaId: id, fileId });

        for (const { mediaId: _, mediaKind: __, mediaWidth: ___, mediaHeight: ____, ...row } of i <
        1_500
            ? looks
            : looks.filter((each) => each.kind === "cover")) {
            insert("Artifact", { ...row, id: randomUUID(), mediaId: id, generatedAt: added });
        }

        items.push({ id, fileId, rootId: root.id, relPath, video, size, durationMs });

        const carry = (tagId: string, userId: string | null = null): void =>
            insert("MediaTag", {
                id: randomUUID(),
                mediaId: id,
                tagId,
                userId,
                createdById: admin,
                source: "user",
                createdAt: added,
            });

        // The first items carry nobody: the queues below are about them.
        if (i >= 400) {
            carry(performers[Math.floor(performers.length * random() ** 3)]!);
            if (i % 4 === 0) carry(makers[i % 7 === 0 ? 0 : below(makers.length)]!);
        }

        // One keyword on nearly everything, for a five-digit count.
        if (i % 50 !== 0) carry(keywords[1]!);

        const other = 2 + below(keywords.length - 2);

        if (i % 3 === 0) carry(keywords[other]!, other < 12 && other % 2 === 0 ? admin : null);

        if (i % 2 === 0) {
            insert("UserMedia", {
                userId: admin,
                mediaId: id,
                rating: i % 6 === 0 ? 1 + below(5) : 4,
                ratedAt: added,
                favorite: i % 10 === 0 ? 1 : null,
                favoritedAt: i % 10 === 0 ? added : null,
                viewCount: below(30),
                lastViewedAt: ago(below(90)),
                watchedAt: i % 4 === 0 ? ago(below(90)) : null,
                note: i % 40 === 0 ? "Check the sound on this one before the reunion." : null,
                updatedAt: added,
            });
        }

        for (const stage of i < 1_500 ? ["cover", "sprite", "preview", "phash", "filehash"] : []) {
            insert("MediaStage", { mediaId: id, stage, version: 9, state: "done" });
        }

        const unreadable = i >= 300 && i < 330;

        insert("MediaStage", {
            mediaId: id,
            stage: "probe",
            version: 9,
            state: unreadable ? "failed" : "done",
            attempts: unreadable ? 5 : 0,
            detail: unreadable
                ? pick([
                      "ffprobe: moov atom not found",
                      "ffprobe exited with 1: Invalid data found when processing input",
                  ])
                : null,
        });
    }

    // Files that say a performer's name without being tagged: the line on their Organise page.
    for (const item of items.slice(100, 119)) {
        insert("MediaMention", { mediaId: item.id, tagId: performers[3]!, field: "filename" });
    }

    // Tags with one, two and three facts, which is what a new tag has.
    ["One photo", "Two facts", "Three facts and a long rating line"].forEach((name, i) => {
        const tagId = tag("tag", name);

        for (const item of items
            .filter((each) => each.video === i > 0)
            .slice(500, [501, 502, 542][i])) {
            insert("MediaTag", {
                id: randomUUID(),
                mediaId: item.id,
                tagId,
                createdById: admin,
                source: "user",
            });
            if (i === 2) {
                db.prepare(
                    `INSERT INTO "UserMedia" ("userId", "mediaId", "rating", "viewCount", "watchedAt", "lastViewedAt", "updatedAt")
                     VALUES (?, ?, 4, 3, ?, ?, ?)
                     ON CONFLICT DO UPDATE SET "rating" = 4, "viewCount" = 3, "watchedAt" = excluded."watchedAt"`
                ).run(admin, item.id, now, now, now);
            }
        }
    });

    const videos = items.filter((item) => item.video);
    const photos = items.filter((item) => !item.video);

    // ── Review: duplicates ──────────────────────────────────────────────────────────────────────

    for (let i = 0; i < 24; i += 1) {
        const from = i % 4 === 3 ? photos : videos;
        const members = from.slice(1_000 + i * 6, 1_000 + i * 6 + 2 + (i % 4));
        const groupId = randomUUID();

        insert("DupeGroup", {
            id: groupId,
            kind: i % 2 === 0 ? "exact" : "near",
            reviewed: i > 19 ? 1 : null,
            updatedAt: now,
        });

        for (const [n, member] of members.entries()) {
            insert("DupeMember", {
                id: randomUUID(),
                groupId,
                mediaId: member.id,
                distance: i % 2 === 0 ? 0 : n * 3,
            });
            db.prepare(`UPDATE "MediaFile" SET "contentHash" = ? WHERE "id" = ?`).run(
                i % 2 === 0 ? `same-${i}` : `each-${i}-${n}`,
                member.fileId
            );
        }
    }

    // ── Review: names read on screen ────────────────────────────────────────────────────────────

    const handles = [
        "example.test/marguerite_vanderbilt_ashworth_official",
        "photosite.test/adatest",
        `example.test/${LONG_WORD.toLowerCase()}`,
        "clips.test/bea-winterbottom",
    ];

    items.slice(0, 200).forEach((item, i) => {
        const performer = i % 14;
        const text = i % 2 === 0 ? handles[(i / 2) % handles.length]! : PERFORMERS[performer]!;
        const textNorm = text.toLowerCase();

        insert("MediaText", {
            id: randomUUID(),
            mediaId: item.id,
            text,
            textNorm,
            firstAtMs: item.video ? 4_000 : null,
            lastAtMs: item.video ? 7_000 : null,
            confidence: 0.91,
            occurrences: 4,
            stability: 0.8,
            boxX: 0.2,
            boxY: 0.7,
            boxW: 0.5,
            boxH: 0.08,
        });

        if (i % 2 === 1) {
            db.prepare(
                `INSERT INTO "OcrTagMatch" ("id", "textNorm", "tagId", "kind", "matchedText", "score", "pendingCount")
                 VALUES (?, ?, ?, ?, ?, ?, 1)
                 ON CONFLICT DO UPDATE SET "pendingCount" = "pendingCount" + 1`
            ).run(
                randomUUID(),
                textNorm,
                performers[performer],
                pick(["exact", "contains", "near"]),
                PERFORMERS[performer],
                0.93
            );
        }
    });

    // ── Review: faces ───────────────────────────────────────────────────────────────────────────

    const newPeople = Array.from({ length: 14 }, () => randomUUID());

    videos.slice(0, 280).forEach((item, i) => {
        const appearanceId = randomUUID();
        const faceIds = [0, 1, 2].slice(0, 1 + (i % 3)).map(() => randomUUID());
        const known = i % 2 === 0;

        insert("FaceAppearance", {
            id: appearanceId,
            mediaId: item.id,
            faceCount: faceIds.length,
            bestFaceId: faceIds[0]!,
            legible: 1,
            matchTagId: performers[known ? Math.floor((i / 280) * 12) : i % 12]!,
            score: known ? 0.45 + random() * 0.5 : 0.31,
            second: known ? 0.12 : 0.28,
            secondTagId: performers[(i + 3) % 12]!,
            bestFaceScore: known ? 0.6 : 0.3,
            newPersonId: known ? null : newPeople[Math.floor((i / 280) * newPeople.length)]!,
        });

        for (const [n, id] of faceIds.entries()) {
            insert("Face", {
                id,
                mediaId: item.id,
                vectorIndex: n,
                atMs: n * 2_000,
                x: 0.3,
                y: 0.2,
                w: 0.2,
                h: 0.35,
                eyes: 40,
                score: 0.93,
                appearanceId,
            });
        }

        if (i < 60) {
            insert("FaceDecision", {
                id: randomUUID(),
                actor: i % 3 === 0 ? "app" : "user",
                userId: i % 3 === 0 ? null : admin,
                verdict: pick(["is", "isNot", "notOnePerson", "later"]),
                tagId: performers[i % 16]!,
                surface: "suggestions",
                faceCount: 1 + below(4_000),
                itemCount: 1 + below(1_200),
                createdAt: ago(i),
            });
            insert("FaceAutoTag", {
                mediaId: item.id,
                tagId: performers[(i + 5) % 14]!,
                faceId: faceIds[0]!,
                score: 0.71,
                strongFaces: 3,
                state: "proposed",
                rule: 2,
            });
        }
    });

    // ── Review: same person ─────────────────────────────────────────────────────────────────────

    for (let i = 0; i < 12; i += 1) {
        const [a, b] = [performers[i]!, performers[i + 12]!];

        insert("SamePersonPair", {
            tagId: a,
            otherTagId: b,
            domain: DOMAIN,
            kind: (["faces", "noOwnFace", "onePerson", "names"] as const)[i % 4]!,
            rank: i,
            similarity: i % 4 === 0 ? 0.74 : null,
            items: 1_214 - i * 90,
            outOf: 1_377,
        });

        if (i > 7) {
            const [low, high] = [a, b].sort();

            insert("SamePersonDecision", {
                tagIdLow: low!,
                tagIdHigh: high!,
                state: i % 2 === 0 ? "later" : "different",
                items: 100,
                decidedByUserId: admin,
            });
        }
    }

    // ── Review: trash ───────────────────────────────────────────────────────────────────────────

    items.slice(6_000, 6_045).forEach((item, i) => {
        db.prepare(`UPDATE "MediaFile" SET "state" = 'trashed' WHERE "id" = ?`).run(item.fileId);
        insert("TrashEntry", {
            id: randomUUID(),
            mediaId: item.id,
            fileId: item.fileId,
            rootId: item.rootId,
            relPath: item.relPath,
            bytes: item.size,
            deletedById: admin,
            deletedAt: ago(i / 2),
            purgeAfter: ago(-30 + i / 2),
        });
    });

    // ── Clips, reels, playlists, views ──────────────────────────────────────────────────────────

    const clips = videos.slice(0, 160).map((item, i) => {
        const id = randomUUID();

        insert("Clip", {
            id,
            mediaId: item.id,
            userId: admin,
            startMs: 1_000,
            endMs: 1_000 + Math.min(item.durationMs - 1_000, 2_500 + i * 100),
            label: i % 3 === 0 ? null : TITLES[i % TITLES.length]!,
            rating: i % 2 === 0 ? 5 : null,
            updatedAt: now,
        });
        insert("ClipTag", { id: randomUUID(), clipId: id, tagId: performers[i % 12]! });

        return id;
    });

    const lists = [
        "Everything from the lake house, in the order it happened",
        "Short",
        LONG_WORD,
        ...Array.from({ length: 20 }, (_, i) => `List ${i + 1}`),
    ];

    lists.forEach((name, i) => {
        const playlistId = randomUUID();
        const reelId = randomUUID();
        const description =
            i % 2 === 0
                ? "A longer note about what is in here, and why it is in this order."
                : null;
        const common = { ownerId: admin, domain: DOMAIN, name, description, updatedAt: now };

        insert("Playlist", { id: playlistId, ...common, pinned: i < 4 ? 1 : null, position: i });
        insert("Reel", { id: reelId, ...common });
        insert("SavedFilter", {
            id: randomUUID(),
            userId: admin,
            domain: DOMAIN,
            name: `${name} (view)`,
            description,
            queryJson: JSON.stringify({ tags: [performers[i]!], minRating: 4 }),
            pinned: i < 3 ? 1 : null,
            position: i,
            updatedAt: now,
        });

        items
            .slice(i * 30, i * 30 + (i === 0 ? 300 : 12))
            .forEach((item, position) =>
                insert("PlaylistItem", { id: randomUUID(), playlistId, mediaId: item.id, position })
            );
        clips
            .slice(i, i + (i === 0 ? 40 : 6))
            .forEach((clipId, position) =>
                insert("ReelItem", { id: randomUUID(), reelId, clipId, position })
            );
    });

    // ── The rest of the admin pages ─────────────────────────────────────────────────────────────

    for (let i = 0; i < 80; i += 1) {
        const state = (["pending", "failed", "done"] as const)[i % 3]!;

        insert("Job", {
            id: randomUUID(),
            kind: pick(["probe", "transcode", "sprite", "ocr", "faces"]),
            mediaId: items[i]!.id,
            state,
            attempts: state === "failed" ? 3 : 0,
            lastError:
                state === "failed"
                    ? `ffmpeg exited with 1: ${MEDIA}\\${items[i]!.relPath}: Invalid data found`
                    : null,
            finishedAt: state === "pending" ? null : now,
            updatedAt: now,
        });
        insert("ErrorLog", {
            id: randomUUID(),
            requestId: randomUUID(),
            userId: admin,
            code: "INTERNAL_SERVER_ERROR",
            message: `Something failed while reading ${items[i]!.relPath}`,
            path: `/api/media/${items[i]!.id}/stream`,
            method: "GET",
            createdAt: ago(i / 4),
        });
        insert("TagBatch", {
            id: randomUUID(),
            userId: admin,
            summary: `Added ${pick(PERFORMERS)} to ${1 + below(4_000)} items`,
            mediaCount: 1 + below(4_000),
            domain: DOMAIN,
            createdAt: ago(i / 3),
        });
    }

    /** What the sweep opens where a route needs an id: the awkward ones, not the first ones. */
    const idOf = (name: string): string =>
        db.prepare(`SELECT "id" FROM "Tag" WHERE "name" = ?`).pluck().get(name) as string;

    writeFileSync(
        path.join(AUDIT, "account.json"),
        `${JSON.stringify(
            {
                email,
                password,
                domain: DOMAIN,
                tags: {
                    longWord: idOf(LONG_WORD),
                    longName: idOf(PERFORMERS[3]!),
                    short: idOf("Al"),
                    unnamed: idOf("Mystery Performer 1482"),
                    source: idOf(SOURCES[0]!),
                    url: idOf(SOURCES[2]!),
                    everywhere: idOf(KEYWORDS[1]!),
                    oneFact: idOf("One photo"),
                    threeFacts: idOf("Three facts and a long rating line"),
                },
                media: {
                    video: videos[900]!.id,
                    longTitle: items.find((item) => item.relPath.includes(LONG_WORD.repeat(2)))!.id,
                    photo: photos[100]!.id,
                },
                clip: clips[1],
                playlist: db
                    .prepare(`SELECT "id" FROM "Playlist" WHERE "position" = 0`)
                    .pluck()
                    .get(),
                reel: db.prepare(`SELECT "id" FROM "Reel" WHERE "name" = ?`).pluck().get(lists[0]),
                newPerson: newPeople[0],
            },
            null,
            4
        )}\n`,
        { mode: 0o600 }
    );
});

fill();
db.exec("ANALYZE");

const count = (table: string): number =>
    db.prepare(`SELECT count(*) FROM "${table}"`).pluck().get() as number;

console.log(
    `✓ Audit library: ${count("Media").toLocaleString()} items, ${count("Tag")} tags, ` +
        `${count("DupeGroup")} duplicate groups, ${count("TrashEntry")} in the trash`
);
