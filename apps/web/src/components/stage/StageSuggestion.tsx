"use client";

import { Text } from "@mantine/core";

import { PerformerPicture } from "@/components/faces/PerformerPicture";
import { CheckGlyph, CloseGlyph } from "@/components/media/Glyph";
import type { StageSuggestionCard } from "@/lib/stage/useStageSuggestion";

import { StageButton } from "./StageButton";

import classes from "./Stage.module.scss";

/** "Jane?" -- yes or no, over the bar (`useStageSuggestion`). */
export const StageSuggestion: React.FC<StageSuggestionCard> = ({
    name,
    pictureUrl,
    busy,
    onYes,
    onNo,
}) => (
    <div className={classes.suggestion}>
        <PerformerPicture url={pictureUrl} width={28} />
        <Text size="sm" fw={600} truncate className={classes.suggestionName}>
            {name}?
        </Text>
        <StageButton action="confirm" label={`Yes, ${name}`} disabled={busy} onClick={onYes}>
            <CheckGlyph />
        </StageButton>
        <StageButton label={`Not ${name}`} disabled={busy} onClick={onNo}>
            <CloseGlyph />
        </StageButton>
    </div>
);
