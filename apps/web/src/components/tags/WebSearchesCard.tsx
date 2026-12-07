"use client";

import { useEffect, useState } from "react";
import {
    Accordion,
    ActionIcon,
    Alert,
    Button,
    Chip,
    Code,
    Group,
    Input,
    Paper,
    Stack,
    Text,
    TextInput,
} from "@mantine/core";

import {
    WEB_SEARCHES_MAX,
    WEB_SEARCH_NAME_MAX,
    WEB_SEARCH_URL_MAX,
    domainKinds,
    domainProfiles,
    tagKinds,
    webSearchEngineSchema,
    webSearchUrl,
    type WebSearchEngine,
} from "@private-stock/core";

import { SaveRow } from "@/components/admin/SaveRow";
import { ArrowDownGlyph, ArrowUpGlyph, CloseGlyph } from "@/components/media/Glyph";
import { useAdminSettings, useSaveAdminSettings, useSettingsDraft } from "@/lib/api/adminSettings";
import { facetLabelPlural } from "@/lib/facetLabels";

const ID = "web-searches";
const SAMPLE = "Jane Doe";

const Choices: React.FC<{
    label: string;
    options: { value: string; label: string }[];
    value: string[];
    onChange: (value: string[]) => void;
    error?: string;
}> = ({ label, options, value, onChange, error }) => (
    <Input.Wrapper label={label} error={error} labelElement="div">
        <Chip.Group multiple value={value} onChange={onChange}>
            <Group gap={6} mt={4} role="group" aria-label={label}>
                {options.map((option) => (
                    <Chip key={option.value} value={option.value} size="xs">
                        {option.label}
                    </Chip>
                ))}
            </Group>
        </Chip.Group>
    </Input.Wrapper>
);

const EngineRow: React.FC<{
    engine: WebSearchEngine;
    onChange: (engine: WebSearchEngine) => void;
    onUp?: () => void;
    onDown?: () => void;
    onRemove: () => void;
}> = ({ engine, onChange, onUp, onDown, onRemove }) => {
    const parsed = webSearchEngineSchema.safeParse(engine);
    const errors = parsed.success ? null : parsed.error.flatten().fieldErrors;
    const test = parsed.success ? webSearchUrl(parsed.data, [SAMPLE]) : null;
    const called = engine.name || "this engine";

    return (
        <Paper withBorder p="sm">
            <Stack gap="xs">
                <Group gap="xs" wrap="nowrap" align="flex-start">
                    <TextInput
                        aria-label="Name"
                        placeholder="Name"
                        value={engine.name}
                        maxLength={WEB_SEARCH_NAME_MAX}
                        // An empty box is not yet a mistake; Save waits for it all the same.
                        error={engine.name ? errors?.name?.[0] : undefined}
                        style={{ flex: 1 }}
                        onChange={(event) =>
                            onChange({ ...engine, name: event.currentTarget.value })
                        }
                    />
                    <ActionIcon
                        variant="subtle"
                        color="gray"
                        size={44}
                        aria-label={`Move ${called} up`}
                        disabled={!onUp}
                        onClick={onUp}
                    >
                        <ArrowUpGlyph size={18} />
                    </ActionIcon>
                    <ActionIcon
                        variant="subtle"
                        color="gray"
                        size={44}
                        aria-label={`Move ${called} down`}
                        disabled={!onDown}
                        onClick={onDown}
                    >
                        <ArrowDownGlyph size={18} />
                    </ActionIcon>
                    <ActionIcon
                        variant="subtle"
                        color="oxblood"
                        size={44}
                        aria-label={`Remove ${called}`}
                        onClick={onRemove}
                    >
                        <CloseGlyph size={16} />
                    </ActionIcon>
                </Group>
                <Group gap="xs" wrap="nowrap" align="flex-start">
                    <TextInput
                        aria-label="Address"
                        placeholder="https://example.com/search?q={name}"
                        type="url"
                        value={engine.url}
                        maxLength={WEB_SEARCH_URL_MAX}
                        error={engine.url ? errors?.url?.[0] : undefined}
                        style={{ flex: 1 }}
                        onChange={(event) =>
                            onChange({ ...engine, url: event.currentTarget.value })
                        }
                    />
                    {test && (
                        <Button
                            component="a"
                            href={test}
                            target="_blank"
                            rel="noopener noreferrer"
                            variant="subtle"
                            title={`Search for “${SAMPLE}”`}
                        >
                            Test ↗
                        </Button>
                    )}
                </Group>
                <Group gap="lg" align="flex-start">
                    <Choices
                        label="For"
                        options={tagKinds.map((kind) => ({
                            value: kind,
                            label: facetLabelPlural(kind),
                        }))}
                        value={engine.kinds}
                        error={errors?.kinds?.[0]}
                        onChange={(value) =>
                            onChange({
                                ...engine,
                                kinds: tagKinds.filter((kind) => value.includes(kind)),
                            })
                        }
                    />
                    <Choices
                        label="In"
                        options={domainKinds.map((kind) => ({
                            value: kind,
                            label: domainProfiles[kind].label,
                        }))}
                        value={engine.rooms}
                        error={errors?.rooms?.[0]}
                        onChange={(value) =>
                            onChange({
                                ...engine,
                                rooms: domainKinds.filter((kind) => value.includes(kind)),
                            })
                        }
                    />
                </Group>
            </Stack>
        </Paper>
    );
};

