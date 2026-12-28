use crate::{
    metadata::Structure,
    terminology::{Names, names, structure_names, target_names},
    views::{FolderView, ModelView, StructureRow, TargetView},
};
use catalog::{Catalog, StudyTarget};
use serde::Deserialize;
use std::collections::{HashMap, HashSet, VecDeque};

const DEFAULT_ROW_LIMIT: usize = 40;

pub struct CatalogHierarchy {
    catalog: Catalog,
    source_labels: bool,
    targets: HashMap<String, usize>,
    children: Vec<Vec<usize>>,
    roots: Vec<usize>,
    direct: Vec<Vec<String>>,
    reveal_targets: HashMap<String, (usize, usize)>,
}

impl CatalogHierarchy {
    pub(crate) fn from_json(json: &str) -> Result<Self, String> {
        let catalog = Catalog::from_json(json).map_err(|e| e.to_string())?;
        Ok(Self::build(catalog, false))
    }

    pub(crate) fn from_layers(catalog: Catalog) -> Self {
        Self::build(catalog, true)
    }

    fn build(catalog: Catalog, source_labels: bool) -> Self {
        let targets: HashMap<_, _> = catalog
            .targets
            .iter()
            .enumerate()
            .map(|(i, t)| (t.id.clone(), i))
            .collect();
        let mut children = vec![Vec::new(); catalog.targets.len()];
        let mut roots = Vec::new();
        for (i, target) in catalog.targets.iter().enumerate() {
            if let Some(parent) = &target.parent_id {
                children[targets[parent]].push(i);
            } else {
                roots.push(i);
            }
        }
        let system_order = [
            "group:skeletal-system",
            "group:muscular-insertions",
            "group:joints",
            "group:lymphoid-organs",
            "group:cardiovascular-system",
            "group:nervous-system",
            "group:visceral-systems",
            "group:muscular-system",
            "group:body-regions",
        ];
        if !source_labels {
            roots.sort_by_key(|i| {
                system_order
                    .iter()
                    .position(|id| *id == catalog.targets[*i].group_id)
                    .unwrap_or(usize::MAX)
            });
        }
        let direct: Vec<Vec<String>> = catalog
            .targets
            .iter()
            .enumerate()
            .map(|(i, target)| {
                let nested: HashSet<_> = children[i]
                    .iter()
                    .flat_map(|child| &catalog.targets[*child].structure_ids)
                    .collect();
                Self::ids(target)
                    .iter()
                    .filter(|id| !nested.contains(id))
                    .cloned()
                    .collect()
            })
            .collect();
        let mut reveal_targets = HashMap::new();
        for (i, ids) in direct.iter().enumerate() {
            for (position, id) in ids.iter().enumerate() {
                let limit = (position + 1).max(DEFAULT_ROW_LIMIT);
                reveal_targets.entry(id.clone()).or_insert((i, limit));
            }
        }
        Self {
            catalog,
            source_labels,
            targets,
            children,
            roots,
            direct,
            reveal_targets,
        }
    }

    pub(crate) fn label(&self, source: &str) -> Names {
        if self.source_labels {
            Names {
                vi: source.into(),
                en: source.into(),
            }
        } else {
            names(source)
        }
    }

    pub(crate) fn structure_label(&self, part: &Structure) -> Names {
        if self.source_labels {
            self.label(&part.source_name)
        } else {
            structure_names(&part.source_name, &part.laterality)
        }
    }

    pub(crate) fn target_label(&self, target: &StudyTarget) -> Names {
        if self.source_labels {
            self.label(&target.source_name)
        } else {
            target_names(&target.source_name, &target.title)
        }
    }

    #[cfg(target_arch = "wasm32")]
    pub(crate) fn group_count(&self) -> usize {
        self.catalog.groups.len()
    }

    pub(crate) fn targets(&self) -> impl Iterator<Item = (usize, &StudyTarget)> {
        self.catalog.targets.iter().enumerate()
    }

    pub(crate) fn ancestor_sources(&self, id: &str) -> Vec<&str> {
        std::iter::successors(self.targets.get(id).copied(), |i| {
            self.catalog.targets[*i]
                .parent_id
                .as_ref()
                .and_then(|parent| self.targets.get(parent).copied())
        })
        .map(|i| self.catalog.targets[i].source_name.as_str())
        .collect()
    }

    pub(crate) fn model_roots(&self) -> impl Iterator<Item = (&str, &catalog::Model)> {
        self.catalog
            .targets
            .iter()
            .filter_map(|target| Some((target.id.as_str(), target.model.as_ref()?)))
    }

    pub(crate) fn ids(target: &StudyTarget) -> &[String] {
        target
            .model
            .as_ref()
            .map_or(&target.structure_ids, |model| &model.structure_ids)
    }

    pub fn members(&self, id: &str) -> Option<&[String]> {
        self.targets
            .get(id)
            .map(|i| Self::ids(&self.catalog.targets[*i]))
    }

