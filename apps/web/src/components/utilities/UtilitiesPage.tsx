"use client";

import { Paper, Stack, Text, Title } from "@mantine/core";

import { PagePlate } from "@/components/shell/PagePlate";
import { BulkTaggings } from "@/components/utilities/BulkTaggings";
import { FacesInPicture } from "@/components/utilities/FacesInPicture";
import { WebSearchAnything } from "@/components/utilities/WebSearchAnything";

/**
 * Utilities (§14k): the library's tools pointed at something you bring — words to look up on this
 * room's search sites, a picture to find the faces of -- and taking back a
 * tagging of many items. Open to everybody.
 */

const Section: React.FC<{ title: string; lede: string; children: React.ReactNode }> = ({
    title,
    lede,
    children,
}) => (
    <Paper withBorder radius="md" p={{ base: "md", sm: "lg" }}>
        <Stack gap="md">
            <Stack gap={4}>
                <Title order={2} size="h4">
                    {title}
                </Title>
                <Text size="sm" c="dimmed">
                    {lede}
                </Text>
            </Stack>
            {children}
        </Stack>
    </Paper>
);

export const UtilitiesPage: React.FC = () => (
    <Stack gap="xl">
        <PagePlate eyebrow="This room" title="Utilities" />

        <Section
            title="Search the web"
            lede="Look anything up on this room's search sites, the same ones a tag's menu offers."
        >
            <WebSearchAnything />
        </Section>

        <Section
            title="Who is in this picture?"
            lede="Choose a picture and find the faces in it across this room's libraries. The picture is only kept while it is read."
        >
            <FacesInPicture />
        </Section>

        <Section
            title="Withdraw a bulk tagging"
            lede="Takes off exactly the tags it put on. One somebody typed by hand on the same item stays."
        >
            <BulkTaggings />
        </Section>
    </Stack>
);
