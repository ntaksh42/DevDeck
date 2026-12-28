import { cleanup, configure } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";
import { closeAgentPanel } from "@/components/agent/agentPanelStore";
import { forgetListPlaces } from "@/lib/listPlaces";

// The App integration tests render the whole application and chain several
// asynchronous queries. They run in parallel across vitest workers, so under
// load the default 1000ms `findBy*` timeout can be exceeded on slower machines.
// Raise the async utility timeout to keep these heavy renders from flaking.
configure({ asyncUtilTimeout: 15000 });

// jsdom has no ResizeObserver; dockview (DockableWorkspace) requires one to size
// its panels, so tests rendering it need at least a no-op stub.
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// These stores are app-wide; each test starts with the panel closed and every list at its top.
beforeEach(() => {
  closeAgentPanel();
  forgetListPlaces();
});

// Vitest does not expose globals, so Testing Library cannot register its own
// automatic cleanup. Unmount after every test so a query that resolves after a
// test file ends does not re-render into a torn-down jsdom
// ("window is not defined" as an unhandled error that fails the run).
afterEach(() => cleanup());
