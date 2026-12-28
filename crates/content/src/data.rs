use crate::hierarchy::CatalogHierarchy;
use std::collections::{HashMap, HashSet};

pub use crate::metadata::{Structure, parse_metadata};
use crate::terminology;
pub use crate::terminology::{
    Names, OpenStaxReference, names, reference, structure_names, target_names,
};
pub use crate::views::{
    FolderView, ModelView, SearchPage, SearchRow, StructureDetail, StructureRow, TargetView,
};

mod model_loading;
mod plastic;
mod tree_search;
pub use crate::hierarchy::{LessonModelSelection, LessonSceneSelection, LessonSceneVisibilityEdit};
pub use model_loading::{ModelBundlePlan, ModelLoadPlan, PreparedModelMetadata};
pub use plastic::{PlasticLayers, PlasticModel, PlasticScan};
pub use tree_search::TreeSearch;

mod search;
pub use search::normalize;
use search::{SearchHit, SearchIndex};

pub struct CatalogData {
    hierarchy: CatalogHierarchy,
    structures: Vec<Structure>,
    structure_index: HashMap<String, usize>,
    search: SearchIndex,
}

impl CatalogData {
    #[cfg(target_arch = "wasm32")]
    pub(crate) fn group_count(&self) -> usize {
        self.hierarchy.group_count()
    }
    pub fn from_json(json: &str) -> Result<Self, String> {
        terminology::validate_sources()?;
        Ok(Self::new(CatalogHierarchy::from_json(json)?))
    }

    fn new(hierarchy: CatalogHierarchy) -> Self {
        Self {
            hierarchy,
            structures: Vec::new(),
            structure_index: HashMap::new(),
            search: SearchIndex::default(),
        }
    }

    pub fn openstax_reference(&self, id: &str) -> Option<&'static OpenStaxReference> {
        let sources: Vec<&str> = if let Some(i) = self.structure_index.get(id) {
            let part = &self.structures[*i];
            std::iter::once(part.source_name.as_str())
                .chain(part.collections.iter().map(String::as_str))
                .collect()
        } else {
            self.hierarchy.ancestor_sources(id)
        };
        terminology::openstax_reference(&sources)
    }

    pub fn clear_metadata(&mut self) {
        self.structures.clear();
        self.structure_index.clear();
        self.search.clear();
    }

    pub fn ingest(&mut self, root: &str, json: &str) -> Result<Vec<String>, String> {
        let parts = parse_metadata(json, &self.hierarchy.model(root)?.structure_ids)?;
        let ids = parts.iter().map(|p| p.source_id.clone()).collect();
        self.ingest_model_parts(parts);
        Ok(ids)
    }

    fn ingest_model_parts(&mut self, parts: Vec<Structure>) {
        for part in parts {
            if let Some(index) = self.structure_index.get(&part.source_id) {
                self.structures[*index] = part;
            } else {
                self.structure_index
                    .insert(part.source_id.clone(), self.structures.len());
                self.structures.push(part);
            }
        }
    }

    pub fn finish(&mut self, host_locale: &str) -> Result<(), String> {
        self.search.rebuild(
            host_locale,
            &self.structures,
            &self.structure_index,
            &self.hierarchy,
        )
    }

    pub fn identities(&self) -> Vec<&str> {
        self.search.identities(&self.structures)
    }

    fn row(&self, i: usize) -> StructureRow<'_> {
        let part = &self.structures[i];
        StructureRow {
            source_id: &part.source_id,
            names: self.hierarchy.structure_label(part),
            latin: &part.latin,
        }
    }

    pub fn detail(&self, id: &str) -> Option<StructureDetail<'_>> {
        self.structure_index.get(id).map(|i| {
            let part = &self.structures[*i];
            StructureDetail {
                structure: part,
                names: self.hierarchy.structure_label(part),
                collection_names: part
                    .collections
                    .iter()
                    .filter(|name| {
                        !(name.as_bytes().first().is_some_and(u8::is_ascii_digit)
                            && name.as_bytes().get(1) == Some(&b':'))
                    })
                    .map(|name| self.hierarchy.label(name))
                    .collect(),
            }
        })
    }

    pub fn search(&self, query: &str, language: &str, limit: usize) -> SearchPage<'_> {
        self.page(self.search.search(&self.hierarchy, query, language), limit)
    }
    fn search_hits(&self, query: &str) -> Vec<SearchHit> {
        self.search.search_hits(query, &self.hierarchy)
    }
    pub fn search_targets(
        &self,
        query: &str,
        language: &str,
        limit: usize,
        ids: &[String],
    ) -> Result<SearchPage<'_>, String> {
        Ok(self.page(
            self.search
                .search_targets(&self.hierarchy, query, language, ids)?,
            limit,
        ))
    }
    pub fn search_structures(
        &self,
        query: &str,
        language: &str,
        limit: usize,
        ids: &[String],
    ) -> SearchPage<'_> {
        self.page(
            self.search
                .search_structures(&self.structures, query, language, ids),
            limit,
        )
    }

    fn page(&self, matches: Vec<SearchHit>, limit: usize) -> SearchPage<'_> {
        SearchPage {
            total: matches.len(),
            items: matches
                .into_iter()
                .take(limit)
                .map(|hit| match hit {
                    SearchHit::Structure(i) => SearchRow::Structure(self.row(i)),
                    SearchHit::Target(i) => SearchRow::Target(self.target_at(i)),
                })
                .collect(),
        }
    }

    pub fn members(&self, id: &str) -> Option<&[String]> {
        self.hierarchy.members(id)
    }
    pub fn target(&self, id: &str) -> Option<TargetView<'_>> {
        self.hierarchy.target(id)
    }
    pub fn roots(&self) -> Vec<TargetView<'_>> {
        self.hierarchy.roots()
    }
    pub fn reveal(&self, id: &str) -> Vec<(String, usize)> {
        self.hierarchy.reveal(id)
    }
    pub fn lesson_scene_visible_ids<'a>(
        &'a self,
        scene: Option<&'a LessonSceneSelection>,
    ) -> &'a [String] {
        self.hierarchy.lesson_scene_visible_ids(scene)
    }
    pub fn lesson_scene_models<'a>(
        &'a self,
        model_id: &'a str,
        model_ids: &'a [String],
        scene: Option<&'a LessonSceneSelection>,
    ) -> Vec<&'a str> {
        self.hierarchy
            .lesson_scene_models(model_id, model_ids, scene)
    }
    pub fn lesson_models<'a>(&'a self, lesson: &'a LessonModelSelection) -> Vec<&'a str> {
        self.hierarchy.lesson_models(lesson)
    }
    pub fn lesson_targets(&self, model_ids: &[String]) -> Vec<TargetView<'_>> {
        self.hierarchy.lesson_targets(model_ids)
    }
    pub fn edit_lesson_scene_visibility(
        &self,
        model_ids: Vec<String>,
        target: &str,
        visible: Vec<String>,
        edit: LessonSceneVisibilityEdit,
    ) -> (Vec<String>, String, Vec<String>) {
        self.hierarchy
            .edit_lesson_scene_visibility(model_ids, target, visible, edit)
    }
    fn target_at(&self, index: usize) -> TargetView<'_> {
        self.hierarchy.target_at(index)
    }
    pub fn tree(
        &self,
        open: &HashSet<String>,
        limits: &HashMap<String, usize>,
        visible: &HashSet<String>,
    ) -> Vec<FolderView<'_>> {
        self.hierarchy.tree(open, limits, visible, &|id| {
            self.structure_index.get(id).map(|index| self.row(*index))
        })
    }
}
