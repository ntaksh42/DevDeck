import type { RepositoryOption } from "@/lib/azdoCommands";

export function demoRepositories(): RepositoryOption[] {
  return [
    {
      projectId: "platform",
      projectName: "Platform",
      repositoryId: "azdo-dashboard",
      repositoryName: "azdo-dashboard",
    },
    {
      projectId: "platform",
      projectName: "Platform",
      repositoryId: "api-gateway",
      repositoryName: "api-gateway",
    },
    {
      projectId: "mobile",
      projectName: "Mobile",
      repositoryId: "android-app",
      repositoryName: "android-app",
    },
    {
      projectId: "infrastructure",
      projectName: "Infrastructure",
      repositoryId: "terraform-aws",
      repositoryName: "terraform-aws",
    },
  ];
}

const createdBranches: string[] = [];

/** Refuses a name that exists, like the server does. */
export function demoCreateWorkItemBranch(input: { branchName: string; linkOnly?: boolean }) {
  if (!input.linkOnly) {
    if (demoRepoBranches().some((branch) => branch.name === input.branchName)) {
      throw new Error(`could not create ${input.branchName}: the branch already exists`);
    }
    createdBranches.push(input.branchName);
  }
  return { branchName: input.branchName, linkError: null };
}

// Demo branches. `main` is the default and sorts first.
export function demoRepoBranches() {
  return [
    { name: "main", isDefault: true },
    { name: "develop", isDefault: false },
    { name: "feature/dashboard", isDefault: false },
    ...createdBranches.map((name) => ({ name, isDefault: false })),
  ];
}
