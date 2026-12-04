import { Outlet } from "@tanstack/react-router";
import { SettingsFormProvider } from "../../context/SettingsFormContext";
import { useOptionalSchoolWorkspace } from "../../hooks/useSchoolData";
import { DEFAULT_CLASS_ID } from "../../schemas/workspaceSchema";

/**
 * Route layout isolating `SettingsFormProvider` to `/sba` and `/settings/*` routes
 * so root Dashboard boot does not eagerly pull settings form draft state.
 * Re-keyed on `activeClassId` so unsaved form drafts never bleed across classes.
 */
export default function SettingsFormLayout() {
  const activeClassId = useOptionalSchoolWorkspace()?.activeClassId ?? DEFAULT_CLASS_ID;

  return (
    <SettingsFormProvider key={activeClassId}>
      <Outlet />
    </SettingsFormProvider>
  );
}
