import { lessonEditId, lessonViewId } from "../lessons/routes.ts";
import { quizEditId, quizViewId } from "../quiz/routes.ts";

export function pageAtPath(pathname: string) {
  switch (pathname.replace(/\/+$/, "")) {
    case "":
    case "/home": return "home";
    case "/anatomy": return "anatomy";
    case "/games":
    case "/radiology": return "radiology";
    case "/quiz": return "quiz";
    case "/settings": return "settings";
    case "/lessons": return "lessons";
    default:
      if (lessonEditId(pathname) || lessonViewId(pathname)) return "lessons";
      if (quizEditId(pathname) || quizViewId(pathname)) return "quiz";
      return null;
  }
}
