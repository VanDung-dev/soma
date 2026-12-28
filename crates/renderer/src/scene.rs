pub(crate) mod glb;
mod plastic;

use crate::{Bounds, Primitive};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Scene {
    pub parts: Vec<Primitive>,
    pub bounds: Bounds,
    pub selected: String,
}

pub enum FocusVisibility {
    Folder { hide: Vec<String>, reveal: bool },
    Isolate,
    Add,
}

impl Scene {
    /// Return incoming primitive indices so GPU draw ranges stay paired after deduplication.
    pub fn display_bounds(
        &self,
        ids: &[String],
        region: Option<Bounds>,
        offset: impl Fn(usize) -> glam::Vec3,
    ) -> Result<Option<Bounds>, String> {
        self.focus_bounds(ids, |index, bounds| {
            let bounds = bounds.translated(offset(index));
            match region {
                Some(region) => bounds.intersection(region),
                None => Some(bounds),
            }
        })
    }

    pub fn label_positions(
        &self,
        camera: &crate::Camera,
        reveal: &crate::Reconstruction,
        frame: [f32; 4],
        ids: &[String],
        offset: impl Fn(usize) -> glam::Vec3,
    ) -> Vec<f32> {
        let mut bounds: std::collections::HashMap<&str, Option<Bounds>> =
            ids.iter().map(|id| (id.as_str(), None)).collect();
        for (index, part) in self.parts.iter().enumerate() {
            if part.active
                && part.visible
                && reveal.opacity(index) > 0.0
                && let Some(current) = bounds.get_mut(part.source_id.as_str())
            {
                let part_bounds = part.bounds.translated(offset(index));
                *current = Some(current.map_or(part_bounds, |other| other.union(part_bounds)));
            }
        }
        let project = camera.screen_projection();
        let [left, top, width, height] = frame;
        ids.iter()
            .flat_map(|id| {
                bounds[id.as_str()]
                    .and_then(|part| project(part.center()))
                    .filter(|[x, y]| {
                        *x >= left && *x <= left + width && *y >= top && *y <= top + height
                    })
                    .unwrap_or([f32::NAN; 2])
            })
            .collect()
    }

    pub fn append(&mut self, incoming: Self) -> Vec<usize> {
        let known: HashSet<_> = self.parts.iter().map(|p| p.source_id.clone()).collect();
        let mut added = Vec::new();
        for (index, part) in incoming.parts.into_iter().enumerate() {
            if !known.contains(&part.source_id) {
                self.bounds = self.bounds.union(part.bounds);
                self.parts.push(part);
                added.push(index);
            }
        }
        added
    }

    pub fn merge(scenes: Vec<Self>) -> Result<Self, String> {
        let mut known = HashSet::new();
        let mut parts = Vec::new();
        for scene in scenes {
            let ids: HashSet<_> = scene.parts.iter().map(|p| p.source_id.clone()).collect();
            // A structure can belong to several systems; keep all its primitives only once.
            parts.extend(
                scene
                    .parts
                    .into_iter()
                    .filter(|p| !known.contains(&p.source_id)),
            );
            known.extend(ids);
        }
        let bounds = parts
            .iter()
            .map(|p| p.bounds)
            .reduce(Bounds::union)
            .ok_or("Empty geometry")?;
        Ok(Self {
            parts,
            bounds,
            selected: String::new(),
        })
    }

