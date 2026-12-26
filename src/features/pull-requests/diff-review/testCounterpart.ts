import type { PrChangedFile } from "@/lib/azdoCommands";

const TEST_SUFFIX = /[._-](?:tests?|specs?|e2e)$/i;
// Without a separator the case tells: `CartTests` is a test, `latest` is not.
const TEST_WORD = /(?<=[a-z0-9])(?:Tests?|Specs?)$/;
const TEST_PREFIX = /^test_/i;
/** `Order.Tests.csproj` and `appsettings.Test.json` go with files of their kind, not with code. */
const DATA_FILE = /\.(?:\w*proj|json|xml|config|ya?ml)$/i;

/** What a file tests or is tested as: its name without the extension and the test marker. */
function subjectOf(path: string): { name: string; isTest: boolean } {
  const file = path.slice(path.lastIndexOf("/") + 1);
  const stem = file.replace(/\.[^.]+$/, "");
  const name = stem.replace(TEST_SUFFIX.test(stem) ? TEST_SUFFIX : TEST_WORD, "").replace(TEST_PREFIX, "");
  return { name: name.toLowerCase(), isTest: name !== stem && name !== "" };
}

function sharedFolders(a: string, b: string): number {
  const left = a.split("/");
  const right = b.split("/");
  let count = 0;
  while (count < left.length && left[count] === right[count]) count += 1;
  return count;
}

/** The test of an implementation file, or the file a test is about, among the changed files. */
export function testCounterpart(files: PrChangedFile[], path: string): PrChangedFile | null {
  const here = subjectOf(path);
  const matches = files.filter((file) => {
    if (file.path === path || DATA_FILE.test(file.path) !== DATA_FILE.test(path)) return false;
    const other = subjectOf(file.path);
    return other.name === here.name && other.isTest !== here.isTest;
  });
  // Two files may share a name; the one in the closest folder is meant.
  return matches.sort((a, b) => sharedFolders(b.path, path) - sharedFolders(a.path, path))[0] ?? null;
}
