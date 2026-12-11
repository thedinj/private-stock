"use client";

import Link from "next/link";
import { Button, Group } from "@mantine/core";

import type { MediaTag } from "@private-stock/core";

import { ViewerKeyTip } from "@/components/KeyTip";
import { TOUCH_TARGET } from "@/theme";

import { TagKindGlyph } from "./tags/TagKindGlyph";
import { TagPeek } from "./tags/TagPeek";

import classes from "./CastItemRow.module.scss";

/**
 * The item itself, at the head of the TV's remote while casting (§11): its title, the glasses
 * and the heart, who is in it, and the way to tag it.
 *
 * The remote because it is docked: the film's frames stand between the top of the page and the
 * row under the stage, and on a long film that row was a long scroll away. The row and the boxes
 * below it are unchanged; this is the part of them wanted while something plays.
 *
 * A performer goes where their tile goes -- their page, or their peek card after a rest or a
 * long press (§6).
 */

interface CastItemRowProps {
    title: string;
    /** The glasses and the heart, as the page saves them. */
    judge: React.ReactNode;
    performers: MediaTag[];
    onTag: () => void;
}

/** Past this they are counted: a remote is not a cast list. */
const FACES_SHOWN = 3;

export const CastItemRow: React.FC<CastItemRowProps> = ({ title, judge, performers, onTag }) => {
    const more = performers.length - FACES_SHOWN;

    return (
        <div className={classes.row} data-cast-item>
            <div className={classes.title} title={title}>
                {title}
            </div>

            {performers.length > 0 && (
                <Group
                    gap="xs"
                    wrap="nowrap"
                    className={classes.people}
                    data-count={performers.length}
                >
                    {performers.slice(0, FACES_SHOWN).map((tag) => (
                        <TagPeek key={tag.tagId} tagId={tag.tagId}>
                            <Link
                                href={`/tags/${encodeURIComponent(tag.tagId)}`}
                                prefetch={false}
                                className={classes.person}
                                aria-label={tag.name}
                            >
                                <span className={classes.face}>
                                    {tag.picture ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={tag.picture.smallUrl} alt="" decoding="async" />
                                    ) : (
                                        <TagKindGlyph kind="performer" size={18} />
                                    )}
                                </span>
                                <span className={classes.name}>{tag.name}</span>
                            </Link>
                        </TagPeek>
                    ))}
                    {more > 0 && (
                        <span
                            className={classes.more}
                            title={performers
                                .slice(FACES_SHOWN)
                                .map((tag) => tag.name)
                                .join(", ")}
                        >
                            +{more}
                        </span>
                    )}
                </Group>
            )}

            <div className={classes.judge}>{judge}</div>

            <ViewerKeyTip action="anyTag" label="Tag this item">
                <Button
                    variant="light"
                    color="brass"
                    h={TOUCH_TARGET}
                    px="sm"
                    className={classes.tag}
                    leftSection={<TagKindGlyph kind="tag" size={18} />}
                    onClick={onTag}
                >
                    Tag…
                </Button>
            </ViewerKeyTip>
        </div>
    );
};
