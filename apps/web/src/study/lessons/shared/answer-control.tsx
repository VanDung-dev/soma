import type { InputHTMLAttributes } from "react";
import { LineIcon } from "../../../shared/ui/icons";

export function LessonAnswerControl({ multiple, checked, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "checked"> & {
  multiple: boolean;
  checked: boolean;
}) {
  const icon = !multiple ? "radio"
    : checked ? "square-to-confirm-square-twotone-transition" : "confirm-square-twotone-to-square-transition";
  return <span className="quiz-answer-control">
    <input type={multiple ? "checkbox" : "radio"} checked={checked} {...props} />
    <span className={multiple ? "checkbox-icon" : "radio-icon"} aria-hidden="true">
      <LineIcon name={icon} size={24} />
    </span>
  </span>;
}
