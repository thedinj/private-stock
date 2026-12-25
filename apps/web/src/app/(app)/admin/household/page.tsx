"use client";

import { Stack } from "@mantine/core";

import { AccessCards } from "@/components/admin/AccessCards";
import { WebSearchesCard } from "@/components/admin/WebSearchesCard";
import { PagePlate } from "@/components/shell/PagePlate";

/**
 * Household (§12c, §18.1): who gets in, and the sites everyone looks tags up on.
 *
 * People and the invitations that let them in move together -- using an invitation creates an
 * account.
 */
const HouseholdPage: React.FC = () => (
    <Stack gap="lg">
        <PagePlate eyebrow="Admin" title="Household" />

        <Stack gap="lg" maw={860}>
            <AccessCards />
            <WebSearchesCard />
        </Stack>
    </Stack>
);

export default HouseholdPage;
