import {
    createColumnHelper,
    tableFeatures,
    useTable,
    type ColumnDef,
    type RowData,
} from '@tanstack/react-table';
import type { ReactNode } from 'react';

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
        return <p className="empty">{empty}</p>;
    }
    return (
        // It can be wider than the screen, and then people need to reach it with the keyboard to scroll it.
        <div className="table" role="region" aria-label={caption} tabIndex={0}>
            <table>
                <caption className="hidden">{caption}</caption>
                <thead>
                    {table.getHeaderGroups().map((group) => (
                        <tr key={group.id}>
                            {group.headers.map((header) => (
                                <th key={header.id} scope="col">
                                    <table.FlexRender header={header} />
                                </th>
                            ))}
                        </tr>
                    ))}
                </thead>
                <tbody>
                    {table.getRowModel().rows.map((row) => (
                        <tr key={row.id}>
                            {row.getAllCells().map((cell, i) =>
                                i === 0 ? (
                                    <th key={cell.id} scope="row">
                                        <table.FlexRender cell={cell} />
                                    </th>
                                ) : (
                                    <td key={cell.id}>
                                        <table.FlexRender cell={cell} />
                                    </td>
                                )
                            )}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
