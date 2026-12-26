import { createContext } from "react";

/**
 * True when the preview is shown in `WorkItemDialogHost`: there is no grid to
 * step back to, and the lookups must stay inside the dialog.
 */
export const PreviewInDialogContext = createContext(false);
