"use client";

import { useCallback, useEffect, useState } from "react";
import { Menu, type ActionIconProps } from "@mantine/core";

import { canHonor } from "@private-stock/core";

import { FavoriteToggle } from "@/components/FavoriteToggle";
import { HeartGlyph } from "@/components/media/Glyph";
import { useTagMarks } from "@/lib/api/tags";
import { isTypingTarget } from "@/lib/typingTarget";

/**
 * The heart on a tag, with the honors above it (§6 "Favourite tags", "Honors").
 *
 * An empty heart is one click, as it is on an item. A filled one on a kind that can be honored
 * opens a menu instead: bestow or rescind, or take the heart off. The extra click is meant --
 * clearing out keeps what a favorite performer is in, so losing a heart by a stray tap costs more
 * than a second press does. Every other kind toggles, as it always did.
 */

interface TagHeartProps {
    tagId: string;
    kind: string;
    name: string;
    /** The heart as the page's own answer has it. Honors are looked up (`useHonoredTags`). */
    stored: boolean;
    size?: ActionIconProps["size"];
    /** The heart itself, in pixels. */
    glyphSize?: number;
    /** Answers to `h`: one heart a page, where the page is about this tag. */
    shortcut?: boolean;
    /** Draws the menu beside the heart rather than in a portal, for a card that closes on a
     * press outside it. */
    inline?: boolean;
}

export const TagHeart: React.FC<TagHeartProps> = ({
    tagId,
    kind,
    name,
    stored,
    size,
    glyphSize,
    shortcut = false,
    inline = false,
}) => {
    const { favorite, honored, mark, burst } = useTagMarks(tagId, stored);
    const [open, setOpen] = useState(false);
    const hasMenu = canHonor(kind) && favorite;

    const press = useCallback(() => {
        if (hasMenu) setOpen((was) => !was);
        else mark({ favorite: !favorite });
    }, [hasMenu, favorite, mark]);

    // An effect because a key binding is a subscription to the window, not a fetch. It steps aside
    // for typing and for a held key, which would otherwise flicker the mark.
    useEffect(() => {
        if (!shortcut) return;

        const listener = (event: KeyboardEvent) => {
            if (
                event.key !== "h" ||
                event.repeat ||
                event.ctrlKey ||
                event.metaKey ||
                event.altKey ||
                isTypingTarget(event.target)
            ) {
                return;
            }

            event.preventDefault();
            press();
        };

        window.addEventListener("keydown", listener);

        return () => window.removeEventListener("keydown", listener);
    }, [shortcut, press]);

    const heart = (
        <FavoriteToggle
            favorite={favorite}
            honored={honored}
            menu={hasMenu}
            onToggle={press}
            burst={burst}
            shortcut={shortcut}
            size={size}
            glyphSize={glyphSize}
            subject={name}
        />
    );

    if (!canHonor(kind)) return heart;

    return (
        <Menu
            opened={open && hasMenu}
            onClose={() => setOpen(false)}
            position="bottom-end"
            withinPortal={!inline}
        >
            {heart}
            <Menu.Dropdown>
                <Menu.Item
                    leftSection={<HeartGlyph size={18} mark={honored ? "favorite" : "honored"} />}
                    styles={{ itemSection: { color: "var(--mantine-color-oxblood-5)" } }}
                    onClick={() => mark({ honored: !honored })}
                >
                    {honored ? "Rescind honours" : "Bestow honours"}
                </Menu.Item>
                <Menu.Item
                    leftSection={<HeartGlyph size={18} mark="none" />}
                    onClick={() => mark({ favorite: false })}
                >
                    Remove from favourites
                </Menu.Item>
            </Menu.Dropdown>
        </Menu>
    );
};
