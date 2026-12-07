/** The status tabs on the classes page; `running` is the default and covers open and full classes. */
export type ClassFilter = "running" | "full" | "finished" | "archived";
export const classFilters: ClassFilter[] = ["running", "full", "finished", "archived"];