/**
 * The sites a tag can be searched for on (§6 "Searching the web for a tag"), for an administrator.
 * Here rather than under Admin because a setting sits beside what it configures (§12b).
 */
export const WebSearchesCard: React.FC = () => {
    const { data } = useAdminSettings();
    const save = useSaveAdminSettings();
    const { draft, set, dirty, reset } = useSettingsDraft(data?.settings.webSearches);
    const [opened, setOpened] = useState<string | null>(null);

    // "Edit engines…" asks for this card by its address.
    useEffect(() => {
        if (window.location.hash === `#${ID}`) setOpened(ID);
    }, []);

    const engines = draft ?? [];
    const valid = engines.every((engine) => webSearchEngineSchema.safeParse(engine).success);

    const swap = (a: number, b: number) => () => {
        const next = [...engines];
        [next[a], next[b]] = [next[b]!, next[a]!];
        set(next);
    };

    return (
        <Accordion
            id={ID}
            variant="separated"
            chevronPosition="left"
            value={opened}
            onChange={setOpened}
        >
            <Accordion.Item value={ID}>
                <Accordion.Control>
                    <Text size="sm" fw={500}>
                        Web searches
                    </Text>
                    <Text size="xs" c="dimmed">
                        {draft && `${engines.length} engine${engines.length === 1 ? "" : "s"}`}
                    </Text>
                </Accordion.Control>
                <Accordion.Panel>
                    <Stack gap="md">
                        <Text size="sm" c="dimmed">
                            Where everyone can look a tag up. In the address,{" "}
                            <Code>{"{name}"}</Code> becomes the name, <Code>{"{slug}"}</Code> the
                            name as “jane-doe”, and <Code>{"{any}"}</Code> any of its names, for
                            sites that understand OR.
                        </Text>

                        {engines.map((engine, index) => (
                            <EngineRow
                                key={index}
                                engine={engine}
                                onChange={(next) =>
                                    set(engines.map((each, at) => (at === index ? next : each)))
                                }
                                onUp={index > 0 ? swap(index, index - 1) : undefined}
                                onDown={
                                    index < engines.length - 1 ? swap(index, index + 1) : undefined
                                }
                                onRemove={() => set(engines.filter((_, at) => at !== index))}
                            />
                        ))}

                        <Group>
                            <Button
                                variant="default"
                                disabled={!draft || engines.length >= WEB_SEARCHES_MAX}
                                onClick={() =>
                                    set([
                                        ...engines,
                                        // No room yet: which one sees it is worth deciding.
                                        { name: "", url: "", kinds: [...tagKinds], rooms: [] },
                                    ])
                                }
                            >
                                Add an engine
                            </Button>
                        </Group>

                        {save.isError && (
                            <Alert color="oxblood" variant="light">
                                {save.error.message}
                            </Alert>
                        )}

                        <SaveRow
                            onSave={() =>
                                save.mutate({ webSearches: engines }, { onSuccess: reset })
                            }
                            saving={save.isPending}
                            dirty={dirty && valid}
                            note={dirty && !valid ? "Something above is not finished." : undefined}
                        />
                    </Stack>
                </Accordion.Panel>
            </Accordion.Item>
        </Accordion>
    );
};
