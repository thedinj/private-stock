"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
    ActionIcon,
    Alert,
    Anchor,
    Box,
    Button,
    Center,
    Divider,
    Drawer,
    Group,
    Kbd,
    Loader,
    Modal,
    Popover,
    Radio,
    ScrollArea,
    Stack,
    Text,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import {
    searchesAnyName,
    tagLinksShown,
    webSearchUrl,
    type Tag,
    type WebSearchEngine,
} from "@private-stock/core";

import { KeyTip } from "@/components/KeyTip";
import { GlobeGlyph } from "@/components/media/Glyph";
import { useAuth } from "@/lib/api/AuthProvider";
import { useTagPeek } from "@/lib/api/tags";
import { useWebSearches } from "@/lib/api/webSearches";
import { isTypingTarget } from "@/lib/typingTarget";
import { today } from "@/lib/useTagSeed";

/**
 * Searching the web for a tag (§6): pick a name, pick a site, and the browser opens it. The
 * tag's own links come first (§6 "A tag's links").
 *
 * `WebSearchButton` drops the panel from the tag page's button. `WebSearchSheet` is the same panel
 * with nothing to hang from, and `WebSearchDialog` is that sheet for a tag known only by its id.
 */

type Subject = Pick<Tag, "name" | "kind" | "aliases" | "links" | "unnamed">;

/** What the panel is called, and what opens it: a tag with links has more here than searches. */
export const webSearchTitle = (subject?: Pick<Tag, "links">): string =>
    subject?.links?.length ? "Links and web search" : "Search the web";

const ANY = "any";
const TOUCH_HEIGHT = "2.75rem";

const forKind = (engines: WebSearchEngine[], kind: string): WebSearchEngine[] =>
    engines.filter((engine) => engine.kinds.some((each) => each === kind));

/** Whether there is anywhere to search for a tag of this facet; any facet, where it is not known. */
export const useWebSearchAvailable = (kind: string | undefined): boolean => {
    const { data = [] } = useWebSearches();

    return (kind === undefined ? data : forKind(data, kind)).length > 0;
};

/**
 * Open every address, and count those the browser blocked. Opened blank and cut loose first:
 * `noopener` would make `window.open` answer null whether it was blocked or not.
 */
export const openAll = (urls: string[]): number =>
    urls.filter((url) => {
        const tab = window.open("about:blank", "_blank");
        if (!tab) return true;

        tab.opener = null;
        tab.location.replace(url);

        return false;
    }).length;

/**
 * Opening a site leaves the panel up, so several can be tried in turn; it closes when dismissed.
 * `onLeave` is for the one link that goes to another page of the app.
 */
