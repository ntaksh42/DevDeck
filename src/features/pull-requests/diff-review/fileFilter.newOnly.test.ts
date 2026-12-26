import { expect, it } from "vitest";
import type { PrChangedFile } from "@/lib/azdoCommands";
import { EMPTY_FILE_FILTER, filterFiles } from "./fileFilter";

const files = [{ path: "/a.ts", changeType: "edit" }] as PrChangedFile[];
const newOnly = { ...EMPTY_FILE_FILTER, newOnly: true };

it("does not hide every file when there is nothing to compare with", () => {
  expect(filterFiles(files, newOnly, [])).toHaveLength(1);
  expect(filterFiles(files, newOnly, [], new Set())).toHaveLength(0);
});
