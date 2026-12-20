import { studyRouteAtPath } from "../study/routes.ts";

export function pageAtPath(pathname: string) {
  switch (pathname.replace(/\/+$/, "")) {
    case "":
    case "/home": return "home";
    case "/anatomy": return "anatomy";
    case "/radiology": return "radiology";
    case "/settings": return "settings";
    default:
      return studyRouteAtPath(pathname) ? "study" : null;
  }
}