const WebSearchPanel: React.FC<{ subject: Subject; onLeave: () => void }> = ({
    subject,
    onLeave,
}) => {
    const { hasScope } = useAuth();
    const { data = [], isLoading } = useWebSearches();
    const mouse = useMediaQuery("(pointer: fine)") ?? false;
    const [choice, setChoice] = useState("0");
    const [blocked, setBlocked] = useState(0);
    const panel = useRef<HTMLDivElement>(null);

    // For Enter, which opens the first: a dialogue that opened before the tag had loaded has
    // already given the focus to its own close button. Once only, but not before there is a first:
    // the sites may still be loading, and the focus trap has then settled on "Edit engines…".
    const placed = useRef(false);
    useEffect(() => {
        if (placed.current) return;

        const first = panel.current?.querySelector<HTMLElement>("[data-autofocus]");
        if (!first) return;

        placed.current = true;
        first.focus({ preventScroll: true });
    }, [isLoading]);

    const own = tagLinksShown(subject.links ?? []);
    const names = [subject.name, ...(subject.aliases ?? [])];
    const several = names.length > 1;
    // Nobody finds a mystery performer by their label (§6): only their own links.
    const engines = subject.unnamed ? [] : forKind(data, subject.kind);
    const asked = choice === ANY ? names : [names[Number(choice)] ?? subject.name];
    const links = engines.flatMap((engine, index) => {
        const url = webSearchUrl(engine, asked);

        return url ? [{ key: index, name: engine.name, url }] : [];
    });
    /** The whole row is the label, so a thumb has all of it to land on. */
    const radio = mouse
        ? undefined
        : {
              body: { alignItems: "center" },
              labelWrapper: { flex: 1 },
              label: { display: "flex", alignItems: "center", minHeight: TOUCH_HEIGHT },
          };
    const offersAll = mouse && links.length > 1;

    const pressDigit = (event: KeyboardEvent): void => {
        if (!/^[0-9]$/.test(event.key) || isTypingTarget(event.target)) return;
        if (event.ctrlKey || event.metaKey || event.altKey) return;

        // Every digit, a site's or not: on the item's page behind, one is a rating.
        event.stopPropagation();
        event.preventDefault();

        const link = links[Number(event.key) - 1];
        if (link && !event.repeat) window.open(link.url, "_blank", "noopener,noreferrer");
    };
    const onDigit = useRef(pressDigit);
    onDigit.current = pressDigit;

    /**
     * The digits work while the panel is open, wherever the focus is. Coming back from a site with
     * a press on the panel's edge puts it on the box around these rows, out of their hearing.
     *
     * On `document`, not `window`: the cellar's rack takes its PIN's digits on `window` and stops
     * them there, and one of those must not open a site.
     */
    useEffect(() => {
        const listener = (event: KeyboardEvent): void => onDigit.current(event);

        document.addEventListener("keydown", listener, { capture: true });

        return () => document.removeEventListener("keydown", listener, { capture: true });
    }, []);

    return (
        <Stack
            ref={panel}
            gap="xs"
            // The page behind has keys of its own.
            onKeyDown={(event) => {
                if (event.key !== "Escape") event.stopPropagation();
            }}
        >
            {/* No digits: those are the search sites', and stay the same from tag to tag. Enter
                opens the first. */}
            {own.length > 0 && (
                <>
                    {/* Not a ScrollArea, which grows to a long address. The padding is room for the
                        focus outline, which the overflow would clip. */}
                    <Box mah={220} m={-3} p={3} style={{ overflowY: "auto" }}>
                        <Stack gap={4}>
                            {own.map(({ url, label }, index) => (
                                <Button
                                    key={url}
                                    component="a"
                                    href={url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    variant="light"
                                    justify="space-between"
                                    h={mouse ? undefined : TOUCH_HEIGHT}
                                    title={url}
                                    data-autofocus={index === 0 || undefined}
                                    rightSection="↗"
                                >
                                    <Text span inherit truncate>
                                        {label}
                                    </Text>
                                </Button>
                            ))}
                        </Stack>
                    </Box>
                    {(isLoading || engines.length > 0) && <Divider />}
                </>
            )}

            {several && engines.length > 0 && (
                <>
                    <Radio.Group label="Search as" value={choice} onChange={setChoice}>
                        <ScrollArea.Autosize mah={220} mt={6}>
                            <Stack gap={mouse ? 6 : 0}>
                                {names.map((name, index) => (
                                    <Radio
                                        key={index}
                                        value={String(index)}
                                        label={name}
                                        styles={radio}
                                    />
                                ))}
                                {engines.some(searchesAnyName) && (
                                    <Radio value={ANY} label="Any of them" styles={radio} />
                                )}
                            </Stack>
                        </ScrollArea.Autosize>
                    </Radio.Group>
                    <Divider />
                </>
            )}

            {links.map(({ key, name, url }, index) => (
                <Button
                    key={key}
                    component="a"
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    variant="subtle"
                    justify="space-between"
                    h={mouse ? undefined : TOUCH_HEIGHT}
                    data-autofocus={(own.length === 0 && index === 0) || undefined}
                    rightSection={mouse && index < 9 ? <Kbd size="xs">{index + 1}</Kbd> : "↗"}
                >
                    {name}
                </Button>
            ))}

            {links.length === 0 &&
                (isLoading ? (
                    <Center>
                        <Loader size="sm" color="brass" />
                    </Center>
                ) : engines.length > 0 ? (
                    <Text size="sm" c="dimmed">
                        No search engine can look for that.
                    </Text>
                ) : (
                    own.length === 0 && (
                        <Text size="sm" c="dimmed">
                            No search engines for this kind of tag yet.
                        </Text>
                    )
                ))}

            {blocked > 0 && (
                <Alert color="brass" variant="light">
                    The browser blocked {blocked} {blocked === 1 ? "tab" : "tabs"}. Allow pop-ups
                    for this site to open them all.
                </Alert>
            )}

            {(offersAll || hasScope("admin")) && (
                <>
                    <Divider />
                    <Group justify="space-between" gap="xs">
                        {offersAll && (
                            <Button
                                size="xs"
                                variant="default"
                                onClick={() => setBlocked(openAll(links.map(({ url }) => url)))}
                            >
                                Open all {links.length}
                            </Button>
                        )}
                        {hasScope("admin") && (
                            <Anchor
                                component={Link}
                                href="/admin/household#web-searches"
                                prefetch={false}
                                size="xs"
                                ml="auto"
                                onClick={onLeave}
                            >
                                Edit engines…
                            </Anchor>
                        )}
                    </Group>
                </>
            )}
        </Stack>
    );
};

/** The tag page's button, with the panel under it. Opened from outside too, by the page's key. */
export const WebSearchButton: React.FC<{
    subject: Subject;
    opened: boolean;
    onChange: (opened: boolean) => void;
}> = ({ subject, opened, onChange }) => {
    // Asked for with the button, not the panel, so the digits have their sites as it opens.
    useWebSearches();

    return (
        <Popover
            opened={opened}
            onChange={onChange}
            position="bottom-start"
            shadow="md"
            width={300}
            withinPortal
            trapFocus
            returnFocus
        >
            {/* The box takes the popover's ref, which the tooltip would not pass on. */}
            <Popover.Target>
                <Box>
                    <KeyTip
                        label={
                            subject.links?.length
                                ? webSearchTitle(subject)
                                : "Look this name up on a search site"
                        }
                        keys={["w"]}
                    >
                        <ActionIcon
                            variant="default"
                            size="input-sm"
                            aria-label={webSearchTitle(subject)}
                            onClick={() => onChange(!opened)}
                        >
                            <GlobeGlyph size={18} />
                        </ActionIcon>
                    </KeyTip>
                </Box>
            </Popover.Target>
            <Popover.Dropdown>
                <WebSearchPanel subject={subject} onLeave={() => onChange(false)} />
            </Popover.Dropdown>
        </Popover>
    );
};

const Frame: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({
    title,
    onClose,
    children,
}) => {
    const phone = useMediaQuery("(max-width: 48em)", undefined, {
        getInitialValueInEffect: false,
    });

    return phone ? (
        <Drawer
            opened
            onClose={onClose}
            position="bottom"
            styles={{
                // Here, not `size`: Mantine does sums on that, and only a length survives them.
                content: { height: "auto", maxHeight: "88dvh", overflowY: "auto" },
                body: { paddingTop: "var(--mantine-spacing-md)" },
            }}
            title={title}
        >
            {children}
        </Drawer>
    ) : (
        <Modal opened onClose={onClose} size="xs" title={title}>
            {children}
        </Modal>
    );
};

/** The panel on its own. Mounted while it is open. */
export const WebSearchSheet: React.FC<{ subject: Subject; onClose: () => void }> = ({
    subject,
    onClose,
}) => (
    <Frame title={webSearchTitle(subject)} onClose={onClose}>
        <WebSearchPanel subject={subject} onLeave={onClose} />
    </Frame>
);

/** The sheet for a tag known by its id: a chip carries no aliases or links, so they are asked for here. */
export const WebSearchDialog: React.FC<{ tagId: string; onClose: () => void }> = ({
    tagId,
    onClose,
}) => {
    const { data, isError } = useTagPeek(tagId, today(), true);

    return (
        <Frame title={webSearchTitle(data?.tag)} onClose={onClose}>
            {data ? (
                <WebSearchPanel subject={data.tag} onLeave={onClose} />
            ) : isError ? (
                <Text size="sm" c="dimmed">
                    Couldn&apos;t load this tag.
                </Text>
            ) : (
                <Center h={80}>
                    <Loader size="sm" color="brass" />
                </Center>
            )}
        </Frame>
    );
};
