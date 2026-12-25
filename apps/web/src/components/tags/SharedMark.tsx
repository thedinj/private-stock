"use client";

import { Tooltip } from "@mantine/core";

import { allowsPrivate } from "@private-stock/core";

import { PeopleGlyph } from "@/components/media/Glyph";

import classes from "./SharedMark.module.scss";

/**
 * Whether a tag is one to mark as shared (§6 "One keyword box"): a keyword that is the library's.
 *
 * A private one is the ordinary case and goes unmarked, and a performer or a source is always the
 * library's, so the mark on every one of them would tell nothing apart.
 */
export const isSharedKeyword = (kind: string, isPrivate: boolean | undefined): boolean =>
    allowsPrivate(kind) && isPrivate === false;

/** The same mark for a filter chip, which has a name and a tooltip of its own (`TriChip`). */
export const sharedChipMark = (kind: string, isPrivate: boolean | undefined) =>
    isSharedKeyword(kind, isPrivate)
        ? {
              said: "shared",
              display: (
                  <span className={classes.mark} aria-hidden>
                      <PeopleGlyph size={12} />
                  </span>
              ),
          }
        : undefined;

/** Beside a shared keyword's name, wherever a keyword is listed. Nothing on any other tag. */
export const SharedMark: React.FC<{ kind: string; isPrivate: boolean | undefined }> = ({
    kind,
    isPrivate,
}) =>
    isSharedKeyword(kind, isPrivate) ? (
        <Tooltip label="Shared: everyone sees this keyword" withinPortal>
            <span className={classes.mark} role="img" aria-label="shared">
                <PeopleGlyph size={14} />
            </span>
        </Tooltip>
    ) : null;
