import type { InputHTMLAttributes } from "react";
import { CheckboxIcon, LineIcon } from "../../../shared/ui/icons";

export function LessonAnswerControl({ multiple, checked, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "checked"> & {
  multiple: boolean;
  checked: boolean;
}) {
  return <span className="quiz-answer-control">
    <input type={multiple ? "checkbox" : "radio"} checked={checked} {...props} />
    {multiple ? <CheckboxIcon checked={checked} />
      : <span className="radio-icon" aria-hidden="true"><LineIcon name="radio" size={24} /></span>}
  </span>;
}
