import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { organization, renderApp } from "./test/appTestHelpers";

const invokeMock = vi.fn();
const openUrlMock = vi.fn();
const openPathMock = vi.fn();
const writeClipboardTextMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (command: string, args?: unknown) => invokeMock(command, args),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: () => Promise.resolve(() => {}),
}));

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: (url: string | URL) => openUrlMock(url),
  openPath: (path: string) => openPathMock(path),
}));

describe("App — Navigation", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    openUrlMock.mockReset();
    openPathMock.mockReset();
    writeClipboardTextMock.mockReset();
    window.localStorage.clear();
    invokeMock.mockImplementation((command: string) => {
      if (command === "get_app_settings") {
        return Promise.resolve({ reviewResultFolderPath: null });
      }
      if (command === "get_review_result_preview") {
        return Promise.resolve(null);
      }
      if (command === "list_sync_states") {
        return Promise.resolve([]);
      }
      if (command === "trigger_sync") {
        return Promise.resolve(undefined);
      }
      return Promise.reject(new Error(`Unhandled command: ${command}`));
    });
    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true,
      value: {},
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: writeClipboardTextMock,
      },
    });
  });

  afterEach(() => {
    delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    cleanup();
  });

  it("navigates top-level sections", async () => {
    invokeMock.mockImplementation((command: string) => {
      if (command === "list_organizations") {
        return Promise.resolve([organization]);
      }
      if (command === "get_active_organization") {
        return Promise.resolve(organization);
      }
      if (command === "list_my_review_pull_requests") {
        return Promise.resolve([]);
      }
      return Promise.reject(new Error(`Unhandled command: ${command}`));
    });

    renderApp();
    const main = within(await screen.findByRole("main"));

    expect(await main.findByRole("heading", { name: "Pull Requests My Reviews" })).toBeTruthy();

    const nav = within(screen.getByRole("navigation", { name: "Primary navigation" }));

    fireEvent.click(nav.getByRole("button", { name: "Views" }));
    expect(await main.findByRole("heading", { name: "Work Items Views Assigned to me" })).toBeTruthy();

    fireEvent.click(nav.getByRole("button", { name: "Inbox" }));
    expect(await main.findByRole("heading", { name: "Inbox" })).toBeTruthy();

    fireEvent.keyDown(window, { key: ",", ctrlKey: true });
    expect(await main.findByRole("heading", { name: "Connections" })).toBeTruthy();
  });

  it("takes Work Item Views away once the connection turns out to be GitHub", async () => {
    let connect!: (info: unknown) => void;
    const provider = new Promise((resolve) => { connect = resolve; });
    invokeMock.mockImplementation((command: string) => {
      if (command === "list_organizations") return Promise.resolve([organization]);
      if (command === "get_active_organization") return Promise.resolve(organization);
      if (command === "get_provider_capabilities") return provider;
      if (command === "list_my_review_pull_requests" || command === "list_my_work_items") return Promise.resolve([]);
      return Promise.reject(new Error(`Unhandled command: ${command}`));
    });
    renderApp();
    const main = within(await screen.findByRole("main"));
    const nav = within(screen.getByRole("navigation", { name: "Primary navigation" }));
    await main.findByRole("heading", { name: "Pull Requests My Reviews" });
    fireEvent.click(nav.getByRole("button", { name: "Views" }));
    await main.findByRole("heading", { name: "Work Items Views Assigned to me" });

    connect({
      kind: "github",
      capabilities: {
        pullRequests: true, pullRequestReview: true, workItems: true, workItemQueries: false,
        pipelines: false, workItemPriority: false, resolveReviewThreads: true,
      },
    });
    await main.findByRole("heading", { name: /^Work Items My/ });
    expect(nav.queryByRole("button", { name: "Views" })).toBeNull();
    expect(nav.getByRole("button", { name: "My Items" })).toBeTruthy();

    fireEvent.keyDown(document.body, { key: "g" });
    fireEvent.keyDown(document.body, { key: "r" });
    await main.findByRole("heading", { name: "Pull Requests My Reviews" });
    fireEvent.keyDown(document.body, { key: "g" });
    // Handled, so the list below does not take V as "open review".
    expect(fireEvent.keyDown(document.body, { key: "v" })).toBe(false);
    expect(main.getByRole("heading", { name: "Pull Requests My Reviews" })).toBeTruthy();

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const palette = within(await screen.findByRole("dialog", { name: "Command palette" }));
    expect(palette.getByText("Go to My Work Items")).toBeTruthy();
    expect(palette.queryByText("Go to Work Item Views")).toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    // History: My Reviews, Views, My Items, My Reviews. Views shows My Items now, so it is passed over.
    fireEvent.keyDown(document.body, { key: "ArrowLeft", altKey: true });
    await main.findByRole("heading", { name: /^Work Items My/ });
    fireEvent.keyDown(document.body, { key: "ArrowLeft", altKey: true });
    await main.findByRole("heading", { name: "Pull Requests My Reviews" });

    fireEvent.keyDown(document.body, { key: "F1" });
    const help = within(await screen.findByRole("dialog", { name: "Keyboard Shortcuts" }));
    expect(help.getByText("My Items")).toBeTruthy();
    expect(help.queryByText("My Items · Work Item Views")).toBeNull();
  });

  it.each(["Go to My Reviews", "Go to My Work Items", "Go to My Pull Requests"])(
    "focuses the list when the palette executes %s",
    async (command) => {
      delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
      renderApp();
      await screen.findByRole("heading", { name: "Pull Requests My Reviews" });
      const origin = screen.getByRole("button", { name: "Settings" });
      origin.focus();
      fireEvent.keyDown(window, { key: "k", ctrlKey: true });
      const input = await screen.findByPlaceholderText("Search work items, PRs, views…");
      fireEvent.change(input, { target: { value: command } });
      fireEvent.keyDown(input, { key: "Enter" });
      await waitFor(() => {
        const target = document.activeElement as HTMLElement;
        expect(target.closest("[data-primary-grid='true'], [data-grid-focus-fallback='true'], [data-focus-pane='grid']")).toBeTruthy();
      });
    },
  );

  it("returns focus to the original element after Ctrl+K is pressed twice", async () => {
    invokeMock.mockImplementation((command: string) => {
      if (command === "list_organizations") {
        return Promise.resolve([organization]);
      }
      if (command === "get_active_organization") {
        return Promise.resolve(organization);
      }
      if (command === "list_my_review_pull_requests") {
        return Promise.resolve([]);
      }
      return Promise.reject(new Error(`Unhandled command: ${command}`));
    });

    renderApp();
    await screen.findByRole("main");
    // Stands in for an element outside the grid, e.g. a preview comment box.
    const origin = document.createElement("button");
    document.body.appendChild(origin);
    origin.focus();
    expect(document.activeElement).toBe(origin);

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const paletteInput = await screen.findByPlaceholderText("Search work items, PRs, views…");
    expect(document.activeElement).toBe(paletteInput);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    fireEvent.keyDown(paletteInput, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByPlaceholderText("Search work items, PRs, views…")).toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(origin);
    });
    origin.remove();
  });

  it("navigates view history with Alt+Left and Alt+Right", async () => {
    invokeMock.mockImplementation((command: string) => {
      if (command === "list_organizations") {
        return Promise.resolve([organization]);
      }
      if (command === "get_active_organization") {
        return Promise.resolve(organization);
      }
      if (command === "list_my_review_pull_requests") {
        return Promise.resolve([]);
      }
      return Promise.reject(new Error(`Unhandled command: ${command}`));
    });

    renderApp();
    const main = within(await screen.findByRole("main"));
    expect(await main.findByRole("heading", { name: "Pull Requests My Reviews" })).toBeTruthy();

    const nav = within(screen.getByRole("navigation", { name: "Primary navigation" }));
    fireEvent.click(nav.getByRole("button", { name: "Views" }));
    expect(await main.findByRole("heading", { name: "Work Items Views Assigned to me" })).toBeTruthy();
    fireEvent.click(nav.getByRole("button", { name: "Inbox" }));
    expect(await main.findByRole("heading", { name: "Inbox" })).toBeTruthy();

    // Back: Inbox -> Work Item Views -> My Reviews.
    fireEvent.keyDown(window, { key: "ArrowLeft", altKey: true });
    expect(await main.findByRole("heading", { name: "Work Items Views Assigned to me" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "ArrowLeft", altKey: true });
    expect(await main.findByRole("heading", { name: "Pull Requests My Reviews" })).toBeTruthy();

    // Forward again restores the next view.
    fireEvent.keyDown(window, { key: "ArrowRight", altKey: true });
    expect(await main.findByRole("heading", { name: "Work Items Views Assigned to me" })).toBeTruthy();
  });

  it("navigates between views with the G key chain", async () => {
    invokeMock.mockImplementation((command: string) => {
      if (command === "list_organizations") {
        return Promise.resolve([organization]);
      }
      if (command === "get_active_organization") {
        return Promise.resolve(organization);
      }
      if (command === "get_app_settings") {
        return Promise.resolve({ reviewResultFolderPath: null });
      }
      if (command === "get_review_result_preview") {
        return Promise.resolve(null);
      }
      if (command === "list_sync_states") {
        return Promise.resolve([]);
      }
      if (command === "trigger_sync") {
        return Promise.resolve(undefined);
      }
      if (command === "list_my_review_pull_requests") {
        return Promise.resolve([]);
      }
      if (command === "list_my_work_items") {
        return Promise.resolve([]);
      }
      if (command === "list_work_item_projects") {
        return Promise.resolve([]);
      }
      return Promise.reject(new Error(`Unhandled command: ${command}`));
    });

    renderApp();
    const main = within(await screen.findByRole("main"));
    expect(await main.findByRole("heading", { name: "Pull Requests My Reviews" })).toBeTruthy();

    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "w" });
    expect(await main.findByRole("heading", { name: "Work Items My Items" })).toBeTruthy();

    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "i" });
    expect(await main.findByRole("heading", { name: "Inbox" })).toBeTruthy();

    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "r" });
    expect(await main.findByRole("heading", { name: "Pull Requests My Reviews" })).toBeTruthy();
  });

  it("suppresses unbound WebView shortcuts (Ctrl+P / Ctrl+G) outside inputs", async () => {
    invokeMock.mockImplementation((command: string) => {
      if (command === "list_organizations") {
        return Promise.resolve([organization]);
      }
      if (command === "get_active_organization") {
        return Promise.resolve(organization);
      }
      if (command === "list_my_review_pull_requests") {
        return Promise.resolve([]);
      }
      return Promise.reject(new Error(`Unhandled command: ${command}`));
    });

    renderApp();
    await screen.findByRole("main");

    // fireEvent returns false when the handler called preventDefault, i.e. the
    // browser/WebView default (print dialog, find-next) was suppressed.
    expect(fireEvent.keyDown(document.body, { key: "p", ctrlKey: true })).toBe(
      false,
    );
    expect(fireEvent.keyDown(document.body, { key: "g", ctrlKey: true })).toBe(
      false,
    );
    // Meta (Cmd) variant is suppressed too.
    expect(fireEvent.keyDown(document.body, { key: "p", metaKey: true })).toBe(
      false,
    );

    // Inside an editable target the keys keep their normal, un-suppressed path.
    const input = document.createElement("input");
    document.body.appendChild(input);
    expect(fireEvent.keyDown(input, { key: "p", ctrlKey: true })).toBe(true);
    input.remove();
  });

  it("reorders the top-level nav with Alt+ArrowUp and persists the order", async () => {
    invokeMock.mockImplementation((command: string) => {
      if (command === "list_organizations") {
        return Promise.resolve([organization]);
      }
      if (command === "get_active_organization") {
        return Promise.resolve(organization);
      }
      if (command === "get_app_settings") {
        return Promise.resolve({ reviewResultFolderPath: null });
      }
      if (command === "list_my_review_pull_requests") {
        return Promise.resolve([]);
      }
      return Promise.reject(new Error(`Unhandled command: ${command}`));
    });

    renderApp();
    await screen.findByText("No pull requests assigned to you.");

    const nav = screen.getByRole("navigation", { name: "Primary navigation" });
    const order = () =>
      Array.from(nav.querySelectorAll("[data-nav-entry]")).map((el) =>
        el.getAttribute("data-nav-entry"),
      );

    expect(order()).toEqual([
      "pullRequests",
      "workItems",
      "pipelines",
    ]);

    // Alt+ArrowUp on Pipelines swaps it above Work Items.
    fireEvent.keyDown(within(nav).getByRole("button", { name: "Pipelines" }), {
      key: "ArrowUp",
      altKey: true,
    });

    const expected = ["pullRequests", "pipelines", "workItems"];
    await waitFor(() => expect(order()).toEqual(expected));
    expect(
      JSON.parse(window.localStorage.getItem("azdodeck:layout:navOrder") ?? "null"),
    ).toEqual(expected);
  });

  it("restores a saved nav order from localStorage", async () => {
    window.localStorage.setItem(
      "azdodeck:layout:navOrder",
      JSON.stringify(["pipelines", "analyze", "workItems", "pullRequests"]),
    );
    invokeMock.mockImplementation((command: string) => {
      if (command === "list_organizations") {
        return Promise.resolve([organization]);
      }
      if (command === "get_active_organization") {
        return Promise.resolve(organization);
      }
      if (command === "get_app_settings") {
        return Promise.resolve({ reviewResultFolderPath: null });
      }
      if (command === "list_my_review_pull_requests") {
        return Promise.resolve([]);
      }
      return Promise.reject(new Error(`Unhandled command: ${command}`));
    });

    renderApp();
    await screen.findByText("No pull requests assigned to you.");

    const nav = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(
      Array.from(nav.querySelectorAll("[data-nav-entry]")).map((el) =>
        el.getAttribute("data-nav-entry"),
      ),
      // Retired entries are dropped without disturbing the remaining order.
    ).toEqual(["pipelines", "workItems", "pullRequests"]);
  });
});
