"use client";

import { useState } from "react";
import Link from "next/link";
import {
    Alert,
    Anchor,
    Button,
    Center,
    Group,
    Loader,
    Stack,
    Text,
    TextInput,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

import { webSearchUrlForTerm } from "@private-stock/core";

import { GlobeGlyph } from "@/components/media/Glyph";
import { openAll } from "@/components/tags/WebSearch";
import { useAuth } from "@/lib/api/AuthProvider";
import { useWebSearches } from "@/lib/api/webSearches";
import { TOUCH_TARGET } from "@/theme";

/**
 * Searching the web for anything typed (§14k "Utilities"): the room's engines, as a tag's menu has
 * them (§6), with words in place of a tag's name. Every engine of the room, whatever facets it is
 * for: the words are nobody's tag, so none of them is the wrong one. Links, as there: the server
 * never contacts a site.
 */
export const WebSearchAnything: React.FC = () => {
    const { hasScope } = useAuth();
    const { data: engines = [], isLoading } = useWebSearches();
    const mouse = useMediaQuery("(pointer: fine)") ?? false;
    const [term, setTerm] = useState("");
    const [blocked, setBlocked] = useState(0);

    const links = engines.flatMap((engine, index) => {
        const url = webSearchUrlForTerm(engine, term);

        return url ? [{ key: index, name: engine.name, url }] : [];
    });
    const typed = term.trim().length > 0;

    return (
        <Stack gap="sm">
            <form
                onSubmit={(event) => {
                    event.preventDefault();

                    // Enter asks the first site, as pressing it would.
                    const first = links[0];
                    if (first) window.open(first.url, "_blank", "noopener,noreferrer");
                }}
            >
                <TextInput
                    value={term}
                    onChange={(event) => {
                        setTerm(event.currentTarget.value);
                        setBlocked(0);
                    }}
                    placeholder="Words to look up"
                    aria-label="Words to look up"
                    leftSection={<GlobeGlyph size={16} />}
                    size="md"
                    maxLength={300}
                />
            </form>

            {isLoading ? (
                <Center>
                    <Loader size="sm" color="brass" />
                </Center>
            ) : engines.length === 0 ? (
                <Text size="sm" c="dimmed">
                    This room has no search sites yet.
                </Text>
            ) : (
                <Group gap="xs">
                    {engines.map((engine, index) => {
                        const link = links.find((each) => each.key === index);

                        return (
                            <Button
                                key={index}
                                component="a"
                                href={link?.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                variant="default"
                                h={mouse ? undefined : TOUCH_TARGET}
                                rightSection="↗"
                                disabled={!link}
                                // A disabled anchor still follows its href without this.
                                onClick={(event) => {
                                    if (!link) event.preventDefault();
                                }}
                            >
                                {engine.name}
                            </Button>
                        );
                    })}
                    {mouse && links.length > 1 && (
                        <Button
                            variant="subtle"
                            color="brass"
                            onClick={() => setBlocked(openAll(links.map(({ url }) => url)))}
                        >
                            Open all {links.length}
                        </Button>
                    )}
                </Group>
            )}

            {typed && engines.length > 0 && links.length < engines.length && (
                <Text size="xs" c="dimmed">
                    Some sites look up a page by name, and there is nothing in these words to make
                    one of.
                </Text>
            )}

            {blocked > 0 && (
                <Alert color="brass" variant="light">
                    The browser blocked {blocked} {blocked === 1 ? "tab" : "tabs"}. Allow pop-ups
                    for this site to open them all.
                </Alert>
            )}

            {hasScope("admin") && (
                <Anchor
                    component={Link}
                    href="/admin/household#web-searches"
                    prefetch={false}
                    size="xs"
                >
                    Edit search sites…
                </Anchor>
            )}
        </Stack>
    );
};
