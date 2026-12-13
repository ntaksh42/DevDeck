import { PrMarkSection } from "./PrMarkSection";
import { WiFieldColumnsSection } from "./WiFieldColumnsSection";

/** What the Columns menu offers below the built-in columns. */
export function WiColumnMenuSections({
  organizationId,
  extraColumns,
  onExtraColumnsChange,
}: {
  organizationId?: string;
  extraColumns: string[];
  onExtraColumnsChange?: (columns: string[]) => void;
}) {
  return (
    <>
      {organizationId && onExtraColumnsChange ? (
        <WiFieldColumnsSection
          organizationId={organizationId}
          extraColumns={extraColumns}
          onExtraColumnsChange={onExtraColumnsChange}
        />
      ) : null}
      <PrMarkSection />
    </>
  );
}
