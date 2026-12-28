import type { ReactNode } from "react";
import { ChevronIcon } from "../../../ui/controls/icons";
import { makeRoomFor } from "../../../ui/motion/RowsMakeRoom";

/** Rows folded under one that says in a word (`value`) how they are set. */
export function SettingsFold({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children: ReactNode;
}) {
  return (
    <details className="settings-fold">
      <summary
        className="settings-row"
        onClick={(e) => {
          // Opened by hand, so the rows under it make room as it unfolds.
          e.preventDefault();
          const fold = e.currentTarget.parentElement as HTMLDetailsElement;
          makeRoomFor(
            fold.closest(".settings-tab-page"),
            ".settings-row",
            () => {
              fold.open = !fold.open;
            },
          );
        }}
      >
        <span className="settings-row-label">{label}</span>
        <span className="settings-row-end">
          <span className="settings-row-value">{value}</span>
          <ChevronIcon className="settings-fold-chevron" />
        </span>
      </summary>
      <div className="settings-fold-body">{children}</div>
    </details>
  );
}
