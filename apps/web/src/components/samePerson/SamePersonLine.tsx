import Link from "next/link";
import { Anchor, Button, Group, Text } from "@mantine/core";

import { useSamePerson } from "@/lib/api/samePerson";

/**
 * On a performer's own page, who they may also be (§5f "Where it is asked"): the pairs waiting on
 * Same person? that they are in. Nothing while there are none. For administrators, whose question
 * it is; the page draws it for nobody else.
 */
export const SamePersonLine: React.FC<{ tagId: string }> = ({ tagId }) => {
    const pairs = useSamePerson("waiting", tagId).data?.pairs ?? [];

    if (pairs.length === 0) return null;

    const others = pairs.map(({ performer, other }) =>
        performer.tag.id === tagId ? other.tag : performer.tag
    );

    return (
        <Group gap="xs" mt="sm" align="center">
            <Text size="sm" c="dimmed" style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                Might be the same as{" "}
                {others.map((tag, index) => (
                    <span key={tag.id}>
                        {index > 0 && " or "}
                        <Anchor
                            component={Link}
                            prefetch={false}
                            href={`/tags/${encodeURIComponent(tag.id)}`}
                            inherit
                        >
                            {tag.name}
                        </Anchor>
                    </span>
                ))}
            </Text>
            <Button
                component={Link}
                prefetch={false}
                href={`/review/same-person?performer=${encodeURIComponent(tagId)}`}
                variant="subtle"
                color="brass"
                size="sm"
                mih={44}
                px="xs"
            >
                Compare
            </Button>
        </Group>
    );
};
