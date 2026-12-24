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

const WebSearchPanel: React.FC<{ subject: Subject; onDone: () => void }> = ({
    subject,
    onDone,
}) => {
    const { hasScope } = useAuth();
    const { data = [], isLoading } = useWebSearches();
    const mouse = useMediaQuery("(pointer: fine)") ?? false;
    const [choice, setChoice] = useState("0");
    const [blocked, setBlocked] = useState(0);
    const panel = useRef<HTMLDivElement>(null);

    // The digits need the focus in here, and a dialogue that opened before the tag had loaded has
    // already given it to its own close button.
    useEffect(() => {
        panel.current
            ?.querySelector<HTMLElement>("[data-autofocus]")
            ?.focus({ preventScroll: true });
    }, []);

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

    const onKeyDown = (event: React.KeyboardEvent): void => {
        // The page behind has keys of its own: on an item's page, a digit is a rating.
        if (event.key !== "Escape") event.stopPropagation();
        if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;

        const link = /^[1-9]$/.test(event.key) ? links[Number(event.key) - 1] : undefined;
        if (!link) return;

        event.preventDefault();
        window.open(link.url, "_blank", "noopener,noreferrer");
        onDone();
    };

    return (
        <Stack ref={panel} gap="xs" onKeyDown={onKeyDown}>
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
                                    onClick={onDone}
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
                    onClick={onDone}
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
                                onClick={() => {
                                    const count = openAll(links.map(({ url }) => url));
                                    setBlocked(count);
                                    if (count === 0) onDone();
                                }}
                            >
                                Open all {links.length}
                            </Button>
                        )}
                        {hasScope("admin") && (
                            <Anchor
                                component={Link}
                                href="/tags/manage#web-searches"
                                prefetch={false}
                                size="xs"
                                ml="auto"
                                onClick={onDone}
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
}> = ({ subject, opened, onChange }) => (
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
            <WebSearchPanel subject={subject} onDone={() => onChange(false)} />
        </Popover.Dropdown>
    </Popover>
);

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
        <WebSearchPanel subject={subject} onDone={onClose} />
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
                <WebSearchPanel subject={data.tag} onDone={onClose} />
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
