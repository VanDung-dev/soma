import { anatomyRouteAtPath } from "../models/anatomy/routes.ts";
import { studyRouteAtPath } from "../study/routes.ts";

export function pageAtPath(pathname: string) {
  switch (pathname.replace(/\/+$/, "")) {
    case "":
    case "/home": return "home";
    case "/anatomy": return "anatomy";
    case "/radiology": return "radiology";
    case "/plastic-pack": return "plastic-pack";
    case "/settings": return "settings";
    default:
      return anatomyRouteAtPath(pathname) ? "anatomy" : studyRouteAtPath(pathname) ? "study" : null;
  }
}
