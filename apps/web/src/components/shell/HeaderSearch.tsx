"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
    ActionIcon,
    CloseButton,
    Combobox,
    Group,
    Kbd,
    Stack,
    Text,
    TextInput,
    useCombobox,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";

import { describedKinds, type Tag } from "@private-stock/core";

import { CloseGlyph, SearchGlyph } from "@/components/media/Glyph";
import { TAG_SEARCH_DEBOUNCE_MS, useTagSearchAll } from "@/lib/api/tags";
import { facetLabel, facetLabelPlural } from "@/lib/facetLabels";
import { libraryViewAt, searchHref, searchScope, widerSearchHref } from "@/lib/headerSearch";
import { matchesName } from "@/lib/matchesName";
import { isTypingTarget } from "@/lib/typingTarget";

import { useDestinations } from "./appSections";
import classes from "./HeaderSearch.module.scss";

/**
 * The header search (§14 "The header search"): the app's one search box.
 *
 * Typing offers what goes by that name -- performers, sources, keywords, pages, views, playlists
 * -- and picking one goes there. **Enter searches the items**: the view on screen in the library,
 * the whole library from anywhere else, and the box says which.
 *
 * In the library the box holds the search in force, read from the address. What is typed is a
 * draft beside it until Enter, so nothing on the page moves while somebody edits, and leaving the
 * box puts the search in force back.
 *
 * On a phone it is an icon that opens the box over the whole header, because the header has no
 * width to spare for a field that is used now and then.
 */

/** Shown of each kind of name; a longer list ends in a row that opens the whole of it. */
const NAME_LIMIT = 5;

/** The kinds of name offered, and the page that lists each. */
const NAME_KINDS = [
    { kind: "performer", href: "/tags/performers" },
    { kind: "source", href: "/tags/sources" },
    { kind: "tag", href: "/tags/keywords" },
];

/** Places are few and named, so past this the name wants another letter. */
const PLACE_LIMIT = 6;

/** "340 · 12 performers": the items a tag is on, and for a keyword those it describes (§6). */
const reachOf = (tag: Tag): string => {
    const described = describedKinds.flatMap((kind) => {
        const count = tag.describes?.[kind] ?? 0;
        const noun = (count === 1 ? facetLabel(kind) : facetLabelPlural(kind)).toLowerCase();

        return count === 0 ? [] : [`${count.toLocaleString()} ${noun}`];
    });
    const items = tag.mediaCount ?? 0;

    return [
        ...(items > 0 || described.length === 0 ? [items.toLocaleString()] : []),
        ...described,
    ].join(" · ");
};

/** The pages offered before anything is typed: a phone's viewer has no other menu. */
const START_KEYS = [
    "/",
    "library",
    "last",
    "collections",
    "stills",
    "clips",
    "reels",
    "performers",
    "sources",
    "keywords",
    "insights",
    "review",
];

interface HeaderSearchProps {
    /** The phone layout: an icon that opens the box over the header. */
    compact: boolean;
}