    pub(crate) fn target_at(&self, i: usize) -> TargetView<'_> {
        let target = &self.catalog.targets[i];
        TargetView {
            id: &target.id,
            source_name: &target.source_name,
            names: self.target_label(target),
            count: Self::ids(target).len(),
            parent_id: target.parent_id.as_deref(),
            model: target.model.as_ref().map(|m| ModelView {
                path: &m.path,
                scope: &m.scope,
                sha256: &m.sha256,
            }),
        }
    }

    pub fn target(&self, id: &str) -> Option<TargetView<'_>> {
        self.targets.get(id).map(|i| self.target_at(*i))
    }

    pub fn roots(&self) -> Vec<TargetView<'_>> {
        if self.source_labels {
            return self.roots.iter().map(|&i| self.target_at(i)).collect();
        }
        self.catalog
            .targets
            .iter()
            .enumerate()
            .filter(|(_, target)| target.model.is_some())
            .map(|(i, _)| self.target_at(i))
            .collect()
    }

    pub(crate) fn model(&self, root: &str) -> Result<&catalog::Model, String> {
        self.targets
            .get(root)
            .map(|i| &self.catalog.targets[*i])
            .ok_or("Unknown model root")?
            .model
            .as_ref()
            .ok_or_else(|| "Target has no model".into())
    }

    pub fn reveal(&self, id: &str) -> Vec<(String, usize)> {
        let mut target = self.reveal_targets.get(id).copied().or_else(|| {
            self.targets
                .get(id)
                .map(|&index| (index, DEFAULT_ROW_LIMIT))
        });
        let mut path = Vec::new();
        while let Some((i, limit)) = target {
            let entry = &self.catalog.targets[i];
            path.push((entry.id.clone(), limit));
            target = entry
                .parent_id
                .as_ref()
                .map(|parent| (self.targets[parent], DEFAULT_ROW_LIMIT));
        }
        path
    }

    pub(crate) fn tree<'a>(
        &'a self,
        open: &HashSet<String>,
        limits: &HashMap<String, usize>,
        visible: &HashSet<String>,
        row: &impl Fn(&str) -> Option<StructureRow<'a>>,
    ) -> Vec<FolderView<'a>> {
        self.roots
            .iter()
            .map(|i| self.folder(*i, open, limits, visible, row))
            .collect()
    }

    fn folder<'a>(
        &'a self,
        i: usize,
        open: &HashSet<String>,
        limits: &HashMap<String, usize>,
        visible: &HashSet<String>,
        row: &impl Fn(&str) -> Option<StructureRow<'a>>,
    ) -> FolderView<'a> {
        let target = &self.catalog.targets[i];
        let opened = open.contains(&target.id);
        let limit = limits.get(&target.id).copied().unwrap_or(DEFAULT_ROW_LIMIT);
        FolderView {
            target: self.target_at(i),
            visible: Self::ids(target)
                .iter()
                .filter(|id| visible.contains(*id))
                .count(),
            children: if opened {
                self.children[i]
                    .iter()
                    .map(|child| self.folder(*child, open, limits, visible, row))
                    .collect()
            } else {
                Vec::new()
            },
            structures: if opened {
                self.direct[i]
                    .iter()
                    .take(limit)
                    .filter_map(|id| row(id))
                    .collect()
            } else {
                Vec::new()
            },
            more: opened && limit < self.direct[i].len(),
            limit,
            total: self.direct[i].len(),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LessonSceneSelection {
    target_id: String,
    model_ids: Option<Vec<String>>,
    visible_ids: Option<Vec<String>>,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LessonSceneVisibilityEdit {
    Toggle {
        ids: Vec<String>,
        shown: bool,
        target: Option<String>,
    },
    Hide {
        ids: Vec<String>,
    },
    ShowAll,
    HideAll,
    Focus {
        ids: Vec<String>,
        target: Option<String>,
    },
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum LessonStepSelection {
    Text,
    Observe(LessonSceneSelection),
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LessonModelSelection {
    model_id: String,
    model_ids: Option<Vec<String>>,
    preload_model_ids: Option<Vec<String>>,
    scene: Option<LessonSceneSelection>,
    steps: Vec<LessonStepSelection>,
}

impl CatalogHierarchy {
    pub fn lesson_scene_visible_ids<'a>(
        &'a self,
        scene: Option<&'a LessonSceneSelection>,
    ) -> &'a [String] {
        scene
            .and_then(|scene| {
                scene
                    .visible_ids
                    .as_deref()
                    .or_else(|| self.members(&scene.target_id))
            })
            .unwrap_or_default()
    }

    pub fn lesson_scene_models<'a>(
        &'a self,
        model_id: &'a str,
        model_ids: &'a [String],
        scene: Option<&'a LessonSceneSelection>,
    ) -> Vec<&'a str> {
        if let Some(models) = scene.and_then(|scene| scene.model_ids.as_deref()) {
            return models.iter().map(String::as_str).collect();
        }

        let mut models: Vec<_> = model_ids.iter().map(String::as_str).collect();
        if models.is_empty() && !model_id.is_empty() {
            models.push(model_id);
        }

        let mut needed: HashSet<_> = self
            .lesson_scene_visible_ids(scene)
            .iter()
            .map(String::as_str)
            .collect();
        for model in &models {
            for id in self.members(model).unwrap_or_default() {
                needed.remove(id.as_str());
            }
        }
        for target in &self.catalog.targets {
            if needed.is_empty() {
                break;
            }
            let Some(model) = &target.model else { continue };
            if !models.contains(&target.id.as_str())
                && model
                    .structure_ids
                    .iter()
                    .any(|id| needed.contains(id.as_str()))
            {
                models.push(&target.id);
                for id in &model.structure_ids {
                    needed.remove(id.as_str());
                }
            }
        }
        models
    }

    pub fn lesson_models<'a>(&'a self, lesson: &'a LessonModelSelection) -> Vec<&'a str> {
        let model_ids = lesson.model_ids.as_deref().unwrap_or_default();
        let steps = lesson.steps.iter().filter_map(|step| match step {
            LessonStepSelection::Text => None,
            LessonStepSelection::Observe(scene) => Some(scene),
        });
        let mut seen = HashSet::new();
        lesson
            .preload_model_ids
            .iter()
            .flatten()
            .map(String::as_str)
            .chain(self.lesson_scene_models(&lesson.model_id, model_ids, None))
            .chain(lesson.scene.iter().chain(steps).flat_map(|scene| {
                self.lesson_scene_models(&lesson.model_id, model_ids, Some(scene))
            }))
            .filter(|id| seen.insert(*id))
            .collect()
    }

    pub fn lesson_targets(&self, model_ids: &[String]) -> Vec<TargetView<'_>> {
        let roots = model_ids
            .iter()
            .filter_map(|id| self.targets.get(id).copied())
            .filter(|index| self.roots.contains(index));
        let mut targets = Vec::new();
        for root in roots {
            let mut pending = VecDeque::from([root]);
            while let Some(index) = pending.pop_front() {
                if !Self::ids(&self.catalog.targets[index]).is_empty() {
                    targets.push(self.target_at(index));
                }
                pending.extend(self.children[index].iter().copied());
            }
        }
        targets
    }

    fn lesson_target_available(&self, model_ids: &[&str], target_id: &str) -> bool {
        let Some(mut index) = self.targets.get(target_id).copied() else {
            return false;
        };
        if Self::ids(&self.catalog.targets[index]).is_empty() {
            return false;
        }
        while let Some(parent) = &self.catalog.targets[index].parent_id {
            index = self.targets[parent];
        }
        model_ids.contains(&self.catalog.targets[index].id.as_str())
    }

    pub fn edit_lesson_scene_visibility(
        &self,
        mut model_ids: Vec<String>,
        target_id: &str,
        mut visible_ids: Vec<String>,
        edit: LessonSceneVisibilityEdit,
    ) -> (Vec<String>, String, Vec<String>) {
        let mut root = None;
        match edit {
            LessonSceneVisibilityEdit::Toggle { ids, shown, target } => {
                if shown {
                    visible_ids.extend(ids);
                } else {
                    let hidden: HashSet<_> = ids.into_iter().collect();
                    visible_ids.retain(|id| !hidden.contains(id));
                }
                let mut seen = HashSet::new();
                visible_ids.retain(|id| seen.insert(id.clone()));
                root = target
                    .filter(|id| {
                        self.targets
                            .get(id)
                            .is_some_and(|index| self.catalog.targets[*index].model.is_some())
                    })
                    .map(|id| (id, shown));
            }
            LessonSceneVisibilityEdit::Hide { ids } => {
                let hidden: HashSet<_> = ids.into_iter().collect();
                visible_ids.retain(|id| !hidden.contains(id));
            }
            LessonSceneVisibilityEdit::ShowAll => {
                let mut seen = HashSet::new();
                visible_ids = self
                    .catalog
                    .targets
                    .iter()
                    .filter(|target| target.model.is_some())
                    .flat_map(Self::ids)
                    .filter(|id| seen.insert(*id))
                    .cloned()
                    .collect();
            }
            LessonSceneVisibilityEdit::HideAll => visible_ids.clear(),
            LessonSceneVisibilityEdit::Focus { ids, target } => {
                visible_ids = match target.as_deref().filter(|id| !id.is_empty()) {
                    Some(id) => self.members(id).unwrap_or_default().to_vec(),
                    None => ids,
                };
            }
        }
        let root = root.as_ref().map(|(id, shown)| (id.as_str(), *shown));
        if let Some((id, shown)) = root {
            if shown {
                model_ids.push(id.into());
                let mut seen = HashSet::new();
                model_ids.retain(|id| seen.insert(id.clone()));
            } else {
                model_ids.retain(|model| model.as_str() != id);
            }
        }
        let scene = LessonSceneSelection {
            target_id: target_id.into(),
            model_ids: None,
            visible_ids: Some(visible_ids),
        };
        let models = self.lesson_scene_models("", &model_ids, Some(&scene));
        let target = if !target_id.is_empty()
            && (root.is_none_or(|(_, shown)| shown)
                || self.lesson_target_available(&models, target_id))
        {
            target_id
        } else {
            models.first().copied().unwrap_or_default()
        };
        (
            models.into_iter().map(str::to_owned).collect(),
            target.into(),
            scene.visible_ids.unwrap_or_default(),
        )
    }
}
