import type { CatalogData } from "../../content/content";
import { LessonScenes } from "./lesson-scenes.ts";
import { ModelMetadata } from "./model-metadata.ts";
import type { FolderView, OpenStaxReference, StructureDetail, StudyTarget, TreeSearchResult } from "./types";

export class Catalog {
  private readonly data: CatalogData;
  readonly roots: StudyTarget[];
  readonly groupCount: number;
  readonly lessons: LessonScenes;
  readonly metadata: ModelMetadata;
  constructor(data: CatalogData) {
    this.data = data;
    this.roots = data.roots();
    this.groupCount = data.group_count();
    this.lessons = new LessonScenes(data);
    this.metadata = new ModelMetadata(data);
  }
  target(id: string): StudyTarget | undefined { return this.data.target(id); }
  members(id: string): string[] { return this.data.members(id) ?? []; }
  plasticExplosionGroups(): string[][] { return this.data.plastic_explosion_groups(); }
  detail(id: string): StructureDetail | undefined { return this.data.detail(id); }
  openstaxReference(id: string): OpenStaxReference | undefined { return this.data.openstax_reference(id); }
  searchTree(query: string, language: string): TreeSearchResult | undefined { return this.data.search_tree(query, language); }
  reveal(id: string): [string, number][] { return this.data.reveal(id); }
  tree(open: string[], limits: Record<string, number>, visible: string[]): FolderView[] { return this.data.tree(open, limits, visible); }
  free() { this.data.free(); }
}
