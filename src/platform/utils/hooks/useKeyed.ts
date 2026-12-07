import { useRef } from "react";

/**
 * `value` as it was when `key` last changed: a list or object built again
 * on every render keeps one identity while its content, which `key` names,
 * is the same, so the effects and memos that take it run on real changes.
 */
export function useKeyed<T>(value: T, key: string): T {
  const kept = useRef<{ key: string; value: T } | null>(null);
  if (kept.current?.key !== key) kept.current = { key, value };
  return kept.current.value;
}