export const HeaderSearch: React.FC<HeaderSearchProps> = ({ compact }) => {
    const router = useRouter();
    const pathname = usePathname();
    const params = useSearchParams();
    const destinations = useDestinations();
    const [focused, setFocused] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const overlayRef = useRef<HTMLDivElement>(null);
    const combobox = useCombobox({
        onDropdownClose: () => combobox.resetSelectedOption(),
    });

    /** The library view on screen, or null on any other page. */
    const view = libraryViewAt(pathname, new URLSearchParams(params.toString()));
    const address = `${pathname}?${params.toString()}`;

    /** What is being typed, or null while the box only shows the search in force. */
    const [draft, setDraft] = useState<string | null>(null);
    /** Words just sent, shown until the address carries them, or the old ones flash back. */
    const [sent, setSent] = useState<string | null>(null);
    const text = draft ?? sent ?? view?.search ?? "";
    const typed = (draft ?? "").trim();

    useEffect(() => setSent(null), [address]);

    /**
     * Names of every kind, in one request (`/api/tags/search`). Nothing is asked until the box is
     * in use and something is typed: every page carries this box, and no page should pay for it
     * unasked.
     */
    const [debounced] = useDebouncedValue(typed, TAG_SEARCH_DEBOUNCE_MS);
    const { data, isPlaceholderData } = useTagSearchAll(debounced, focused);

    /**
     * Whether the names on screen belong to this search. The previous answer stays up between
     * keystrokes, which is right within one search and wrong across two: a finished search's names
     * would show under the first letter of the next.
     */
    const [live, setLive] = useState(false);
    const answered = data !== undefined && !isPlaceholderData && debounced === typed;

    useEffect(() => {
        if (typed === "") setLive(false);
        else if (answered) setLive(true);
    }, [answered, typed]);

    /**
     * Close spellings only when nothing of any kind matched as typed. Keywords are two systems in
     * one list, yours first, as their page has them.
     */
    const answers = typed !== "" && (live || answered) ? (data?.groups ?? []) : [];
    const near = !answers.some((group) => !group.near && group.tags.length > 0);
    const names = NAME_KINDS.map(({ kind, href }) => {
        const tags: Tag[] = answers
            .filter((group) => group.kind === kind && Boolean(group.near) === near)
            .sort((a, b) => Number(b.scope === "private") - Number(a.scope === "private"))
            .flatMap((group) => group.tags);

        return {
            kind,
            label: facetLabelPlural(kind),
            tags: tags.slice(0, NAME_LIMIT),
            all:
                !near && tags.length > NAME_LIMIT
                    ? `${href}?${new URLSearchParams({ q: typed }).toString()}`
                    : null,
        };
    }).filter((group) => group.tags.length > 0);

    const places =
        typed === ""
            ? destinations.filter((place) => START_KEYS.includes(place.key))
            : destinations.filter((place) => matchesName(place.label, typed)).slice(0, PLACE_LIMIT);

    const wider = widerSearchHref(view, text);

    useEffect(() => {
        // Open for as long as the box is in use: its last line says what Enter will search.
        if (focused) combobox.openDropdown();
        else combobox.closeDropdown();
        // `combobox` is a new object every render; what decides is the focus.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focused]);

    const focusBox = () => {
        // After the expanding box has rendered, on a phone.
        window.requestAnimationFrame(() => inputRef.current?.focus());
    };

    /** Leaves the box, with the search in force back in it. */
    const finish = () => {
        setDraft(null);
        combobox.closeDropdown();
        inputRef.current?.blur();
        setExpanded(false);
    };

    /** A search is a step of its own, so Back undoes it; asked again as it stands, it is not. */
    const search = (href: string, words: string) => {
        if (href !== `/?${params.toString()}` || pathname !== "/") {
            setSent(words.trim());
            router.push(href);
        }
        finish();
    };

    const submit = (words: string) => {
        const href = searchHref(view, words);

        if (href === null) finish();
        else search(href, words);
    };

    /** A press that brings the focus selects the words, as the keyboard's way in does. */
    const arriving = useRef(false);

    /**
     * `/` puts you in the box from anywhere (§14 "Hotkeys"), unless you are typing somewhere
     * already or a dialogue has the page -- the box is behind it, and focus would leave the
     * dialogue for something you cannot see.
     */
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
            if (isTypingTarget(event.target)) return;
            if (document.querySelector('[aria-modal="true"]')) return;

            event.preventDefault();
            setExpanded(true);
            focusBox();
        };

        window.addEventListener("keydown", onKey);

        return () => window.removeEventListener("keydown", onKey);
    }, []);

    const box = (
        <Combobox
            store={combobox}
            withinPortal
            position="bottom-start"
            // A place's value is its address; a tag's is its id.
            onOptionSubmit={(value) => {
                if (value === wider) {
                    search(value, text);
                    return;
                }
                router.push(value.startsWith("/") ? value : `/tags/${encodeURIComponent(value)}`);
                finish();
            }}
        >
            <Combobox.Target>
                <TextInput
                    ref={inputRef}
                    classNames={{ root: classes.box, input: classes.input }}
                    value={text}
                    placeholder={`Search ${searchScope(view)}`}
                    aria-label={`Search ${searchScope(view)}`}
                    leftSection={<SearchGlyph size={18} />}
                    leftSectionWidth={44}
                    leftSectionPointerEvents="none"
                    rightSection={
                        compact ? (
                            <ActionIcon
                                variant="subtle"
                                color="gray"
                                aria-label="Close search"
                                onClick={finish}
                            >
                                <CloseGlyph size={16} />
                            </ActionIcon>
                        ) : text !== "" ? (
                            <CloseButton
                                aria-label={view?.search ? "End the search" : "Clear the box"}
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => {
                                    if (view?.search) {
                                        submit("");
                                        return;
                                    }
                                    setDraft("");
                                    inputRef.current?.focus();
                                }}
                            />
                        ) : !focused ? (
                            <Kbd className={classes.hint}>/</Kbd>
                        ) : null
                    }
                    rightSectionPointerEvents={compact || text !== "" ? "all" : "none"}
                    enterKeyHint="search"
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => {
                        setDraft(event.currentTarget.value);
                        combobox.resetSelectedOption();
                    }}
                    onFocus={(event) => {
                        setFocused(true);
                        event.currentTarget.select();
                    }}
                    onMouseDown={(event) => {
                        arriving.current = document.activeElement !== event.currentTarget;
                    }}
                    onClick={(event) => {
                        const { selectionStart, selectionEnd } = event.currentTarget;

                        // The press put a caret where it landed; a drag chose its own words.
                        if (arriving.current && selectionStart === selectionEnd) {
                            event.currentTarget.select();
                        }
                        arriving.current = false;
                    }}
                    onBlur={(event) => {
                        // Another window took the focus and will give it back: still typing.
                        if (document.activeElement === event.currentTarget) return;

                        setFocused(false);

                        // Not for a tap on the box's own close button, which does this itself.
                        const next = event.relatedTarget;

                        if (next instanceof Node && overlayRef.current?.contains(next)) return;

                        setDraft(null);
                        setExpanded(false);
                    }}
                    onKeyDown={(event) => {
                        if (event.key === "Escape") {
                            finish();
                            return;
                        }
                        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                        // A row picked with the arrows is the combobox's to open.
                        if (combobox.dropdownOpened && combobox.getSelectedOptionIndex() !== -1) {
                            return;
                        }

                        event.preventDefault();
                        submit(text);
                    }}
                />
            </Combobox.Target>

            <Combobox.Dropdown className={classes.dropdown}>
                <Combobox.Options>
                    {wider !== null && (
                        <Combobox.Option value={wider} className={classes.place}>
                            <Text size="sm" truncate>
                                Search “{text.trim()}” without these filters
                            </Text>
                        </Combobox.Option>
                    )}
                    {names.map((group) => (
                        <Combobox.Group
                            key={group.kind}
                            label={near ? `${group.label}, spelled like it` : group.label}
                        >
                            {group.tags.map((tag) => (
                                <Combobox.Option key={tag.id} value={tag.id}>
                                    <Group gap="sm" wrap="nowrap" miw={0}>
                                        {tag.picture?.smallUrl && (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img
                                                src={tag.picture.smallUrl}
                                                alt=""
                                                className={classes.picture}
                                                data-portrait={
                                                    tag.kind === "performer" || undefined
                                                }
                                                loading="lazy"
                                                decoding="async"
                                            />
                                        )}
                                        <Stack gap={0} miw={0} style={{ flex: 1 }}>
                                            <Text size="sm" truncate>
                                                {tag.name}
                                            </Text>
                                            {tag.aliases && tag.aliases.length > 0 && (
                                                <Text size="xs" c="dimmed" truncate>
                                                    aka {tag.aliases.join(", ")}
                                                </Text>
                                            )}
                                        </Stack>
                                        {tag.private && (
                                            <Text size="xs" c="dimmed" style={{ flex: "none" }}>
                                                yours
                                            </Text>
                                        )}
                                        <Text size="xs" c="dimmed" style={{ flex: "none" }}>
                                            {reachOf(tag)}
                                        </Text>
                                    </Group>
                                </Combobox.Option>
                            ))}
                            {group.all !== null && (
                                <Combobox.Option value={group.all} className={classes.place}>
                                    <Text size="sm" c="dimmed" truncate>
                                        All {group.label.toLowerCase()} matching “{typed}”
                                    </Text>
                                </Combobox.Option>
                            )}
                        </Combobox.Group>
                    ))}
                    {places.length > 0 && (
                        <Combobox.Group label="Go to">
                            {places.map((place) => (
                                <Combobox.Option
                                    key={place.key}
                                    value={place.href}
                                    className={classes.place}
                                >
                                    <Group gap="sm" wrap="nowrap" miw={0}>
                                        <Text span c="dimmed" display="inline-flex">
                                            <place.Glyph size={16} />
                                        </Text>
                                        <Text size="sm" truncate>
                                            {place.label}
                                        </Text>
                                        {place.detail && (
                                            <Text size="xs" c="dimmed" truncate>
                                                {place.detail}
                                            </Text>
                                        )}
                                    </Group>
                                </Combobox.Option>
                            ))}
                        </Combobox.Group>
                    )}
                </Combobox.Options>
                {(text.trim() !== "" || view?.search) && (
                    <Combobox.Footer className={classes.footer}>
                        <Text size="xs" c="dimmed">
                            <Kbd size="xs">Enter</Kbd>{" "}
                            {text.trim() === ""
                                ? "ends the search"
                                : `searches ${searchScope(view)}`}
                        </Text>
                    </Combobox.Footer>
                )}
            </Combobox.Dropdown>
        </Combobox>
    );

    if (!compact) return <div className={classes.wide}>{box}</div>;

    return (
        <>
            <ActionIcon
                variant="subtle"
                color="gray"
                size={44}
                aria-label="Search"
                onClick={() => {
                    setExpanded(true);
                    focusBox();
                }}
            >
                <SearchGlyph size={20} />
            </ActionIcon>
            {expanded && (
                <div ref={overlayRef} className={classes.overlay}>
                    {box}
                </div>
            )}
        </>
    );
};
