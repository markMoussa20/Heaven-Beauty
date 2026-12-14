import type { ReactNode } from "react";

export function InlineCheckbox({
  name,
  label,
  defaultChecked,
  value,
}: {
  name: string;
  label: ReactNode;
  defaultChecked?: boolean;
  value?: string;
}) {
  return (
    <label className="flex items-center gap-2 text-sm font-medium text-zinc-700">
      <input defaultChecked={defaultChecked} name={name} type="checkbox" value={value} />
      {label}
    </label>
  );
}
