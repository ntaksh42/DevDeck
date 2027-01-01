import { useEffect, useRef } from "react";
import { ModalDialog } from "@/components/ModalDialog";
import { openAgentPanel } from "@/components/agent/agentSubject";
import { useQuery } from "@tanstack/react-query";
import { Bot, ExternalLink, RefreshCw, X } from "lucide-react";
import { commandErrorMessage, getWikiPage, type WikiSearchHit } from "@/lib/azdoCommands";
import { MarkdownView } from "@/lib/markdown";
import { openExternalUrl } from "@/lib/openExternal";

function resolveWikiLink(href: string, webUrl: string, pagePath: string): string | null {
  try {
    const wikiUrl = new URL(webUrl);
    const current = new URL(wikiUrl.origin);
    current.pathname = pagePath.split("/").map((segment) =>
      encodeURIComponent(segment).replace(/-/g, "%2D"),
    ).join("/");
    const target = new URL(href, current);
    if (target.origin !== wikiUrl.origin) return null;

    // Azure DevOps uses hyphens in wiki file names and spaces in the page path.
    const path = decodeURIComponent(target.pathname.replace(/\.md$/i, "").replace(/-/g, " "));
    wikiUrl.searchParams.set("pagePath", path);
    wikiUrl.hash = target.hash;
    return wikiUrl.href;
  } catch {
    return null;
  }
}

/**
 * Read-only preview of a wiki page found through palette search. Editing is a
 * non-goal: "Open in Azure DevOps" jumps to the browser. role="dialog" with
 * Escape to close, focus starting on the scrollable body (so arrows/PageDown
 * scroll immediately), Tab kept inside, and focus returned to the opener.
 */
export function WikiPageDialog({
  hit,
  organizationId,
  onClose,
}: {
  hit: WikiSearchHit;
  organizationId?: string;
  onClose: () => void;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);

  const page = useQuery({
    queryKey: ["wikiPage", organizationId, hit.wikiId, hit.pagePath],
    queryFn: () =>
      getWikiPage({
        organizationId,
        projectId: hit.projectId,
        projectName: hit.projectName,
        wikiId: hit.wikiId,
        wikiName: hit.wikiName,
        pagePath: hit.pagePath,
      }),
    staleTime: 60_000,
    retry: false,
  });

  useEffect(() => {
    bodyRef.current?.focus();
  }, []);

  const webUrl = page.data?.webUrl ?? hit.webUrl;
  const buttonClass =
    "inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border bg-card px-2.5 text-xs font-medium hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50";

  return (
    <ModalDialog
      ariaLabel={`Wiki page ${hit.pagePath}`}
      backdropClassName="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4"
      captureEscape
      restoreFocus
      onClose={onClose}
      className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-md border border-border bg-card shadow-lg"
    >
        <div className="flex items-center gap-2 border-b border-border px-3 py-2">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold text-foreground" title={hit.pagePath}>
              {hit.pagePath}
            </h2>
            <p className="truncate text-xs text-muted-foreground">
              {hit.projectName} / {hit.wikiName}
            </p>
          </div>
          <button
            type="button"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
            disabled={page.isFetching}
            onClick={() => void page.refetch()}
            title="Refresh wiki page"
            aria-label="Refresh wiki page"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${page.isFetching ? "animate-spin" : ""}`} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={buttonClass}
            title="Ask the agent about this page (Ctrl+J panel)"
            onClick={() => {
              onClose();
              openAgentPanel({
                subject: {
                  kind: "wiki-page",
                  title: hit.pagePath,
                  organizationId,
                  projectId: hit.projectId,
                  projectName: hit.projectName,
                  wikiId: hit.wikiId,
                  wikiName: hit.wikiName,
                  pagePath: hit.pagePath,
                  webUrl,
                },
              });
            }}
          >
            <Bot className="h-3.5 w-3.5" aria-hidden="true" />
            Ask agent
          </button>
          <button
            type="button"
            className={buttonClass}
            onClick={() => void openExternalUrl(webUrl)}
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            Open in Azure DevOps
          </button>
          <button
            type="button"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            onClick={onClose}
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
        <div
          ref={bodyRef}
          tabIndex={0}
          className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {page.isPending ? (
            <p className="text-muted-foreground">Loading…</p>
          ) : page.isError ? (
            <div className="flex flex-col items-start gap-2 text-destructive">
              <p role="alert">{commandErrorMessage(page.error)}</p>
              <button type="button" className={buttonClass} onClick={() => void page.refetch()}>
                Retry
              </button>
            </div>
          ) : (
            <MarkdownView
              text={page.data.content}
              resolveRelativeLink={(href) => resolveWikiLink(href, page.data.webUrl, page.data.pagePath)}
            />
          )}
        </div>
    </ModalDialog>
  );
}
