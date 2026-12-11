import { Text } from "@mantine/core";

/** On a suggestion that is already on what is being tagged, where its count would be. */
export const AlreadyAdded: React.FC = () => (
    <Text size="xs" c="dimmed" style={{ flex: "none" }}>
        ✓ Already added
    </Text>
);
