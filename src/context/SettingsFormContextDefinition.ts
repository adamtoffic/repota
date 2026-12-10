import { createContext } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { SchoolLevel, SchoolSettings } from "../types";

export interface SettingsFormContextType {
  formData: SchoolSettings;
  setFormData: Dispatch<SetStateAction<SchoolSettings>>;
  lastSavedSettings: SchoolSettings;
  hasUnsavedChanges: boolean;
  isSaving: boolean;
  lastSaved?: Date;
  isPersistenceSuspended: boolean;
  studentsCount: number;
  committedSchoolName: string;

  // Subjects
  newSubject: string;
  setNewSubject: Dispatch<SetStateAction<string>>;
  addSubject: () => void;
  removeSubject: (index: number) => void;
  confirmDeleteSubject: () => void;

  // Class name & level handlers
  /**
   * Commits trimmed `className` changes on blur/Enter and automatically syncs all students in the active class.
   */
  handleClassNameBlur: () => void;
  flushPendingSave: () => SchoolSettings;
  syncCommittedSettings: (nextSettings: SchoolSettings) => void;
  handleLevelChange: (newLevel: SchoolLevel) => void;
  applyLevelChange: (newLevel: SchoolLevel) => void;

  // Security, biometrics & reset modal triggers
  biometricAvailable: boolean;
  biometricType: "face" | "fingerprint" | "other" | null;
  enrollingBiometric: boolean;
  checkBiometric: (force?: boolean) => Promise<void>;
  handleEnrollBiometric: () => Promise<void>;
  handleDisableBiometric: () => void;
  setShowPinSetup: Dispatch<SetStateAction<boolean>>;
  setShowPinRecovery: Dispatch<SetStateAction<boolean>>;
  setShowDisablePinModal: Dispatch<SetStateAction<boolean>>;
  setShowClearStudentsModal: Dispatch<SetStateAction<boolean>>;
  setShowFactoryResetModal: Dispatch<SetStateAction<boolean>>;
  setShowFullAppResetModal: Dispatch<SetStateAction<boolean>>;
}

export const SettingsFormContext = createContext<SettingsFormContextType | undefined>(undefined);
