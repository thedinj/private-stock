"use client";

import { Button, Menu, Tabs } from "@mantine/core";

import { CheckGlyph } from "@/components/media/Glyph";
import type { LibraryView } from "@/lib/libraryQuery";

import classes from "./KindTabs.module.scss";

/**
 * Which shelf of the library you are on: Videos, Photos, or both (§14e).
 *
 * **Tabs, directly under the title, and the first thing on the page.** Most sessions are spent
 * in one kind or the other, and the kind used to be one grey segmented control among eleven
 * controls of equal weight, sliding sideways whenever the buttons beside it came and went -- and
 * on a phone it was inside the filter drawer, two taps deep, for the choice made first and most
 * often. Tabs say "which shelf" in the vocabulary everybody already reads, never move, and
 * separate choosing a shelf from narrowing within it, which is the distinction `clearFilters`
 * already draws.
 *
 * **Clips and Stills sit between the two and All** (§14e "What a kind is", 2026-11-08): your own
 * spans and your own stills.
 *
 * **All comes last.** The mixed view is still wanted -- a search across both, a showcase of
 * everything -- but it is not where anybody starts, and giving it equal weight made it read as
 * the default.
 *
 * **No counts** (§20 "Counts nobody acts on"). Each tab used to carry the current filter's count
 * of its kind: one more exact count per kind per filter, refetched by every rating, favourite and
 * review mark, for numbers nobody acted on -- and on the NAS an exact count over a short search
 * prefix was one of the dearest statements the app ran.
 */

const KINDS: { value: LibraryView["kind"]; label: string }[] = [
    { value: "video", label: "Videos" },
    { value: "image", label: "Photos" },
    { value: "clip", label: "Clips" },
    { value: "capture", label: "Stills" },
    { value: "all", label: "All" },
];

interface KindTabsProps {
    view: LibraryView;
    onChange: (kind: LibraryView["kind"]) => void;
    /** A phone: the tabs share the width equally and stand tall enough for a thumb. */
    touch: boolean;
    /** The first thing in the working row on a wide screen, rather than a row of their own. */
    inline?: boolean;
}

export const KindTabs: React.FC<KindTabsProps> = ({ view, onChange, touch, inline = false }) => (
    <Tabs
        value={view.kind}
        onChange={(value) => value && onChange(value as LibraryView["kind"])}
        color="brass"
        // A tab switch is a navigation of this page, not a panel swap: there are no
        // `Tabs.Panel`s, and the grid below is what changes.
        activateTabWithKeyboard
        // Five shelves do not fit every phone's width, and wrapping left All alone on a
        // second row: one row that scrolls sideways instead.
        styles={
            touch
                ? {
                      list: { flexWrap: "nowrap", overflowX: "auto", scrollbarWidth: "none" },
                      tab: { height: "2.75rem", flex: "none" },
                  }
                : undefined
        }
        classNames={
            inline
                ? { root: classes.inlineRoot, list: classes.inlineList, tab: classes.inlineTab }
                : undefined
        }
    >
        <Tabs.List>
            {KINDS.map(({ value, label }) => (
                <Tabs.Tab key={value} value={value}>
                    {label}
                </Tabs.Tab>
            ))}
        </Tabs.List>
    </Tabs>
);

/** The same five shelves as a menu, where a narrow window's working row has no room for tabs. */
export const KindMenu: React.FC<Pick<KindTabsProps, "view" | "onChange">> = ({
    view,
    onChange,
}) => (
    <Menu position="bottom-start" withinPortal>
        <Menu.Target>
            <Button variant="subtle" color="gray" px="xs" rightSection={<span aria-hidden>▾</span>}>
                {KINDS.find(({ value }) => value === view.kind)?.label}
            </Button>
        </Menu.Target>
        <Menu.Dropdown>
            {KINDS.map(({ value, label }) => (
                <Menu.Item
                    key={value}
                    onClick={() => onChange(value)}
                    aria-current={value === view.kind || undefined}
                    rightSection={value === view.kind ? <CheckGlyph size={14} /> : null}
                >
                    {label}
                </Menu.Item>
            ))}
        </Menu.Dropdown>
    </Menu>
);
