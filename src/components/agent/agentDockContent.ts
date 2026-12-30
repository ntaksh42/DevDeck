import { createContext, type ReactNode } from "react";

/**
 * What the docked Agent panel shows. The app provides it, so the shared
 * workspace can host the panel without importing a feature.
 */
export const AgentDockContent = createContext<ReactNode>(null);
