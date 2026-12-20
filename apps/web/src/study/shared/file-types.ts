import type { StudyWorkspaceVariant } from "./workspace";

export function studyFileExtension(variant: StudyWorkspaceVariant) {
  return variant === "quiz" ? ".somaquiz" : ".somalesson";
}

export const studyFileExtensions = [studyFileExtension("lesson"), studyFileExtension("quiz")];
