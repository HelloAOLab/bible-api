import {
    createColumnHelper,
    tableFeatures,
    useTable,
    type ColumnDef,
    type RowData,
} from '@tanstack/react-table';
import type { ReactNode } from 'react';
import { Empty, EmptyDescription } from '@/components/ui/empty';
import {
    Table,
    TableBody,
    TableCaption,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';

const features = tableFeatures({});

/** Makes the columns of a table for this type of row. Make them once, outside of components or in `useMemo()`. */
export const columnsFor = <Row extends RowData>() =>
    createColumnHelper<typeof features, Row>();

/** The columns can have different types of values, which the type of a list of them can't say. */
export type Columns<Row extends RowData> = ColumnDef<
    typeof features,
    Row,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    any
>[];

/** A table. The first column says what each row is. */
export function DataTable<Row extends RowData>({
    caption,
    columns,
    data,
    empty,
}: {
    caption: string;
    columns: Columns<Row>;
    data: Row[];
    /** What to show if there are no rows. */
    empty: ReactNode;
}) {
    const table = useTable({ features, columns, data });
    if (data.length === 0) {
        return (
            <Empty className="border">
                <EmptyDescription>{empty}</EmptyDescription>
            </Empty>
        );
    }
    return (
        <Table label={caption}>
            <TableCaption className="sr-only">{caption}</TableCaption>
            <TableHeader>
                {table.getHeaderGroups().map((group) => (
                    <TableRow key={group.id}>
                        {group.headers.map((header) => (
                            <TableHead key={header.id} scope="col">
                                <table.FlexRender header={header} />
                            </TableHead>
                        ))}
                    </TableRow>
                ))}
            </TableHeader>
            <TableBody>
                {table.getRowModel().rows.map((row) => (
                    <TableRow key={row.id}>
                        {row.getAllCells().map((cell, i) =>
                            i === 0 ? (
                                <th
                                    key={cell.id}
                                    scope="row"
                                    className="p-2 text-left align-top font-medium"
                                >
                                    <table.FlexRender cell={cell} />
                                </th>
                            ) : (
                                <TableCell
                                    key={cell.id}
                                    className="align-top whitespace-normal"
                                >
                                    <table.FlexRender cell={cell} />
                                </TableCell>
                            )
                        )}
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}
