import type { BotRole } from "./roles";

/** A row on the dashboard: a Telegram or Discord bot project. */
export type ProjectKind = "telegram" | "discord";

export type Project = {
  id: string;
  name: string;
  created_at: string;
  kind: ProjectKind;
  role: BotRole;
};

export type ProjectFilter = "all" | ProjectKind;

export interface ProjectFilterOptions {
  search?: string;
  filter?: ProjectFilter;
}

export function filterProjects<T extends Pick<Project, "name" | "kind">>(
  projects: T[],
  options: ProjectFilterOptions = {},
): T[] {
  const query = options.search?.trim().toLowerCase() ?? "";
  const filter = options.filter ?? "all";
  return projects.filter((project) => {
    const matchesName = query === "" || project.name.toLowerCase().includes(query);
    const matchesKind = filter === "all" || project.kind === filter;
    return matchesName && matchesKind;
  });
}

export function countProjects(projects: Pick<Project, "kind">[]): Record<ProjectFilter, number> {
  return {
    all: projects.length,
    telegram: projects.filter((p) => p.kind === "telegram").length,
    discord: projects.filter((p) => p.kind === "discord").length,
  };
}
