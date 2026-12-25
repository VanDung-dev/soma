export type AnatomySection = "models";
export type AnatomyRoute = { section: AnatomySection };

export function anatomyRouteAtPath(path: string): AnatomyRoute | undefined {
  switch (path.replace(/\/+$/, "")) {
    case "/anatomy":
    case "/anatomy/models":
      return { section: "models" };
  }
}
