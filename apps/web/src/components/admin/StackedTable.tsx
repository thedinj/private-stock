"use client";

import { Table } from "@mantine/core";

import classes from "./StackedTable.module.scss";

/**
 * A table that becomes stacked rows on a phone, rather than hiding its last columns off the side.
 *
 * The head is not drawn there, so a cell that needs its column's name says it in `data-label`.
 */
export const StackedTable: React.FC<{ minWidth: number; children: React.ReactNode }> = ({
    minWidth,
    children,
}) => (
    <Table.ScrollContainer minWidth={minWidth} classNames={{ scrollContainerInner: classes.inner }}>
        <Table verticalSpacing="sm" className={classes.table}>
            {children}
        </Table>
    </Table.ScrollContainer>
);
