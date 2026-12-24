import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** A titled block of a settings screen, with its main action at the right end of the title. */
export function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <div className="mb-1.5 flex min-h-7 items-center gap-2">
        <h2 className="flex-1 font-bold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export interface TableColumn<T> {
  label: string;
  cell: (row: T) => ReactNode;
  /** Left out on a phone, where `meta` says it under the first column. */
  wideOnly?: boolean;
  className?: string;
}

/** Rows of 32px in a frame. The first column names the row. */
export function Table<T extends { key: string }>({ label, columns, rows, meta, selected }: { label: string; columns: TableColumn<T>[]; rows: T[]; meta?: (row: T) => ReactNode; selected?: string }) {
  const cell = (c: TableColumn<T>) => cn("px-2.5 text-left font-normal", c.wideOnly && "hidden md:table-cell", c.className);
  return (
    <div className="overflow-hidden rounded-lg border">
      <table aria-label={label} className="w-full table-fixed border-collapse">
        <thead className="hidden bg-surface text-xs text-muted md:table-header-group">
          <tr className="h-7">
            {columns.map((c) => (
              <th key={c.label} scope="col" className={cell(c)}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={row.key} aria-current={row.key === selected || undefined} className={cn("h-12 md:h-8 md:border-t", r > 0 && "border-t", row.key === selected && "bg-selected")}>
              {columns.map((c, i) => {
                const Cell = i === 0 ? "th" : "td";
                return (
                  <Cell key={c.label} scope={i === 0 ? "row" : undefined} className={cell(c)}>
                    <div className="truncate">{c.cell(row)}</div>
                    {i === 0 && meta && <div className="truncate text-xs text-muted md:hidden">{meta(row)}</div>}
                  </Cell>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** In place of a table without rows. */
export const Empty = ({ children }: { children: ReactNode }) => <p className="rounded-lg border px-3 py-2.5 text-muted">{children}</p>;

/** The small button at the end of a row; the hidden name says which row it is for. */
export function RowButton({ label, about, onClick }: { label: string; about: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={`${about}: ${label}`} onClick={onClick} className="-my-2 h-11 cursor-pointer text-primary underline-offset-2 hover:underline md:my-0 md:h-7">
      {label}
    </button>
  );
}

/** The name of a row that opens it. */
export function RowName({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="max-w-full cursor-pointer truncate py-1 text-left align-middle text-primary underline-offset-2 hover:underline">
      {children}
    </button>
  );
}

/** A list of facts in a box. */
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
      {items.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-muted">{name}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