    fn visibility_ids<'a>(&self, ids: &'a [String]) -> Result<HashSet<&'a str>, String> {
        let requested: HashSet<_> = ids.iter().map(String::as_str).collect();
        let known: HashSet<_> = self
            .parts
            .iter()
            .filter(|p| p.active)
            .map(|p| p.source_id.as_str())
            .collect();
        if requested.len() != ids.len() || !requested.is_subset(&known) {
            return Err("Unknown or duplicate visible structure ID".into());
        }
        Ok(requested)
    }

    pub fn has_visibility_ids(&self, ids: &[String]) -> bool {
        self.visibility_ids(ids).is_ok()
    }

    pub fn focus_visibility(
        &self,
        ids: &[String],
        folder: bool,
    ) -> Result<FocusVisibility, String> {
        let requested = self.visibility_ids(ids)?;
        if !folder {
            return Ok(if ids.len() == 1 {
                FocusVisibility::Isolate
            } else {
                FocusVisibility::Add
            });
        }
        let mut hide = Vec::new();
        let mut seen = HashSet::new();
        let mut visible = HashSet::new();
        for part in self.parts.iter().filter(|part| part.active) {
            let id = part.source_id.as_str();
            if requested.contains(id) {
                if part.visible {
                    visible.insert(id);
                }
            } else if seen.insert(id) {
                hide.push(part.source_id.clone());
            }
        }
        Ok(FocusVisibility::Folder {
            hide,
            reveal: !requested.is_subset(&visible),
        })
    }

    pub fn set_visibility(&mut self, ids: &[String]) -> Result<(), String> {
        let visible = self.visibility_ids(ids)?;
        for part in &mut self.parts {
            part.visible = part.active && visible.contains(part.source_id.as_str());
        }
        if !visible.contains(self.selected.as_str()) {
            self.selected.clear();
        }
        Ok(())
    }

    pub fn change_visibility(&mut self, ids: &[String], shown: bool) -> Result<(), String> {
        let changed = self.visibility_ids(ids)?;
        for part in &mut self.parts {
            if changed.contains(part.source_id.as_str()) {
                part.visible = shown;
            }
        }
        if !shown && changed.contains(self.selected.as_str()) {
            self.selected.clear();
        }
        Ok(())
    }

    pub fn subset(&mut self, ids: &[String]) -> Result<Option<Bounds>, String> {
        let active: HashSet<_> = ids.iter().map(String::as_str).collect();
        let known: HashSet<_> = self.parts.iter().map(|p| p.source_id.as_str()).collect();
        if active.len() != ids.len() || !active.is_subset(&known) {
            return Err("Unknown or duplicate subset structure ID".into());
        }
        self.selected.clear();
        for part in &mut self.parts {
            part.active = active.contains(part.source_id.as_str());
            part.visible = part.active;
        }
        Ok(self.active_bounds())
    }

    pub fn select(&mut self, id: &str) -> Result<(), String> {
        if !id.is_empty() && !self.parts.iter().any(|p| p.active && p.source_id == id) {
            return Err("Selection is outside the current category".into());
        }
        self.selected = id.into();
        Ok(())
    }

    pub fn bounds_for(&self, ids: &[String]) -> Result<Option<Bounds>, String> {
        self.focus_bounds(ids, |_, bounds| Some(bounds))
    }

    fn focus_bounds(
        &self,
        ids: &[String],
        transform: impl Fn(usize, Bounds) -> Option<Bounds>,
    ) -> Result<Option<Bounds>, String> {
        let requested: HashSet<_> = ids.iter().map(String::as_str).collect();
        if requested.len() != ids.len() {
            return Err("Unknown or duplicate focus structure ID".into());
        }
        let mut found = HashSet::new();
        let bounds = self
            .parts
            .iter()
            .enumerate()
            .filter(|(_, part)| part.active && requested.contains(part.source_id.as_str()))
            .filter_map(|(i, part)| {
                found.insert(part.source_id.as_str());
                transform(i, part.bounds)
            })
            .reduce(Bounds::union);
        if found.len() != ids.len() {
            return Err("Unknown or duplicate focus structure ID".into());
        }
        Ok(bounds)
    }

    pub fn inspect(&mut self, action: &str) -> Result<Option<Bounds>, String> {
        match action {
            "all" => {
                for p in &mut self.parts {
                    p.visible = p.active;
                }
                Ok(self.active_bounds())
            }
            "focus" | "isolate" | "hide" => {
                if self.selected.is_empty() {
                    return Ok(None);
                }
                for p in &mut self.parts {
                    if action == "isolate" {
                        p.visible = p.active && p.source_id == self.selected;
                    } else if p.source_id == self.selected {
                        p.visible = action != "hide";
                    }
                }
                Ok((action != "hide")
                    .then(|| {
                        self.parts
                            .iter()
                            .filter(|p| p.source_id == self.selected)
                            .map(|p| p.bounds)
                            .reduce(Bounds::union)
                    })
                    .flatten())
            }
            _ => Err("Unknown inspection action".into()),
        }
    }

    fn active_bounds(&self) -> Option<Bounds> {
        self.parts
            .iter()
            .filter(|p| p.active)
            .map(|p| p.bounds)
            .reduce(Bounds::union)
    }
    pub fn visible_count(&self) -> usize {
        self.parts
            .iter()
            .filter(|p| p.visible)
            .map(|p| &p.source_id)
            .collect::<HashSet<_>>()
            .len()
    }
}
