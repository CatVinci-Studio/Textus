type NativeMenuEntry = { label: string; run: () => void } | "separator";

/** A menu of the system's own at the pointer: for a window too small to
 *  draw one in. */
export async function popUpNativeMenu(entries: NativeMenuEntry[]) {
  const { Menu, MenuItem, PredefinedMenuItem } =
    await import("@tauri-apps/api/menu");
  const items = await Promise.all(
    entries.map((entry) =>
      entry === "separator"
        ? PredefinedMenuItem.new({ item: "Separator" })
        : MenuItem.new({ text: entry.label, action: entry.run }),
    ),
  );
  const menu = await Menu.new({ items });
  await menu.popup();
}
