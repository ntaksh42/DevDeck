import type { CodeSearchResults } from "@/lib/azdoCommands";

const DEMO_CODE_FILES = [
  {
    fileName: "auth.ts",
    path: "/src/auth/auth.ts",
    projectName: "Demo Project",
    repositoryName: "demo-repo",
    branchName: "main",
    keywords: "auth token login pat session",
  },
  {
    fileName: "retry.rs",
    path: "/crates/client/src/retry.rs",
    projectName: "Demo Project",
    repositoryName: "demo-service",
    branchName: "main",
    keywords: "retry backoff 429 http timeout",
  },
  {
    fileName: "SearchView.tsx",
    path: "/src/features/search/SearchView.tsx",
    projectName: "Demo Project",
    repositoryName: "demo-repo",
    branchName: "main",
    keywords: "search filter wiki code pull request work item",
  },
];

export function demoSearchCode(query: string, projects?: string[]): CodeSearchResults {
  const needle = query.trim().toLowerCase();
  if (!needle) return { count: 0, results: [], notice: null };
  const allowed = (projects ?? []).map((name) => name.trim().toLowerCase()).filter(Boolean);
  const results = DEMO_CODE_FILES.filter((file) => {
    if (allowed.length > 0 && !allowed.includes(file.projectName.toLowerCase())) return false;
    return `${file.fileName} ${file.path} ${file.repositoryName} ${file.keywords}`
      .toLowerCase()
      .includes(needle);
  }).map((file) => ({
    fileName: file.fileName,
    path: file.path,
    projectName: file.projectName,
    repositoryName: file.repositoryName,
    branchName: file.branchName,
    webUrl: `https://dev.azure.com/contoso/${encodeURIComponent(file.projectName)}/_git/${encodeURIComponent(file.repositoryName)}?path=${encodeURIComponent(file.path)}&version=GB${encodeURIComponent(file.branchName)}`,
  }));
  return { count: results.length, results, notice: null };
}
